/**
 * app.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Lógica de interfaz de usuario: carga de imagen, controles,
 * orquestación del pipeline y presentación de resultados.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/* ─────────────────────── ELEMENTOS DEL DOM ─────────────────────────── */
const $  = id => document.getElementById(id);
const dropZone        = $('dropZone');
const fileInput       = $('fileInput');
const browseBtn       = $('browseBtn');
const clearBtn        = $('clearBtn');
const previewContainer= $('previewContainer');
const previewCanvas   = $('previewCanvas');
const previewMeta     = $('previewMeta');
const processBtn      = $('processBtn');
const progressWrap    = $('progressWrap');
const progressFill    = $('progressFill');
const progressLabel   = $('progressLabel');
const resultsSection  = $('resultsSection');
const resultsGrid     = $('resultsGrid');
const resultsGridTech = $('resultsGridTech');
const downloadBtns    = $('downloadBtns');
const downloadBtnsTech= $('downloadBtnsTech');
const metricObjects   = $('metricObjects');

const thresholdSlider = $('thresholdSlider');
const thresholdValue  = $('thresholdValue');
const otsuCheck       = $('otsuCheck');
const kernelSlider    = $('kernelSlider');
const kernelValue     = $('kernelValue');
const metricArea      = $('metricArea');
const metricPerim     = $('metricPerim');
const metricThresh    = $('metricThresh');
const workCanvas      = $('workCanvas');
const uploadSection   = $('uploadSection');

/* ────────────────────────────── STATE ──────────────────────────────── */
let currentImageData = null;   // ImageData de la imagen cargada
let currentFile      = null;   // File original
let resultCanvases   = [];     // Array de canvas generados en resultados

/* ─────────────────────────── SLIDERS ───────────────────────────────── */
thresholdSlider.addEventListener('input', () => {
  thresholdValue.textContent = thresholdSlider.value;
});

otsuCheck.addEventListener('change', () => {
  const auto = otsuCheck.checked;
  thresholdSlider.disabled = auto;
  if (auto && currentImageData) {
    const gray = computeGrayForOtsu(currentImageData);
    const val  = ImageProcessor.otsuThreshold(gray);
    thresholdSlider.value      = val;
    thresholdValue.textContent = val;
  }
});

kernelSlider.addEventListener('input', () => {
  kernelValue.textContent = kernelSlider.value;
});

/* ───────────────────────── DRAG & DROP ─────────────────────────────── */
dropZone.addEventListener('dragover', e => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('drag-over');
});

dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) loadFile(file);
});

dropZone.addEventListener('click', () => fileInput.click());
browseBtn.addEventListener('click', e => { e.stopPropagation(); fileInput.click(); });

fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) loadFile(fileInput.files[0]);
});

clearBtn.addEventListener('click', resetAll);
processBtn.addEventListener('click', startProcessing);

