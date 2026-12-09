"""Train, measure and export the extension's compressed on-device text classifier.

Usage:
  python -I train_text_model.py --cyberbully <Multilablel Cyberbully Data.csv> \
      --chaos-bangla <Bangla.xlsx> --chaos-banglish <Banglish.xlsx> --out <apps/extension/data/text-model>
  python -I train_text_model.py --selftest     (checks the pipeline on fictional sentences only)

Data (both CC BY 4.0, Mendeley Data; not stored in this repository):
  - "Bangla Multilabel Cyberbully, Sexual Harrasment, Threat and Spam Detection Dataset", doi:10.17632/sz5558wrd4
  - "Code-mixed Chaos: Multi-labeled Banglish & Bangla Corpus for Toxicity analysis", doi:10.17632/23dp3t88vk

Only the trained weights are shipped. Features must match lib/text-model.js exactly; the export writes a
parity file (fictional sentences only) that tests/text-model.test.mjs checks.
"""
import argparse
import csv
import json
import math
import re
import sys
import unicodedata
import zipfile
from pathlib import Path
from xml.etree import ElementTree

import numpy as np

TYPES = ['abusive_comments', 'sexual_harassment', 'hate_speech', 'threats']
HEADS = ['any_abuse'] + TYPES
DIM = 1 << 17
SEED = 20261210

# ----- features (must match lib/detector.js normalise and lib/text-model.js) -------------------

ZERO_WIDTH = re.compile('[\u200b-\u200d\ufeff]')
BANGLA_DIGIT = re.compile('[০-৯]')
LONE_I = re.compile(r'(^|\s)[|l](?=\s)')
SPACES = re.compile(r'\s+')


def normalise(text):
    text = unicodedata.normalize('NFC', str(text or ''))
    text = ZERO_WIDTH.sub('', text)
    text = BANGLA_DIGIT.sub(lambda m: str(ord(m.group(0)) - 0x09E6), text)
    text = LONE_I.sub(r'\1i', text)
    return SPACES.sub(' ', text.lower()).strip()


def is_word_char(ch):
    return ch == '_' or unicodedata.category(ch)[0] in 'LMN'


def words(text):
    out, current = [], ''
    for ch in text:
        if is_word_char(ch):
            current += ch
        elif current:
            out.append(current)
            current = ''
    if current:
        out.append(current)
    return out


def fnv(kind, points):
    h = 2166136261
    for p in [ord(kind), 0x3A, *points]:
        h = ((h ^ p) * 16777619) & 0xFFFFFFFF
    return h


def featurise(raw, dim=DIM):
    text = normalise(raw)
    counts = {}
    mask = dim - 1

    def bump(i):
        counts[i] = counts.get(i, 0) + 1

    ws = words(text)
    for i, w in enumerate(ws):
        bump(fnv('w', [ord(c) for c in w]) & mask)
        if i + 1 < len(ws):
            bump(fnv('b', [ord(c) for c in w + ' ' + ws[i + 1]]) & mask)
    points = [ord(c) for c in ' ' + text + ' ']
    for n in (2, 3, 4):
        for i in range(len(points) - n + 1):
            bump(fnv('c', points[i:i + n]) & mask)
    pairs = sorted((i, 1 + math.log(c)) for i, c in counts.items())
    norm = math.sqrt(sum(v * v for _, v in pairs)) or 1.0
    return [(i, v / norm) for i, v in pairs]


# ----- data -----------------------------------------------------------------------------------

def read_xlsx(path):
    """Rows of the first sheet as lists of strings (no third-party library needed)."""
    ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    with zipfile.ZipFile(path) as z:
        shared = []
        if 'xl/sharedStrings.xml' in z.namelist():
            for si in ElementTree.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', ns):
                shared.append(''.join(t.text or '' for t in si.iter(f"{{{ns['m']}}}t")))
        sheets = sorted(n for n in z.namelist() if re.match(r'xl/worksheets/sheet\d+\.xml$', n))
        root = ElementTree.fromstring(z.read(sheets[0]))
    rows = []
    for row in root.iter(f"{{{ns['m']}}}row"):
        cells = {}
        for c in row.findall('m:c', ns):
            col = re.match(r'[A-Z]+', c.get('r')).group(0)
            index = 0
            for ch in col:
                index = index * 26 + ord(ch) - 64
            v = c.find('m:v', ns)
            if c.get('t') == 's' and v is not None:
                value = shared[int(v.text)]
            elif c.get('t') == 'inlineStr':
                value = ''.join(t.text or '' for t in c.iter(f"{{{ns['m']}}}t"))
            else:
                value = v.text if v is not None else ''
            cells[index - 1] = value or ''
        if cells:
            rows.append([cells.get(i, '') for i in range(max(cells) + 1)])
    return rows


