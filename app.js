/* ══════════════════════════════════════════════
   PROPOSAL MANAGER — app.js
   ══════════════════════════════════════════════ */

'use strict';

// ── STORAGE ──────────────────────────────────────
const DB_KEY = 'proposalManager_v1';

function loadProposals() {
  try {
    return JSON.parse(localStorage.getItem(DB_KEY)) || [];
  } catch { return []; }
}

function saveProposals(list) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(list));
  } catch (e) {
    showToast('Storage full — could not save.');
  }
}

// ── STATE ─────────────────────────────────────────
let proposals = loadProposals();
let editingId = null;          // null = new proposal
let editingTableData = null;   // temp table rows during edit
let detailId = null;
let ocrRunning = false;
const IMAGE_CLEARED = 'CLEARED'; // sentinel: user explicitly removed image
let currentImageDataUrl = IMAGE_CLEARED; // starts as "no image touched"

// ── DOM REFS ─────────────────────────────────────
const $ = id => document.getElementById(id);

const views = {
  list:   $('view-list'),
  edit:   $('view-edit'),
  table:  $('view-table'),
  detail: $('view-detail'),
};

// ── ROUTER ──────────────────────────────────────
let history = ['list'];

function navigate(to, opts = {}) {
  const current = history[history.length - 1];
  if (current === to && !opts.replace) return;

  // animate out
  const fromView = views[current];
  if (fromView && !opts.replace) fromView.classList.add('slide-left');

  const toView = views[to];
  toView.classList.remove('slide-left');
  toView.classList.add('active');

  if (fromView && !opts.replace) {
    setTimeout(() => {
      fromView.classList.remove('active', 'slide-left');
    }, 320);
  } else if (fromView) {
    fromView.classList.remove('active');
  }

  if (opts.replace) {
    history[history.length - 1] = to;
  } else {
    history.push(to);
  }
}

function goBack() {
  if (history.length <= 1) return;
  const current = history.pop();
  const prev = history[history.length - 1];

  const fromView = views[current];
  fromView.classList.remove('active');
  fromView.style.transform = '';

  const toView = views[prev];
  toView.classList.remove('slide-left');
  toView.classList.add('active');
}

// ── SPLASH ──────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    $('splash').classList.add('fade-out');
    setTimeout(() => {
      $('splash').style.display = 'none';
      $('app').classList.remove('hidden');
      renderList(proposals);
    }, 600);
  }, 1200);
});

// ── RENDER LIST ──────────────────────────────────
function renderList(list) {
  const container = $('proposal-list');
  const empty = $('empty-state');
  const countEl = $('proposal-count');

  countEl.textContent = list.length;

  if (list.length === 0) {
    container.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  container.innerHTML = list.map((p, i) => `
    <div class="proposal-card" data-id="${p.id}" style="animation-delay:${i * 0.04}s">
      <div class="card-name">${escapeHtml(p.name || 'Untitled')}</div>
      <div class="card-meta">
        <span class="card-date">${formatDate(p.date)}</span>
        ${p.tableData && hasTableContent(p.tableData) ? '<span class="card-badge">Table</span>' : ''}
      </div>
      ${p.ocrText ? `<div class="card-preview">${escapeHtml(p.ocrText.slice(0, 120))}${p.ocrText.length > 120 ? '…' : ''}</div>` : ''}
    </div>
  `).join('');

  container.querySelectorAll('.proposal-card').forEach(card => {
    card.addEventListener('click', () => openDetail(card.dataset.id));
  });
}

function hasTableContent(tableData) {
  return tableData && tableData.some(r => r.division || r.comments || r.additionalComments);
}

// ── SEARCH ──────────────────────────────────────
$('search-input').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  $('search-clear').classList.toggle('hidden', !q);
  if (!q) { renderList(proposals); return; }
  const filtered = proposals.filter(p =>
    (p.name || '').toLowerCase().includes(q) ||
    (p.ocrText || '').toLowerCase().includes(q)
  );
  renderList(filtered);
});
$('search-clear').addEventListener('click', () => {
  $('search-input').value = '';
  $('search-clear').classList.add('hidden');
  renderList(proposals);
});

// ── FAB ─────────────────────────────────────────
$('fab-add').addEventListener('click', () => openEdit(null));

