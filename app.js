/* ══════════════════════════════════════════════
   PROPOSAL MANAGER — app.js
   ══════════════════════════════════════════════ */
'use strict';

// ── STORAGE ──────────────────────────────────────
const DB_KEY = 'proposalManager_v1';
function loadProposals() {
  try { return JSON.parse(localStorage.getItem(DB_KEY)) || []; }
  catch { return []; }
}
function saveProposals(list) {
  try { localStorage.setItem(DB_KEY, JSON.stringify(list)); }
  catch { showToast('Storage full — could not save.'); }
}

// ── STATE ─────────────────────────────────────────
let proposals = loadProposals();
let editingId = null;
let editingTableData = null;
let detailId = null;
let ocrRunning = false;

// Image state sentinel
const IMG_UNTOUCHED = Symbol('untouched'); // don't change saved image
let currentImage = IMG_UNTOUCHED;          // null=cleared, string=new, IMG_UNTOUCHED=keep

// ── DOM ───────────────────────────────────────────
const $ = id => document.getElementById(id);
const views = {
  list:   $('view-list'),
  edit:   $('view-edit'),
  table:  $('view-table'),
  detail: $('view-detail'),
};

// ── ROUTER ───────────────────────────────────────
let navStack = ['list'];

function navigate(to) {
  const from = navStack[navStack.length - 1];
  if (from === to) return;
  views[from].classList.add('slide-left');
  views[to].classList.remove('slide-left');
  views[to].classList.add('active');
  setTimeout(() => views[from].classList.remove('active', 'slide-left'), 320);
  navStack.push(to);
}

function goBack() {
  if (navStack.length <= 1) return;
  const from = navStack.pop();
  const to = navStack[navStack.length - 1];
  views[from].classList.remove('active');
  views[to].classList.remove('slide-left');
  views[to].classList.add('active');
}

// ── SPLASH ───────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    $('splash').classList.add('fade-out');
    setTimeout(() => {
      $('splash').style.display = 'none';
      $('app').classList.remove('hidden');
      renderList(proposals);
    }, 500);
  }, 1400);
});

// ── LIST ─────────────────────────────────────────
function renderList(list) {
  const container = $('proposal-list');
  const empty = $('empty-state');

  // Update counts
  $('proposal-count').textContent = proposals.length;
  $('stat-image-count').textContent = proposals.filter(p => p.imageData).length;
  $('stat-ocr-count').textContent = proposals.filter(p => p.ocrText).length;
  $('stat-table-count').textContent = proposals.filter(p => hasTableContent(p.tableData)).length;

  if (!list.length) {
    container.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  container.innerHTML = list.map((p, i) => {
    const badges = [
      p.imageData ? '<span class="badge badge-image">Image</span>' : '',
      p.ocrText   ? '<span class="badge badge-text">OCR Text</span>' : '',
      hasTableContent(p.tableData) ? '<span class="badge badge-table">Table</span>' : '',
    ].filter(Boolean).join('');

    return `
    <div class="proposal-card" data-id="${p.id}" style="animation-delay:${i*0.045}s">
      <div class="card-row1">
        <div class="card-name">${escapeHtml(p.name || 'Untitled')}</div>
        <span class="card-date-chip">${formatDate(p.date)}</span>
      </div>
      ${badges ? `<div class="card-badges">${badges}</div>` : ''}
      ${p.ocrText ? `<div class="card-preview">${escapeHtml(p.ocrText.slice(0, 110))}${p.ocrText.length > 110 ? '…' : ''}</div>` : ''}
    </div>`;
  }).join('');

  container.querySelectorAll('.proposal-card').forEach(card =>
    card.addEventListener('click', () => openDetail(card.dataset.id))
  );
}

function hasTableContent(td) {
  return td && td.some(r => r.division || r.comments || r.additionalComments);
}

// ── SEARCH ───────────────────────────────────────
$('search-input').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  $('search-clear').classList.toggle('hidden', !q);
  renderList(q
    ? proposals.filter(p =>
        (p.name||'').toLowerCase().includes(q) ||
        (p.ocrText||'').toLowerCase().includes(q))
    : proposals);
});
$('search-clear').addEventListener('click', () => {
  $('search-input').value = '';
  $('search-clear').classList.add('hidden');
  renderList(proposals);
});
$('fab-add').addEventListener('click', () => openEdit(null));