/* ───────────────────────── LOAD IMAGE ──────────────────────────────── */
function loadFile(file) {
  currentFile = file;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    // Dibuja en el canvas de trabajo para obtener ImageData
    workCanvas.width  = img.naturalWidth;
    workCanvas.height = img.naturalHeight;
    const ctx = workCanvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    currentImageData = ctx.getImageData(0, 0, img.naturalWidth, img.naturalHeight);

    // Preview
    previewCanvas.width  = img.naturalWidth;
    previewCanvas.height = img.naturalHeight;
    previewCanvas.getContext('2d').drawImage(img, 0, 0);

    previewMeta.textContent =
      `${file.name}  ·  ${img.naturalWidth} × ${img.naturalHeight} px  ·  ${(file.size / 1024).toFixed(1)} KB`;

    // Si Otsu está activo, recalcular con la nueva imagen
    if (otsuCheck.checked) {
      const gray = computeGrayForOtsu(currentImageData);
      const val  = ImageProcessor.otsuThreshold(gray);
      thresholdSlider.value      = val;
      thresholdValue.textContent = val;
    }

    showPreview();
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

function showPreview() {
  dropZone.classList.add('hidden');
  previewContainer.classList.remove('hidden');
  resultsSection.classList.add('hidden');
  progressWrap.classList.add('hidden');
}

/* ────────────────────────── PROCESSING ─────────────────────────────── */
async function startProcessing() {
  if (!currentImageData) return;

  const threshold_val = parseInt(thresholdSlider.value, 10);
  const kernelSize    = parseInt(kernelSlider.value, 10);
  const useOtsu       = otsuCheck.checked;

  // UI: deshabilitar botón, mostrar progreso
  processBtn.disabled = true;
  processBtn.querySelector('.btn-text').textContent = 'Procesando…';
  progressWrap.classList.remove('hidden');
  resultsSection.classList.add('hidden');
  setProgress(0, 'Iniciando…');
  resetSteps();

  // Necesitamos ceder el hilo para que el DOM se actualice antes de
  // comenzar el trabajo pesado (todo es síncrono en processing.js)
  await sleep(30);

  const labels = [
    'Aplicando filtro bilateral y mediana…',
    'Umbralización con valor ' + threshold_val + '…',
    'Operaciones morfológicas (Close + Open)…',
    'Detectando componente principal…',
    'Extrayendo objeto…',
  ];

  let stepIndex = 0;

  const onStep = async (s) => {
    stepIndex = s;
    markStep(s);
    setProgress((s / 5) * 100, labels[s - 1]);
    await sleep(20); // render frame
  };

  let result;
  try {
    result = await ImageProcessor.run(
      currentImageData,
      threshold_val,
      kernelSize,
      useOtsu,
      onStep
    );
  } catch (err) {
    console.error('Error en procesamiento:', err);
    processBtn.disabled = false;
    processBtn.querySelector('.btn-text').textContent = 'Iniciar Procesamiento';
    progressLabel.textContent = '❌ Error: ' + err.message;
    return;
  }

  setProgress(100, 'Completado ✓');
  await sleep(400);

  showResults(result);

  processBtn.disabled = false;
  processBtn.querySelector('.btn-text').textContent = 'Iniciar Procesamiento';
}

/* ────────────────────────── SHOW RESULTS ───────────────────────────── */
function showResults(result) {
  progressWrap.classList.add('hidden');
  resultsSection.classList.remove('hidden');

  // Métricas siempre visibles
  metricArea.textContent    = result.area.toLocaleString('es-MX');
  metricPerim.textContent   = result.perimeter.toLocaleString('es-MX');
  metricThresh.textContent  = result.threshold;
  metricObjects.textContent = result.objectCount;

  // Limpiar grids
  resultsGrid.innerHTML      = '';
  downloadBtns.innerHTML     = '';
  resultsGridTech.innerHTML  = '';
  downloadBtnsTech.innerHTML = '';
  resultCanvases = [];

  // Índices de etapas que van a cada pestaña:
  // Segmentación: fondo negro (4) y fondo blanco (5)
  // Técnicos: original (0), limpieza (1), umbral+morf (2), máscara (3), contorno (generado aparte)
  const segIdx  = [4, 5];
  const techIdx = [0, 1, 2, 3];

  function makeCard(imageData, label, delay) {
    const card = document.createElement('div');
    card.className = 'result-card';
    card.style.animationDelay = delay + 's';

    const wrap = document.createElement('div');
    wrap.className = 'card-canvas-wrap';

    const canvas = document.createElement('canvas');
    canvas.width  = imageData.width;
    canvas.height = imageData.height;
    canvas.getContext('2d').putImageData(imageData, 0, 0);

    wrap.appendChild(canvas);

    const title = document.createElement('p');
    title.className = 'card-title';
    title.textContent = label.toUpperCase();

    card.appendChild(wrap);
    card.appendChild(title);
    return { card, canvas };
  }

  function makeDownloadBtn(canvas, label, index) {
    const btn = document.createElement('button');
    btn.className = 'dl-btn';
    btn.textContent = `↓ ${index}. ${label.split('(')[0].trim()}`;
    btn.addEventListener('click', () => downloadCanvas(canvas, slugify(label)));
    return btn;
  }

  // Pestaña SEGMENTACIÓN
  segIdx.forEach((i, n) => {
    const stage = result.stages[i];
    const { card, canvas } = makeCard(stage.id, stage.label, n * 0.08);
    resultsGrid.appendChild(card);
    downloadBtns.appendChild(makeDownloadBtn(canvas, stage.label, n + 1));
    resultCanvases.push({ canvas, label: stage.label });
  });

  // Contorno verde también en segmentación
  const { card: segContourCard, canvas: segContourCanvas } = makeCard(result.contorno_vis, 'Contorno (verde)', segIdx.length * 0.08);
  resultsGrid.appendChild(segContourCard);
  downloadBtns.appendChild(makeDownloadBtn(segContourCanvas, 'Contorno verde', segIdx.length + 1));

  // Pestaña TÉCNICOS
  techIdx.forEach((i, n) => {
    const stage = result.stages[i];
    const { card, canvas } = makeCard(stage.id, stage.label, n * 0.08);
    resultsGridTech.appendChild(card);
    downloadBtnsTech.appendChild(makeDownloadBtn(canvas, stage.label, n + 1));
  });

  // Contorno verde → solo en técnicos
  const { card: cCard, canvas: cCanvas } = makeCard(result.contorno_vis, 'Contorno (verde)', techIdx.length * 0.08);
  resultsGridTech.appendChild(cCard);
  const cBtn = document.createElement('button');
  cBtn.className = 'dl-btn';
  cBtn.textContent = `↓ ${techIdx.length + 1}. Contorno`;
  cBtn.addEventListener('click', () => downloadCanvas(cCanvas, 'contorno_verde'));
  downloadBtnsTech.appendChild(cBtn);

  // Activar tab segmentación por defecto
  switchTab('segmentacion');
}

/* ──────────────────────────── TABS ─────────────────────────────────── */
document.addEventListener('click', e => {
  const btn = e.target.closest('.tab-btn');
  if (!btn) return;
  switchTab(btn.dataset.tab);
});

function switchTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-panel').forEach(p => {
    p.classList.toggle('hidden', p.id !== 'tab-' + tabId);
  });
}

