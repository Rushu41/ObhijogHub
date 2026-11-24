const capture = document.getElementById('capture');
const status = document.getElementById('status');
const result = document.getElementById('result');
const preview = document.getElementById('preview');
const context = preview.getContext('2d');
const approve = document.getElementById('approve');
const download = document.getElementById('download');
const text = document.getElementById('context');
let image = null;
let metadata = null;
let start = null;

function extractSelection() {
  const selection = window.getSelection();
  const selected = selection ? selection.toString().trim().slice(0, 2000) : '';
  const element = selection?.anchorNode?.parentElement || null;
  const parent = element?.closest('article,[role="article"],li,div') || element;
  const neighbors = [];
  if (parent) {
    let sibling = parent.previousElementSibling;
    for (let i = 0; sibling && i < 2; i++, sibling = sibling.previousElementSibling) neighbors.unshift(sibling.innerText?.slice(0, 600) || '');
    neighbors.push(parent.innerText?.slice(0, 1200) || selected);
    sibling = parent.nextElementSibling;
    for (let i = 0; sibling && i < 2; i++, sibling = sibling.nextElementSibling) neighbors.push(sibling.innerText?.slice(0, 600) || '');
  }
  const anchor = element?.closest('a[href]') || parent?.querySelector('a[href]');
  const profile = anchor && anchor.getBoundingClientRect().width && anchor.getBoundingClientRect().height ? anchor.href : null;
  return { selected, context: neighbors.filter(Boolean).join('\n\n').slice(0, 4000), profile };
}

function render() {
  if (!image) return;
  preview.width = image.naturalWidth;
  preview.height = image.naturalHeight;
  context.drawImage(image, 0, 0);
}

capture.addEventListener('click', async () => {
  status.textContent = 'ধরা হচ্ছে…';
  approve.checked = false; download.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('সক্রিয় ট্যাব পাওয়া যায়নি');
    const [selection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractSelection });
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    image = new Image(); image.src = dataUrl; await image.decode(); render();
    metadata = { source_url: tab.url || '', capture_time: new Date().toISOString(),
      visible_profile_link: selection?.result?.profile || null };
    document.getElementById('source').textContent = metadata.source_url || 'অজানা';
    document.getElementById('time').textContent = new Date(metadata.capture_time).toLocaleString('bn-BD');
    document.getElementById('profile').textContent = metadata.visible_profile_link || 'পাওয়া যায়নি';
    text.value = selection?.result?.context || selection?.result?.selected || '';
    result.hidden = false;
    status.textContent = 'ছবি ও লেখা আপনার ডিভাইসেই আছে। জমা দেওয়ার আগে যাচাই করুন।';
  } catch (error) { status.textContent = `ক্যাপচার হয়নি: ${error.message}`; }
});

preview.addEventListener('pointerdown', event => {
  if (!image) return;
  const box = preview.getBoundingClientRect();
  start = { x: (event.clientX - box.left) * preview.width / box.width,
            y: (event.clientY - box.top) * preview.height / box.height };
  preview.setPointerCapture(event.pointerId);
});
preview.addEventListener('pointerup', event => {
  if (!start) return;
  const box = preview.getBoundingClientRect();
  const x = (event.clientX - box.left) * preview.width / box.width;
  const y = (event.clientY - box.top) * preview.height / box.height;
  context.fillStyle = '#111';
  context.fillRect(Math.min(start.x, x), Math.min(start.y, y), Math.abs(start.x - x), Math.abs(start.y - y));
  start = null;
  revokeApproval();
});
// Any change to the image or text after approval needs a fresh, explicit approval.
function revokeApproval() { approve.checked = false; download.disabled = true; }
document.getElementById('reset').addEventListener('click', () => { render(); revokeApproval(); });
text.addEventListener('input', revokeApproval);
approve.addEventListener('change', () => { download.disabled = !approve.checked || !image; });
document.getElementById('ocr').addEventListener('click', async () => {
  if (!image) return;
  if (typeof globalThis.TextDetector !== 'function') {
    status.textContent = 'এই ব্রাউজারে ডিভাইসের OCR পাওয়া যায়নি। লেখা নিজে নির্বাচন বা লিখুন।'; return;
  }
  try {
    const detector = new globalThis.TextDetector();
    const found = await detector.detect(preview);
    text.value = found.map(item => item.rawValue).filter(Boolean).join('\n');
    revokeApproval();
    status.textContent = 'OCR লেখা যাচাই ও সম্পাদনা করুন; এটি নিশ্চিত ফল নয়।';
  } catch { status.textContent = 'OCR চলেনি। লেখা নিজে লিখুন।'; }
});

download.addEventListener('click', () => {
  if (!approve.checked || !metadata) return;
  const save = (url, name) => { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); };
  preview.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob); save(url, 'obhijughub-approved-capture.png');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }, 'image/png');
  const details = { ...metadata, confirmed_text: text.value, approval_time: new Date().toISOString(),
    note: 'User-approved local export. Upload separately through the PWA if desired.' };
  const infoUrl = URL.createObjectURL(new Blob([JSON.stringify(details, null, 2)], { type: 'application/json' }));
  save(infoUrl, 'obhijughub-capture-details.json');
  setTimeout(() => URL.revokeObjectURL(infoUrl), 60000);
});