// ── EDIT VIEW ────────────────────────────────────
function openEdit(id) {
  editingId = id;
  currentImageDataUrl = IMAGE_CLEARED; // default: no new image selected
  ocrRunning = false;

  if (id) {
    const p = proposals.find(x => x.id === id);
    if (!p) return;
    $('edit-title').textContent = 'Edit Proposal';
    $('field-name').value = p.name || '';
    $('field-ocr').value = p.ocrText || '';
    editingTableData = p.tableData ? JSON.parse(JSON.stringify(p.tableData)) : makeEmptyTable();
    // date
    const isFixed = p.date && p.date !== 'Not Fixed';
    $('date-toggle').checked = isFixed;
    updateDateToggle(isFixed);
    if (isFixed) $('field-date').value = p.date;
    // restore saved image if present
    if (p.imageData) {
      currentImageDataUrl = p.imageData;
      $('image-preview').src = p.imageData;
      $('image-preview-wrap').classList.remove('hidden');
      $('clear-image-btn').classList.remove('hidden');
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

  // reset image UI
  $('image-preview-wrap').classList.add('hidden');
  $('image-preview').src = '';
  $('ocr-status').classList.add('hidden');
  $('ocr-error').classList.add('hidden');
  $('clear-image-btn').classList.add('hidden');
  $('file-upload').value = '';
  $('camera-capture').value = '';

  navigate('edit');
}

$('back-btn').addEventListener('click', () => {
  if (ocrRunning) { showToast('OCR is running, please wait…'); return; }
  goBack();
  renderList(proposals);
});

$('save-btn').addEventListener('click', saveProposal);

function saveProposal() {
  if (ocrRunning) { showToast('Please wait for OCR to finish.'); return; }

  const name = $('field-name').value.trim();
  if (!name) { showToast('Proposal name is required.'); $('field-name').focus(); return; }

  const isFixed = $('date-toggle').checked;
  const date = isFixed ? ($('field-date').value || 'Not Fixed') : 'Not Fixed';
  const ocrText = $('field-ocr').value.trim();

  // Resolve image to store:
  // - IMAGE_CLEARED = untouched → keep existing saved image (or null for new)
  // - null = explicitly cleared → store null
  // - string = new image selected → store it
  const resolveImage = (existing) => {
    if (currentImageDataUrl === IMAGE_CLEARED) return existing || null;
    return currentImageDataUrl; // null (cleared) or new base64
  };

  // Warn if image is large (>1.4MB base64 ≈ ~1MB file)
  if (typeof currentImageDataUrl === 'string' && currentImageDataUrl !== IMAGE_CLEARED && currentImageDataUrl.length > 1_400_000) {
    showToast('Large image stored — if save fails, use a smaller image.');
  }

  if (editingId) {
    const idx = proposals.findIndex(p => p.id === editingId);
    if (idx !== -1) {
      proposals[idx] = {
        ...proposals[idx],
        name, date, ocrText,
        tableData: editingTableData,
        imageData: resolveImage(proposals[idx].imageData),
        updatedAt: Date.now(),
      };
    }
  } else {
    proposals.unshift({
      id: generateId(),
      name, date, ocrText,
      tableData: editingTableData,
      imageData: resolveImage(null),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }

  saveProposals(proposals);
  showToast('Saved!');
  goBack();
  renderList(proposals);
}

// ── DATE TOGGLE ──────────────────────────────────
$('date-toggle').addEventListener('change', e => updateDateToggle(e.target.checked));

function updateDateToggle(isFixed) {
  $('toggle-label').textContent = isFixed ? 'Fixed Date' : 'Not Fixed';
  $('field-date').classList.toggle('hidden', !isFixed);
  if (isFixed && !$('field-date').value) {
    $('field-date').value = new Date().toISOString().slice(0, 10);
  }
}

// ── IMAGE / OCR ──────────────────────────────────
function handleImageFile(file) {
  if (!file || !file.type.startsWith('image/')) return;

  const reader = new FileReader();
  reader.onload = e => {
    currentImageDataUrl = e.target.result; // real base64 data
    $('image-preview').src = currentImageDataUrl;
    $('image-preview-wrap').classList.remove('hidden');
    $('clear-image-btn').classList.remove('hidden');
    runOCR(currentImageDataUrl);
  };
  reader.readAsDataURL(file);
}

$('file-upload').addEventListener('change', e => { if (e.target.files[0]) handleImageFile(e.target.files[0]); });
$('camera-capture').addEventListener('change', e => { if (e.target.files[0]) handleImageFile(e.target.files[0]); });

$('clear-image-btn').addEventListener('click', () => {
  currentImageDataUrl = null;  // null = explicitly cleared → wipe saved image on next save
  $('image-preview').src = '';
  $('image-preview-wrap').classList.add('hidden');
  $('clear-image-btn').classList.add('hidden');
  $('ocr-status').classList.add('hidden');
  $('ocr-error').classList.add('hidden');
  $('file-upload').value = '';
  $('camera-capture').value = '';
});

async function runOCR(dataUrl) {
  ocrRunning = true;
  $('save-btn').disabled = true;
  $('ocr-status').classList.remove('hidden');
  $('ocr-error').classList.add('hidden');

  try {
    const { createWorker } = Tesseract;

    // Explicitly pin all CDN paths so Tesseract doesn't try to resolve them
    // dynamically (which fails in many local/offline environments)
    const worker = await createWorker('eng', 1, {
      workerPath: 'https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/4.1.1/worker.min.js',
      langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      corePath: 'https://cdnjs.cloudflare.com/ajax/libs/tesseract.js-core/4.0.4/tesseract-core-simd-lstm.wasm.js',
      logger: m => {
        // Show progress percentage while recognizing
        if (m.status === 'recognizing text') {
          const pct = Math.round((m.progress || 0) * 100);
          const statusEl = $('ocr-status');
          if (statusEl) {
            const span = statusEl.querySelector('span');
            if (span) span.textContent = `Extracting text… ${pct}%`;
          }
        }
      },
    });

    const { data: { text } } = await worker.recognize(dataUrl);
    await worker.terminate();

    $('field-ocr').value = text.trim();
    $('ocr-status').classList.add('hidden');
    showToast('Text extracted!');
  } catch (err) {
    console.error('OCR error:', err);
    $('ocr-status').classList.add('hidden');
    $('ocr-error').classList.remove('hidden');
  } finally {
    ocrRunning = false;
    $('save-btn').disabled = false;
  }
}

// ── TABLE ────────────────────────────────────────
const ROWS = 30;

function makeEmptyTable() {
  return Array.from({ length: ROWS }, () => ({ division: '', comments: '', additionalComments: '' }));
}

function openTable() {
  if (!editingTableData) editingTableData = makeEmptyTable();
  renderTable(editingTableData);
  navigate('table');
}

$('open-table-btn').addEventListener('click', openTable);

$('table-back-btn').addEventListener('click', () => {
  syncTableData();
  goBack();
});
$('table-save-btn').addEventListener('click', () => {
  syncTableData();
  showToast('Table saved!');
  goBack();
});

function renderTable(data) {
  const tbody = $('table-body');
  tbody.innerHTML = '';
  data.forEach((row, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><div class="table-num">${i + 1}</div></td>
      <td><textarea class="table-cell" data-row="${i}" data-col="division" placeholder="—" rows="2">${escapeHtml(row.division)}</textarea></td>
      <td><textarea class="table-cell" data-row="${i}" data-col="comments" placeholder="—" rows="2">${escapeHtml(row.comments)}</textarea></td>
      <td><textarea class="table-cell" data-row="${i}" data-col="additionalComments" placeholder="—" rows="2">${escapeHtml(row.additionalComments)}</textarea></td>
    `;
    tbody.appendChild(tr);
  });
}

function syncTableData() {
  document.querySelectorAll('.table-cell').forEach(cell => {
    const row = parseInt(cell.dataset.row);
    const col = cell.dataset.col;
    if (editingTableData[row]) editingTableData[row][col] = cell.value;
  });
}

// ── DETAIL VIEW ──────────────────────────────────
function openDetail(id) {
  const p = proposals.find(x => x.id === id);
  if (!p) return;
  detailId = id;

  $('detail-title').textContent = p.name || 'Proposal';
  $('detail-name').textContent = p.name || 'Untitled';
  $('detail-date').textContent = formatDate(p.date);
  $('detail-ocr').textContent = p.ocrText || '';

  // Show image if stored
  const imgWrap = $('detail-image-wrap');
  const imgEl = $('detail-image');
  if (p.imageData && imgWrap && imgEl) {
    imgEl.src = p.imageData;
    imgWrap.classList.remove('hidden');
  } else if (imgWrap) {
    imgWrap.classList.add('hidden');
  }

  navigate('detail');
}

$('detail-back-btn').addEventListener('click', () => {
  goBack();
  renderList(proposals);
});

$('detail-edit-btn').addEventListener('click', () => {
  openEdit(detailId);
});

$('detail-table-btn').addEventListener('click', () => {
  const p = proposals.find(x => x.id === detailId);
  if (!p) return;
  editingTableData = p.tableData ? JSON.parse(JSON.stringify(p.tableData)) : makeEmptyTable();
  editingId = detailId; // so save goes back to right proposal
  renderTable(editingTableData);
  navigate('table');
});

$('detail-delete-btn').addEventListener('click', () => {
  if (!confirm('Delete this proposal? This cannot be undone.')) return;
  proposals = proposals.filter(p => p.id !== detailId);
  saveProposals(proposals);
  showToast('Proposal deleted.');
  // go back twice (past detail to list)
  history = ['list'];
  Object.values(views).forEach(v => v.classList.remove('active', 'slide-left'));
  views.list.classList.add('active');
  renderList(proposals);
});

// ── HELPERS ──────────────────────────────────────
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function escapeHtml(str) {
  return (str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function formatDate(d) {
  if (!d || d === 'Not Fixed') return 'Not Fixed';
  try {
    const dt = new Date(d + 'T00:00:00');
    return dt.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  } catch { return d; }
}

let toastTimer;
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.classList.add('hidden'), 320);
  }, 2400);
}

// ── SERVICE WORKER REG ────────────────────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js')
      .then(() => console.log('SW registered'))
      .catch(e => console.warn('SW registration failed:', e));
  });
}