# Source label -> our type. None: not abuse of a kind we model (kept as "toxic, other").
LABEL_MAP = [
    ('non', 'NONE'), ('not', 'NONE'), ('neutral', 'NONE'),
    ('bully', 'abusive_comments'), ('vulgar', 'abusive_comments'), ('troll', 'abusive_comments'),
    ('insult', 'abusive_comments'), ('sexual', 'sexual_harassment'), ('threat', 'threats'),
    ('religio', 'hate_speech'), ('loathe', 'hate_speech'), ('race', 'hate_speech'), ('hate', 'hate_speech'),
    ('politic', None), ('spam', 'SPAM'),
]


def map_label(name):
    key = name.strip().lower()
    for needle, target in LABEL_MAP:
        if needle in key:
            return target
    raise ValueError(f'unknown label {name!r}')


def table_to_examples(rows, source, lang):
    header = [h.strip() for h in rows[0]]
    body = [r + [''] * (len(header) - len(r)) for r in rows[1:]]
    lengths = [np.mean([len(str(r[i])) for r in body]) for i in range(len(header))]
    text_col = int(np.argmax(lengths))
    binary = [i for i in range(len(header)) if i != text_col and all(str(r[i]).strip() in ('0', '1', '0.0', '1.0', '') for r in body)]
    gender_col = next((i for i, h in enumerate(header) if h.lower() == 'gender'), None)

    def meta(r):
        return {'lang': lang, 'gender': str(r[gender_col]).strip().lower() if gender_col is not None else None}

    examples = []
    if len(binary) >= 2:
        mapped = {i: map_label(header[i]) for i in binary}
        for n, r in enumerate(body):
            on = [mapped[i] for i in binary if str(r[i]).strip() in ('1', '1.0')]
            examples.append((str(r[text_col]), on, f'{source}:{n}', meta(r)))
    else:
        label_col = next(i for i in range(len(header)) if i != text_col and len({r[i] for r in body}) < 40)
        for n, r in enumerate(body):
            parts = [p for p in re.split(r'[,;/|]', str(r[label_col])) if p.strip()]
            examples.append((str(r[text_col]), [map_label(p) for p in parts], f'{source}:{n}', meta(r)))
    print(f'{source}: {len(examples)} rows; text column {header[text_col]!r}; labels {header[label_col] if len(binary) < 2 else [header[i] for i in binary]}')
    return examples


def targets(labels):
    """Multi-hot over HEADS, or None for rows to leave out (spam only)."""
    real = [l for l in labels if l not in ('NONE', 'SPAM')]
    if not real and 'SPAM' in labels:
        return None
    y = np.zeros(len(HEADS), dtype=np.float32)
    if real:
        y[0] = 1
    for l in real:
        if l in TYPES:
            y[HEADS.index(l)] = 1
    return y


# ----- training -------------------------------------------------------------------------------

def to_sparse(feature_lists):
    rows, cols, vals = [], [], []
    for r, pairs in enumerate(feature_lists):
        for i, v in pairs:
            rows.append(r)
            cols.append(i)
            vals.append(v)
    return np.array(rows), np.array(cols), np.array(vals, dtype=np.float32)


def logits(W, b, X, n):
    rows, cols, vals = X
    z = np.tile(b, (n, 1)).astype(np.float64)
    np.add.at(z, rows, W[cols] * vals[:, None])
    return z