// ── EDIT ─────────────────────────────────────────
function openEdit(id) {
  editingId = id;
  ocrRunning = false;
  currentImage = IMG_UNTOUCHED;

  // Reset UI first
  $('image-preview-wrap').classList.add('hidden');
  $('image-preview').src = '';
  $('clear-image-btn').classList.add('hidden');
  $('ocr-status').classList.add('hidden');
  $('ocr-error').classList.add('hidden');
  $('file-upload').value = '';
  $('camera-capture').value = '';
  $('save-btn').disabled = false;

  if (id) {
    const p = proposals.find(x => x.id === id);
    if (!p) return;
    $('edit-title').textContent = 'Edit Proposal';
    $('field-name').value = p.name || '';
    $('field-ocr').value = p.ocrText || '';
    editingTableData = p.tableData
      ? JSON.parse(JSON.stringify(p.tableData)) : makeEmptyTable();
    const isFixed = p.date && p.date !== 'Not Fixed';
    $('date-toggle').checked = isFixed;
    updateDateToggle(isFixed);
    if (isFixed) $('field-date').value = p.date;
    // Restore image AFTER reset
    if (p.imageData) {
      $('image-preview').src = p.imageData;
      $('image-preview-wrap').classList.remove('hidden');
      $('clear-image-btn').classList.remove('hidden');
      // currentImage stays IMG_UNTOUCHED = "keep this image on save"
    }
  } else {
    $('edit-title').textContent = 'New Proposal';
    $('field-name').value = '';
    $('field-ocr').value = '';
    $('date-toggle').checked = false;
    $('field-date').value = '';
    editingTableData = makeEmptyTable();
    updateDateToggle(false);
  }
  navigate('edit');
}

$('back-btn').addEventListener('click', () => {
  if (ocrRunning) { showToast('OCR is running, please wait…'); return; }
  goBack();
  renderList(proposals);
});

$('save-btn').addEventListener('click', () => {
  if (ocrRunning) { showToast('Please wait for OCR to finish.'); return; }
  const name = $('field-name').value.trim();
  if (!name) { showToast('Proposal name is required.'); $('field-name').focus(); return; }

  const isFixed = $('date-toggle').checked;
  const date = isFixed ? ($('field-date').value || 'Not Fixed') : 'Not Fixed';
  const ocrText = $('field-ocr').value.trim();

  const resolveImage = existing =>
    currentImage === IMG_UNTOUCHED ? (existing || null) : currentImage;

  if (editingId) {
    const idx = proposals.findIndex(p => p.id === editingId);
    if (idx !== -1) proposals[idx] = {
      ...proposals[idx], name, date, ocrText,
      tableData: editingTableData,
      imageData: resolveImage(proposals[idx].imageData),
      updatedAt: Date.now(),
    };
  } else {
    proposals.unshift({
      id: genId(), name, date, ocrText,
      tableData: editingTableData,
      imageData: resolveImage(null),
      createdAt: Date.now(), updatedAt: Date.now(),
    });
  }
  saveProposals(proposals);
  showToast('Saved!');
  goBack();
  renderList(proposals);
});

// ── DATE ─────────────────────────────────────────
$('date-toggle').addEventListener('change', e => updateDateToggle(e.target.checked));
function updateDateToggle(fixed) {
  $('toggle-label').textContent = fixed ? 'Fixed Date' : 'Not Fixed';
  $('field-date').classList.toggle('hidden', !fixed);
  if (fixed && !$('field-date').value)
    $('field-date').value = new Date().toISOString().slice(0, 10);
}

// ── IMAGE ─────────────────────────────────────────
function handleFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = e => {
    currentImage = e.target.result;
    $('image-preview').src = currentImage;
    $('image-preview-wrap').classList.remove('hidden');
    $('clear-image-btn').classList.remove('hidden');
    runOCR(currentImage);
  };
  reader.readAsDataURL(file);
}
$('file-upload').addEventListener('change', e => { if (e.target.files[0]) handleFile(e.target.files[0]); });
$('camera-capture').addEventListener('change', e => { if (e.target.files[0]) handleFile(e.target.files[0]); });
$('clear-image-btn').addEventListener('click', () => {
  currentImage = null; // explicitly cleared
  $('image-preview').src = '';
  $('image-preview-wrap').classList.add('hidden');
  $('clear-image-btn').classList.add('hidden');
  $('ocr-status').classList.add('hidden');
  $('ocr-error').classList.add('hidden');
  $('file-upload').value = '';
  $('camera-capture').value = '';
});