/* ────────────────────────── DOWNLOAD ───────────────────────────────── */
function downloadCanvas(canvas, name) {
  canvas.toBlob(blob => {
    const url = URL.createObjectURL(blob);
    const a   = document.createElement('a');
    a.href     = url;
    a.download = name + '.png';
    a.click();
    URL.revokeObjectURL(url);
  }, 'image/png');
}

function slugify(str) {
  return str.toLowerCase()
    .replace(/[áàä]/g,'a').replace(/[éèë]/g,'e')
    .replace(/[íìï]/g,'i').replace(/[óòö]/g,'o')
    .replace(/[úùü]/g,'u')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/* ─────────────────────── PROGRESS HELPERS ──────────────────────────── */
function setProgress(pct, label) {
  progressFill.style.width = pct + '%';
  progressLabel.textContent = label;
}

function markStep(n) {
  for (let i = 1; i <= 5; i++) {
    const el = $('step' + i);
    el.classList.remove('active', 'done');
    if (i < n) el.classList.add('done');
    if (i === n) el.classList.add('active');
  }
}

function resetSteps() {
  for (let i = 1; i <= 5; i++) {
    const el = $('step' + i);
    el.classList.remove('active', 'done');
  }
}

/* ───────────────────────────── RESET ───────────────────────────────── */
function resetAll() {
  currentImageData = null;
  currentFile      = null;
  fileInput.value  = '';

  dropZone.classList.remove('hidden');
  previewContainer.classList.add('hidden');
  resultsSection.classList.add('hidden');
  progressWrap.classList.add('hidden');

  resultsGrid.innerHTML      = '';
  downloadBtns.innerHTML     = '';
  resultsGridTech.innerHTML  = '';
  downloadBtnsTech.innerHTML = '';
  resultCanvases             = [];

  metricArea.textContent    = '—';
  metricPerim.textContent   = '—';
  metricThresh.textContent  = '—';
  metricObjects.textContent = '—';

  thresholdSlider.value   = 112;
  thresholdValue.textContent = 112;
  otsuCheck.checked       = false;
  thresholdSlider.disabled = false;
  kernelSlider.value      = 5;
  kernelValue.textContent = 5;
}

/* ────────────────────────── UTILITY ────────────────────────────────── */
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/** Conversión rápida a gris para calcular Otsu en el preview (sin filtros) */
function computeGrayForOtsu(imageData) {
  const { data, width, height } = imageData;
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const b = i * 4;
    gray[i] = Math.round(0.299 * data[b] + 0.587 * data[b+1] + 0.114 * data[b+2]);
  }
  return gray;
}