def train(feats, Y, epochs=12, batch=256, lr=0.02, l2=2e-6):
    rng = np.random.default_rng(SEED)
    W = np.zeros((DIM, len(HEADS)), dtype=np.float64)
    pos = Y.mean(0)
    b = np.log(np.clip(pos, 1e-3, 1 - 1e-3) / np.clip(1 - pos, 1e-3, 1))
    # Rare types are weighted up so the model does not just learn to say "no".
    weight = np.clip(0.5 / np.clip(pos, 1e-3, 1), 1, 8)
    m_W, v_W, m_b, v_b = np.zeros_like(W), np.zeros_like(W), np.zeros_like(b), np.zeros_like(b)
    step = 0
    for _ in range(epochs):
        order = rng.permutation(len(feats))
        for s in range(0, len(order), batch):
            idx = order[s:s + batch]
            X = to_sparse([feats[i] for i in idx])
            y = Y[idx]
            p = 1 / (1 + np.exp(-logits(W, b, X, len(idx))))
            err = (p - y) * np.where(y > 0, weight, 1.0) / len(idx)
            rows, cols, vals = X
            gW = np.zeros_like(W)
            np.add.at(gW, cols, vals[:, None] * err[rows])
            gW += l2 * W
            gb = err.sum(0)
            step += 1
            for param, g, m, v in ((W, gW, m_W, v_W), (b, gb, m_b, v_b)):
                m *= 0.9
                m += 0.1 * g
                v *= 0.999
                v += 0.001 * g * g
                param -= lr * (m / (1 - 0.9 ** step)) / (np.sqrt(v / (1 - 0.999 ** step)) + 1e-8)
    return W, b


def predict(W, b, feats):
    out = []
    for s in range(0, len(feats), 1024):
        chunk = feats[s:s + 1024]
        out.append(1 / (1 + np.exp(-logits(W, b, to_sparse(chunk), len(chunk)))))
    return np.vstack(out)


def prf(y, yhat):
    tp = float((y * yhat).sum())
    p = tp / max(1.0, float(yhat.sum()))
    r = tp / max(1.0, float(y.sum()))
    return p, r, (2 * p * r / (p + r) if p + r else 0.0)


# NFR 2.7: high-risk types must rarely be missed (recall >= 0.85). For these, "possible" is set low
# enough to reach that recall on validation data; "possible" always needs the victim's confirmation.
HIGH_RISK = {'threats': 0.85}


def choose_thresholds(y, p, min_recall=None):
    """possible: best F1 on validation (or lower, to reach min_recall); likely: lowest threshold with
    precision >= 0.85 (else 0.9)."""
    grid = np.linspace(0.02, 0.95, 94)
    f1s = [prf(y, (p >= t).astype(float))[2] for t in grid]
    possible = float(grid[int(np.argmax(f1s))])
    if min_recall:
        reach = [float(t) for t in grid if prf(y, (p >= t).astype(float))[1] >= min_recall]
        if reach:
            possible = min(possible, max(reach))
    likely = next((float(t) for t in grid if t > possible and prf(y, (p >= t).astype(float))[0] >= 0.85), 0.9)
    return round(possible, 2), round(max(likely, possible + 0.05), 2)


def quantise(W):
    scale = np.abs(W).max(0) / 127
    scale[scale == 0] = 1
    q = np.clip(np.round(W / scale), -127, 127).astype(np.int8)
    return q, scale


def evaluate(name, Y, P, thresholds):
    report = {'rows': len(Y)}
    for h, head in enumerate(HEADS):
        t = thresholds[head]['possible']
        p, r, f = prf(Y[:, h], (P[:, h] >= t).astype(float))
        tl = thresholds[head]['likely']
        pl, rl, _ = prf(Y[:, h], (P[:, h] >= tl).astype(float))
        report[head] = {'support': int(Y[:, h].sum()), 'precision': round(p, 3), 'recall': round(r, 3), 'f1': round(f, 3),
                        'likely_precision': round(pl, 3), 'likely_recall': round(rl, 3)}
    report['macro_f1_types'] = round(float(np.mean([report[t]['f1'] for t in TYPES])), 3)
    print(name, json.dumps({k: report[k] for k in ('rows', 'macro_f1_types')}), {t: (report[t]['f1'], report[t]['recall']) for t in HEADS})
    return report


PARITY_TEXTS = [
    'তোকে রাস্তায় পেলে দেখে নেব',
    'Kal class e dekha hobe, notes niye asbo',
    'এটা একটা  সাধারণ   বাক্য ১২৩ | ok',
    'you are an idiot!!! 😠 stop it',
]


