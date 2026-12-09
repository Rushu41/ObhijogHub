"""Export BlazeFace short-range (Apache-2.0, Google MediaPipe; ONNX conversion by Unity) for the extension.

Usage: python -I export_blazeface.py <blaze_face_short_range.onnx> <apps/extension/data/face>
Writes blazeface.json (the graph) and blazeface.bin (float32 weights, little-endian), plus a
reference output that tests/face.test.mjs compares the JavaScript engine against.
"""
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from onnx_read import read_model

EXPECTED_SHA256 = '587fa34c93de9a523e691669d2405671d67faad86e595e9a63c6d3db401f18f4'


def test_input():
    # The same formula is used in tests/face.test.mjs, so no input file is needed.
    i = np.arange(128 * 128 * 3, dtype=np.float64)
    return np.sin(i * 0.013).astype(np.float32).reshape(1, 128, 128, 3)


def main(source, out_dir):
    data = Path(source).read_bytes()
    if hashlib.sha256(data).hexdigest() != EXPECTED_SHA256:
        sys.exit('unexpected model file')
    model = read_model(source)
    used = {i for n in model['nodes'] for i in n['inputs']}
    blob, index = bytearray(), {}
    for name, array in model['weights'].items():
        if name not in used:
            continue
        if array.dtype == np.int64:
            index[name] = {'shape': list(array.shape), 'values': array.tolist()}
        else:
            raw = array.astype('<f4').tobytes()
            index[name] = {'shape': list(array.shape), 'offset': len(blob), 'length': array.size}
            blob += raw
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    graph = {
        'model': 'BlazeFace short-range (MediaPipe), Apache-2.0',
        'source_sha256': EXPECTED_SHA256,
        'input': model['inputs'][0],
        'outputs': model['outputs'],
        'nodes': [{k: n[k] for k in ('op', 'inputs', 'outputs', 'attrs')} for n in model['nodes']],
        'weights': index,
    }
    (out / 'blazeface.json').write_text(json.dumps(graph, separators=(',', ':')), encoding='utf-8')
    (out / 'blazeface.bin').write_bytes(bytes(blob))

    import onnxruntime as ort
    session = ort.InferenceSession(source, providers=['CPUExecutionProvider'])
    regressors, scores = session.run(None, {'input': test_input()})
    reference = {
        'regressors_head': regressors[0, :40].round(5).tolist(),
        'regressors_sum': float(np.abs(regressors).sum()),
        'scores_head': scores[0, :60, 0].round(5).tolist(),
        'scores_tail': scores[0, -60:, 0].round(5).tolist(),
        'scores_sum': float(np.abs(scores).sum()),
    }
    Path(__file__).parent.parent.joinpath('tests', 'face-reference.json').write_text(json.dumps(reference), encoding='utf-8')
    print('weights', sum(v.get('length', 0) for v in index.values()), 'bytes', len(blob), 'nodes', len(graph['nodes']))
    assert all(math.isfinite(v) for v in reference['scores_head'])


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