// ── OCR ───────────────────────────────────────────
// KEY FIX for Android Chrome:
// workerBlobURL: false  → loads worker script via direct URL, not a blob:
//                         blob: URLs are blocked by Android's CSP.
// workerPath / corePath → explicit CDN URLs so nothing is auto-resolved.
async function runOCR(dataUrl) {
  ocrRunning = true;
  $('save-btn').disabled = true;
  $('ocr-status').classList.remove('hidden');
  $('ocr-error').classList.add('hidden');

  const setLabel = txt => {
    const s = $('ocr-status').querySelector('span');
    if (s) s.textContent = txt;
  };
  setLabel('Loading OCR engine…');

  try {
    const worker = await Tesseract.createWorker('eng', 1, {
      workerBlobURL: false,   // ← CRITICAL for Android Chrome
      workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/worker.min.js',
      corePath:   'https://cdn.jsdelivr.net/npm/tesseract.js-core@5/tesseract-core-simd-lstm.wasm.js',
      langPath:   'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@4.0.0/4.0.0_best_int/',
      logger: m => {
        if      (m.status === 'loading tesseract core')      setLabel('Loading OCR engine…');
        else if (m.status === 'loading language traineddata') setLabel('Loading language data…');
        else if (m.status === 'initializing tesseract')       setLabel('Initialising…');
        else if (m.status === 'recognizing text') {
          const pct = Math.round((m.progress || 0) * 100);
          setLabel(`Extracting text… ${pct}%`);
        }
      },
    });

    const { data: { text } } = await worker.recognize(dataUrl);
    await worker.terminate();

    $('field-ocr').value = (text || '').trim();
    $('ocr-status').classList.add('hidden');
    showToast(text.trim() ? 'Text extracted!' : 'No text found in image.');
  } catch (err) {
    console.error('OCR error:', err);
    $('ocr-status').classList.add('hidden');
    $('ocr-error').classList.remove('hidden');
  } finally {
    ocrRunning = false;
    $('save-btn').disabled = false;
  }
}

// ── TABLE ─────────────────────────────────────────
const ROWS = 30;
function makeEmptyTable() {
  return Array.from({length: ROWS}, () => ({division:'', comments:'', additionalComments:''}));
}
$('open-table-btn').addEventListener('click', () => {
  if (!editingTableData) editingTableData = makeEmptyTable();
  renderTable(editingTableData);
  navigate('table');
});
$('table-back-btn').addEventListener('click', () => { syncTable(); goBack(); });
$('table-save-btn').addEventListener('click', () => { syncTable(); showToast('Table saved!'); goBack(); });

function renderTable(data) {
  const tbody = $('table-body');
  tbody.innerHTML = '';
  data.forEach((row, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><div class="table-num">${i+1}</div></td>
      <td><textarea class="table-cell" data-row="${i}" data-col="division" placeholder="—" rows="2">${esc(row.division)}</textarea></td>
      <td><textarea class="table-cell" data-row="${i}" data-col="comments" placeholder="—" rows="2">${esc(row.comments)}</textarea></td>
      <td><textarea class="table-cell" data-row="${i}" data-col="additionalComments" placeholder="—" rows="2">${esc(row.additionalComments)}</textarea></td>`;
    tbody.appendChild(tr);
  });
}
function syncTable() {
  document.querySelectorAll('.table-cell').forEach(c => {
    const r = +c.dataset.row, col = c.dataset.col;
    if (editingTableData[r]) editingTableData[r][col] = c.value;
  });
}

// ── DETAIL ───────────────────────────────────────
function openDetail(id) {
  const p = proposals.find(x => x.id === id);
  if (!p) return;
  detailId = id;
  $('detail-title').textContent = p.name || 'Proposal';
  $('detail-name').textContent  = p.name || 'Untitled';
  $('detail-date').textContent  = formatDate(p.date);
  $('detail-ocr').textContent   = p.ocrText || '';
  const wrap = $('detail-image-wrap'), img = $('detail-image');
  if (p.imageData && wrap && img) {
    img.src = p.imageData;
    wrap.classList.remove('hidden');
  } else if (wrap) {
    wrap.classList.add('hidden');
    if (img) img.src = '';
  }
  navigate('detail');
}

$('detail-back-btn').addEventListener('click', () => { goBack(); renderList(proposals); });
$('detail-edit-btn').addEventListener('click', () => openEdit(detailId));
$('detail-table-btn').addEventListener('click', () => {
  const p = proposals.find(x => x.id === detailId);
  if (!p) return;
  editingId = detailId;
  editingTableData = p.tableData
    ? JSON.parse(JSON.stringify(p.tableData)) : makeEmptyTable();
  renderTable(editingTableData);
  navigate('table');
});
$('detail-delete-btn').addEventListener('click', () => {
  if (!confirm('Delete this proposal? This cannot be undone.')) return;
  proposals = proposals.filter(p => p.id !== detailId);
  saveProposals(proposals);
  showToast('Deleted.');
  navStack = ['list'];
  Object.values(views).forEach(v => v.classList.remove('active','slide-left'));
  views.list.classList.add('active');
  renderList(proposals);
});

// ── HELPERS ──────────────────────────────────────
function genId() { return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }
function esc(s) { return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function escapeHtml(s) { return esc(s); }
function formatDate(d) {
  if (!d || d === 'Not Fixed') return 'Not Fixed';
  try { return new Date(d+'T00:00:00').toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric'}); }
  catch { return d; }
}

let toastT;
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastT);
  toastT = setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.classList.add('hidden'), 300);
  }, 2600);
}

// ── SERVICE WORKER ────────────────────────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('sw.js')
      .catch(e => console.warn('SW:', e))
  );
}
