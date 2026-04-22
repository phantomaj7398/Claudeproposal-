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

// Three states for image during editing:
//   IMAGE_UNTOUCHED  → user hasn't touched image; keep whatever is saved
//   null             → user explicitly cleared it; wipe on save
//   'data:...'       → user picked a new image; save this
const IMAGE_UNTOUCHED = Symbol('untouched');
let currentImage = IMAGE_UNTOUCHED;

// ── DOM ───────────────────────────────────────────
const $ = id => document.getElementById(id);

const views = {
  list:   $('view-list'),
  edit:   $('view-edit'),
  table:  $('view-table'),
  detail: $('view-detail'),
};

// ── ROUTER ───────────────────────────────────────
let navHistory = ['list'];

function navigate(to) {
  const current = navHistory[navHistory.length - 1];
  if (current === to) return;
  views[current].classList.add('slide-left');
  views[to].classList.remove('slide-left');
  views[to].classList.add('active');
  setTimeout(() => views[current].classList.remove('active', 'slide-left'), 320);
  navHistory.push(to);
}

function goBack() {
  if (navHistory.length <= 1) return;
  const current = navHistory.pop();
  const prev = navHistory[navHistory.length - 1];
  views[current].classList.remove('active');
  views[prev].classList.remove('slide-left');
  views[prev].classList.add('active');
}

// ── SPLASH ───────────────────────────────────────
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