def export(out, W, b, thresholds, metrics, fusion, sources, counts, parity_path):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    q, scale = quantise(W)
    (out / 'model.bin').write_bytes(q.tobytes(order='C'))
    meta = {
        'version': 'bn-banglish-2026.12-1',
        'dim': DIM,
        'features': 'normalised text; hashed (FNV-1a over code points) word 1-2-grams and char 2-4-grams; 1+log(count); L2',
        'labels': [{'id': h, 'bias': float(b[i]), 'scale': float(scale[i]), 'thresholds': thresholds[h]} for i, h in enumerate(HEADS)],
        # Model-only suggestions need this any-abuse probability and are never more than "possible";
        # see lib/detector.js. Chosen on validation data with tools/eval_detector.mjs.
        'fusion': fusion,
        'metrics_test_model_alone': metrics,
        'training': {'sources': sources, 'rows': counts},
    }
    (out / 'model.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding='utf-8')
    # Parity file for the JavaScript test: fictional sentences only.
    Pq = predict(q.astype(np.float64) * scale, b, [featurise(t) for t in PARITY_TEXTS])
    parity = [{'text': t, 'features': [[i, round(v, 7)] for i, v in featurise(t)][:40], 'n_features': len(featurise(t)),
               'p': [round(float(x), 6) for x in Pq[k]]} for k, t in enumerate(PARITY_TEXTS)]
    Path(parity_path).write_text(json.dumps(parity, ensure_ascii=False), encoding='utf-8')
    print('exported', out, 'weights', q.size, 'bytes')


def split_groups(groups, rng):
    unique = sorted(set(groups))
    rng.shuffle(unique)
    n = len(unique)
    test = set(unique[: n * 15 // 100])
    val = set(unique[n * 15 // 100: n * 30 // 100])
    return [('test' if g in test else 'val' if g in val else 'train') for g in groups]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cyberbully')
    ap.add_argument('--chaos-bangla')
    ap.add_argument('--chaos-banglish')
    ap.add_argument('--out')
    ap.add_argument('--selftest', action='store_true')
    ap.add_argument('--tune', action='store_true', help='compare settings on the validation part only')
    ap.add_argument('--epochs', type=int, default=12)
    ap.add_argument('--lr', type=float, default=0.02)
    ap.add_argument('--l2', type=float, default=2e-6)
    ap.add_argument('--gate', type=float, default=0.9, help='any-abuse probability needed for model-only suggestions')
    ap.add_argument('--high-risk-gate', type=float, default=0.7, help='the same, for threats (chosen for recall on validation)')
    ap.add_argument('--dump', help='write the validation and test rows (text, labels, language) to this JSON file, outside the repository, to measure the whole detector')
    ap.add_argument('--parity', default=str(Path(__file__).parent.parent / 'tests' / 'text-model-parity.json'))
    args = ap.parse_args()

    examples = []
    if args.selftest:
        fake = [('তোকে মেরে ফেলব', ['threat']), ('you are an idiot', ['insult']), ('কাল দেখা হবে', ['non']),
                ('ধর্ম নিয়ে গালি', ['religious']), ('ছবি পাঠা নাহলে', ['sexual']), ('thank you', ['non'])] * 40
        examples = [(f'{t} {i}', [map_label(x) for x in labels], f'self:{i}', {'lang': 'bn', 'gender': None}) for i, (t, labels) in enumerate(fake)]
    if args.cyberbully:
        with open(args.cyberbully, encoding='utf-8-sig', newline='') as f:
            examples += table_to_examples(list(csv.reader(f)), 'cyberbully', 'bn')
    pairs = {}
    for key, path in (('chaos-bangla', args.chaos_bangla), ('chaos-banglish', args.chaos_banglish)):
        if path:
            pairs[key] = table_to_examples(read_xlsx(path), key, 'banglish' if key.endswith('banglish') else 'bn')
    if len(pairs) == 2 and len(pairs['chaos-bangla']) == len(pairs['chaos-banglish']):
        # The Bangla file translates the Banglish one row by row: keep each pair in the same split.
        for rows in pairs.values():
            examples += [(t, l, 'chaos:' + g.split(':')[1], m) for t, l, g, m in rows]
    else:
        for rows in pairs.values():
            examples += rows

    # Drop empty text, spam-only rows and exact duplicates (after normalising), which would leak across splits.
    seen, kept = set(), []
    for text, labels, group, meta in examples:
        y = targets(labels)
        key = normalise(text)
        if y is None or not key or key in seen:
            continue
        seen.add(key)
        kept.append((text, y, group, meta))
    rng = np.random.default_rng(SEED)
    split = split_groups([g for _, _, g, _ in kept], rng)
    feats = [featurise(t) for t, _, _, _ in kept]
    Y = np.array([y for _, y, _, _ in kept])
    metas = [m for _, _, _, m in kept]
    part = {s: [i for i, x in enumerate(split) if x == s] for s in ('train', 'val', 'test')}
    counts = {s: len(v) for s, v in part.items()}
    print('rows', counts, 'positives (train)', dict(zip(HEADS, Y[part['train']].sum(0).astype(int).tolist())))

    def fit(epochs, lr, l2):
        W, b = train([feats[i] for i in part['train']], Y[part['train']], epochs=epochs, lr=lr, l2=l2)
        q, scale = quantise(W)
        return W, b, q.astype(np.float64) * scale

    def thresholds_for(Wq, b):
        Pval = predict(Wq, b, [feats[i] for i in part['val']])
        th = {h: dict(zip(('possible', 'likely'), choose_thresholds(Y[part['val']][:, i], Pval[:, i])))
              for i, h in enumerate(HEADS)}
        # High-risk types: low enough that each language reaches the required recall on validation.
        for h, min_recall in HIGH_RISK.items():
            i = HEADS.index(h)
            for lang in ('bn', 'banglish'):
                rows = [k for k, r in enumerate(part['val']) if metas[r]['lang'] == lang]
                if rows:
                    possible, _ = choose_thresholds(Y[part['val']][rows, i], Pval[rows, i], min_recall)
                    th[h]['possible'] = min(th[h]['possible'], possible)
        return Pval, th

    def subsets(rows):
        groups = {'all': rows, 'bangla': [i for i in rows if metas[i]['lang'] == 'bn'], 'banglish': [i for i in rows if metas[i]['lang'] == 'banglish']}
        for g in ('female', 'male'):
            groups['target_' + g] = [i for i in rows if metas[i]['gender'] == g]
        return {k: v for k, v in groups.items() if v}

    if args.tune:
        # Model selection uses the validation part only; the test part is not looked at.
        for epochs, lr, l2 in [(8, 0.02, 2e-6), (12, 0.02, 2e-6), (20, 0.02, 2e-6), (12, 0.05, 2e-6), (12, 0.01, 2e-6), (12, 0.02, 0.0), (12, 0.02, 1e-5), (20, 0.01, 1e-6)]:
            _, b, Wq = fit(epochs, lr, l2)
            Pval, th = thresholds_for(Wq, b)
            pos = {i: k for k, i in enumerate(part['val'])}
            for name, rows in subsets(part['val']).items():
                if name in ('bangla', 'banglish'):
                    idx = [pos[i] for i in rows]
                    evaluate(f'val {name} epochs={epochs} lr={lr} l2={l2}', Y[rows], Pval[idx], th)
        return

    W, b, Wq = fit(3 if args.selftest else args.epochs, args.lr, args.l2)
    _, thresholds = thresholds_for(Wq, b)
    Ptest = predict(Wq, b, [feats[i] for i in part['test']])
    pos = {i: k for k, i in enumerate(part['test'])}
    metrics = {name: evaluate(f'test {name} (8-bit weights)', Y[rows], Ptest[[pos[i] for i in rows]], thresholds)
               for name, rows in subsets(part['test']).items()}
    if args.dump:
        rows = {name: [{'text': kept[i][0], 'y': Y[i].astype(int).tolist(), 'lang': metas[i]['lang'], 'gender': metas[i]['gender']} for i in part[name]] for name in ('val', 'test')}
        Path(args.dump).write_text(json.dumps({'heads': HEADS, **rows}, ensure_ascii=False), encoding='utf-8')
    metrics['settings'] = {'epochs': args.epochs, 'lr': args.lr, 'l2': args.l2, 'dim': DIM, 'split': '70/15/15 by comment (Bangla-Banglish pairs kept together)', 'seed': SEED}
    if args.out:
        sources = ['doi:10.17632/sz5558wrd4 (CC BY 4.0)', 'doi:10.17632/23dp3t88vk (CC BY 4.0)']
        export(args.out, W, b, thresholds, metrics, {'gate': args.gate, 'highRiskGate': args.high_risk_gate}, sources if not args.selftest else ['fictional self-test sentences'], counts, args.parity)


if __name__ == '__main__':
    sys.exit(main())