// ── LIST ─────────────────────────────────────────
function renderList(list) {
  const container = $('proposal-list');
  const empty = $('empty-state');
  $('proposal-count').textContent = list.length;

  if (!list.length) {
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
        ${hasTableContent(p.tableData) ? '<span class="card-badge">Table</span>' : ''}
        ${p.imageData ? '<span class="card-badge">Image</span>' : ''}
      </div>
      ${p.ocrText ? `<div class="card-preview">${escapeHtml(p.ocrText.slice(0, 120))}${p.ocrText.length > 120 ? '...' : ''}</div>` : ''}
    </div>
  `).join('');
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
  renderList(q ? proposals.filter(p =>
    (p.name || '').toLowerCase().includes(q) ||
    (p.ocrText || '').toLowerCase().includes(q)
  ) : proposals);
});
$('search-clear').addEventListener('click', () => {
  $('search-input').value = '';
  $('search-clear').classList.add('hidden');
  renderList(proposals);
});

$('fab-add').addEventListener('click', () => openEdit(null));

// ── EDIT VIEW ────────────────────────────────────
function openEdit(id) {
  editingId = id;
  ocrRunning = false;
  currentImage = IMAGE_UNTOUCHED;

  // IMPORTANT: reset UI *first*, then restore data below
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
      ? JSON.parse(JSON.stringify(p.tableData))
      : makeEmptyTable();

    const isFixed = p.date && p.date !== 'Not Fixed';
    $('date-toggle').checked = isFixed;
    updateDateToggle(isFixed);
    if (isFixed) $('field-date').value = p.date;

    // Restore saved image — runs AFTER the reset block above
    if (p.imageData) {
      $('image-preview').src = p.imageData;
      $('image-preview-wrap').classList.remove('hidden');
      $('clear-image-btn').classList.remove('hidden');
      // currentImage stays IMAGE_UNTOUCHED = "keep the saved one on save"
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
  if (ocrRunning) { showToast('OCR is running, please wait...'); return; }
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

  const resolveImage = (existing) => {
    if (currentImage === IMAGE_UNTOUCHED) return existing || null;
    return currentImage; // null (cleared) or new data URL
  };

  if (currentImage !== IMAGE_UNTOUCHED && typeof currentImage === 'string'
      && currentImage.length > 1_500_000) {
    showToast('Image is large — storage may fill up.');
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
  if (isFixed && !$('field-date').value)
    $('field-date').value = new Date().toISOString().slice(0, 10);
}

// ── IMAGE ─────────────────────────────────────────
function handleImageFile(file) {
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

$('file-upload').addEventListener('change', e => {
  if (e.target.files[0]) handleImageFile(e.target.files[0]);
});
$('camera-capture').addEventListener('change', e => {
  if (e.target.files[0]) handleImageFile(e.target.files[0]);
});

$('clear-image-btn').addEventListener('click', () => {
  currentImage = null; // explicitly cleared — wipe on next save
  $('image-preview').src = '';
  $('image-preview-wrap').classList.add('hidden');
  $('clear-image-btn').classList.add('hidden');
  $('ocr-status').classList.add('hidden');
  $('ocr-error').classList.add('hidden');
  $('file-upload').value = '';
  $('camera-capture').value = '';
});

// ── OCR ───────────────────────────────────────────
// Uses Tesseract.recognize() — the simple top-level API.
// Avoids createWorker() which requires manually resolving WASM/worker paths
// that often fail on Android Chrome due to CORS / importScripts restrictions.
async function runOCR(dataUrl) {
  ocrRunning = true;
  $('save-btn').disabled = true;
  $('ocr-status').classList.remove('hidden');
  $('ocr-error').classList.add('hidden');

  const setStatus = txt => {
    const span = $('ocr-status').querySelector('span');
    if (span) span.textContent = txt;
  };
  setStatus('Loading OCR engine...');

  try {
    const result = await Tesseract.recognize(dataUrl, 'eng', {
      logger: m => {
        if (m.status === 'loading tesseract core') setStatus('Loading OCR engine...');
        else if (m.status === 'loading language traineddata') setStatus('Loading language data...');
        else if (m.status === 'initializing tesseract') setStatus('Initialising...');
        else if (m.status === 'recognizing text') {
          const pct = Math.round((m.progress || 0) * 100);
          setStatus(`Extracting text... ${pct}%`);
        }
      },
    });

    const text = (result.data.text || '').trim();
    $('field-ocr').value = text;
    $('ocr-status').classList.add('hidden');
    showToast(text ? 'Text extracted!' : 'No text found in image.');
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
  return Array.from({ length: ROWS }, () => ({
    division: '', comments: '', additionalComments: ''
  }));
}

$('open-table-btn').addEventListener('click', () => {
  if (!editingTableData) editingTableData = makeEmptyTable();
  renderTable(editingTableData);
  navigate('table');
});

$('table-back-btn').addEventListener('click', () => { syncTableData(); goBack(); });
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

  const imgWrap = $('detail-image-wrap');
  const imgEl = $('detail-image');
  if (imgWrap && imgEl) {
    if (p.imageData) {
      imgEl.src = p.imageData;
      imgWrap.classList.remove('hidden');
    } else {
      imgEl.src = '';
      imgWrap.classList.add('hidden');
    }
  }

  navigate('detail');
}

$('detail-back-btn').addEventListener('click', () => {
  goBack();
  renderList(proposals);
});

$('detail-edit-btn').addEventListener('click', () => openEdit(detailId));

$('detail-table-btn').addEventListener('click', () => {
  const p = proposals.find(x => x.id === detailId);
  if (!p) return;
  editingId = detailId;
  editingTableData = p.tableData
    ? JSON.parse(JSON.stringify(p.tableData))
    : makeEmptyTable();
  renderTable(editingTableData);
  navigate('table');
});

$('detail-delete-btn').addEventListener('click', () => {
  if (!confirm('Delete this proposal? This cannot be undone.')) return;
  proposals = proposals.filter(p => p.id !== detailId);
  saveProposals(proposals);
  showToast('Proposal deleted.');
  navHistory = ['list'];
  Object.values(views).forEach(v => v.classList.remove('active', 'slide-left'));
  views.list.classList.add('active');
  renderList(proposals);
});

// ── HELPERS ──────────────────────────────────────
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function escapeHtml(s) {
  return (s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatDate(d) {
  if (!d || d === 'Not Fixed') return 'Not Fixed';
  try {
    return new Date(d + 'T00:00:00')
      .toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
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
  }, 2600);
}

// ── SERVICE WORKER ────────────────────────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js')
      .then(() => console.log('SW registered'))
      .catch(e => console.warn('SW failed:', e));
  });
}
