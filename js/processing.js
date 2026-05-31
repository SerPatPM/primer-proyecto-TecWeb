const ImageProcessor = (() => {


  function newID(w, h) {
    return new ImageData(new Uint8ClampedArray(w * h * 4), w, h);
  }

  const idx = (x, y, w) => (y * w + x) * 4;

  /** Vuelve a gris una imágen */
  function toGray(id) {
    const { width: w, height: h, data: d } = id;
    const gray = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const b = i * 4;
      gray[i] = Math.round(0.299 * d[b] + 0.587 * d[b + 1] + 0.114 * d[b + 2]);
    }
    return gray;
  }

  /** Vuelve a RGB una imágen en escala de grises */
  function grayToID(gray, w, h) {
    const out = newID(w, h);
    for (let i = 0; i < w * h; i++) {
      const b = i * 4;
      out.data[b] = out.data[b + 1] = out.data[b + 2] = gray[i];
      out.data[b + 3] = 255;
    }
    return out;
  }

  /* ─────────────────────────── Filtro Bilateral ───────────────────────── */
  function bilateralFilter(gray, w, h, d = 11, sigmaColor = 80, sigmaSpace = 80) {
    const radius = Math.floor(d / 2);
    const out = new Uint8Array(w * h);
    const twoSigmaColor2 = 2 * sigmaColor * sigmaColor;
    const twoSigmaSpace2 = 2 * sigmaSpace * sigmaSpace;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let wSum = 0, vSum = 0;
        const center = gray[y * w + x];

        for (let dy = -radius; dy <= radius; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -radius; dx <= radius; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const neighbor = gray[ny * w + nx];
            const colorDiff = neighbor - center;
            const spaceDist = dx * dx + dy * dy;
            const w_ = Math.exp(-spaceDist / twoSigmaSpace2 - (colorDiff * colorDiff) / twoSigmaColor2);
            wSum += w_;
            vSum += w_ * neighbor;
          }
        }
        out[y * w + x] = Math.round(vSum / wSum);
      }
    }
    return out;
  }

  function medianBlur3(gray, w, h) {
    const out = new Uint8Array(w * h);
    const win = new Uint8Array(9);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let k = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = Math.max(0, Math.min(w - 1, x + dx));
            const ny = Math.max(0, Math.min(h - 1, y + dy));
            win[k++] = gray[ny * w + nx];
          }
        }
        win.sort();
        out[y * w + x] = win[4]; // mediana de 9 elementos
      }
    }
    return out;
  }

  /* ──────────────────────────── THRESHOLDING ──────────────────────────── */
  function threshold(gray, w, h, thresh = 112) {
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      bin[i] = gray[i] > thresh ? 255 : 0;
    }
    return bin;
  }

  /**
   * Método de Otsu
   * @returns {number} umbral óptimo (0-255)
   */
  function otsuThreshold(gray) {
    // Histograma
    const hist = new Float64Array(256);
    for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
    const total = gray.length;

    let sumAll = 0;
    for (let i = 0; i < 256; i++) sumAll += i * hist[i];

    let sumB = 0, wB = 0, maxVar = 0, bestThresh = 0;

    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = total - wB;
      if (wF === 0) break;

      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sumAll - sumB) / wF;
      const diff = mB - mF;
      const varBetween = wB * wF * diff * diff;

      if (varBetween > maxVar) {
        maxVar = varBetween;
        bestThresh = t;
      }
    }
    return bestThresh;
  }

  /* ─────────────────────────── MORFOLOGÍA ─────────────────────────────── */

  /** Genera un kernel elíptico */
  function ellipticKernel(size) {
    const r = Math.floor(size / 2);
    const kernel = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if ((dx * dx) / (r * r + 0.01) + (dy * dy) / (r * r + 0.01) <= 1) {
          kernel.push([dx, dy]);
        }
      }
    }
    return kernel;
  }

  function dilate(bin, w, h, kernel) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let hit = false;
        for (const [dx, dy] of kernel) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h && bin[ny * w + nx] === 255) {
            hit = true; break;
          }
        }
        out[y * w + x] = hit ? 255 : 0;
      }
    }
    return out;
  }

  function erode(bin, w, h, kernel) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let all = true;
        for (const [dx, dy] of kernel) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h || bin[ny * w + nx] !== 255) {
            all = false; break;
          }
        }
        out[y * w + x] = all ? 255 : 0;
      }
    }
    return out;
  }

  /** MORPH_CLOSE = dilate → erode */
  function morphClose(bin, w, h, kernel, iterations = 1) {
    let b = bin;
    for (let i = 0; i < iterations; i++) {
      b = dilate(b, w, h, kernel);
      b = erode(b, w, h, kernel);
    }
    return b;
  }

  function morphOpen(bin, w, h, kernel, iterations = 1) {
    let b = bin;
    for (let i = 0; i < iterations; i++) {
      b = erode(b, w, h, kernel);
      b = dilate(b, w, h, kernel);
    }
    return b;
  }

  /* ─────────────────────── Deteccion de contornos ────────────────────── */

  /**
   * Encuentra componentes conexas.
   * Devuelve la máscara de la región más grande.
   */
  function largestComponentMaskWithCount(bin, w, h) {
    const visited = new Uint8Array(w * h);
    const regions = [];

    for (let startY = 0; startY < h; startY++) {
      for (let startX = 0; startX < w; startX++) {
        const si = startY * w + startX;
        if (bin[si] !== 255 || visited[si]) continue;

        const queue = [[startX, startY]];
        const region = [];
        visited[si] = 1;

        let qi = 0;
        while (qi < queue.length) {
          const [cx, cy] = queue[qi++];
          region.push([cx, cy]);
          for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const ni = ny * w + nx;
            if (bin[ni] === 255 && !visited[ni]) {
              visited[ni] = 1;
              queue.push([nx, ny]);
            }
          }
        }

        regions.push(region);
      }
    }

    if (regions.length === 0) return { mask: new Uint8Array(w * h), objectCount: 0 };

    const objectCount = regions.length;

    // La máscara final sigue siendo solo la componente de mayor área
    const bestPixels = regions.reduce((a, b) => a.length >= b.length ? a : b);
    const mask = new Uint8Array(w * h);
    for (const [x, y] of bestPixels) mask[y * w + x] = 255;

    return { mask, objectCount };
  }

  /**
   * Calcula el contorno (borde) de la máscara y devuelve los puntos del contorno.
   * Usado para calcular perímetro y dibujar el borde verde.
   */
  function findContourPoints(mask, w, h) {
    const pts = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (mask[y * w + x] !== 255) continue;
        const isEdge =
          x === 0 || x === w - 1 || y === 0 || y === h - 1 ||
          mask[y * w + (x - 1)] === 0 ||
          mask[y * w + (x + 1)] === 0 ||
          mask[(y - 1) * w + x] === 0 ||
          mask[(y + 1) * w + x] === 0;
        if (isEdge) pts.push([x, y]);
      }
    }
    return pts;
  }

  /** Área = cantidad de píxeles en la máscara */
  function computeArea(mask) {
    let a = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i] === 255) a++;
    return a;
  }

  /** Perímetro = cantidad de píxeles de borde (aproximación al arcLength) */
  function computePerimeter(contourPts) {
    return contourPts.length;
  }

  /* ──────────────────────────── EXTRACCIÓN ────────────────────────────── */

  /**
   * Extrae el objeto con fondo negro: pixeles fuera de la máscara → 0.
   * @param {Uint8ClampedArray} rgbaData  datos RGBA originales
   * @param {Uint8Array} mask
   * @param {number} w
   * @param {number} h
   */
  function extractBlack(rgbaData, mask, w, h) {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      if (mask[i] === 255) {
        out[i*4]   = rgbaData[i*4];
        out[i*4+1] = rgbaData[i*4+1];
        out[i*4+2] = rgbaData[i*4+2];
        out[i*4+3] = 255;
      } else {
        out[i*4+3] = 255; // fondo negro
      }
    }
    return new ImageData(out, w, h);
  }

  /**
   * Extrae el objeto con fondo blanco: pixeles fuera de la máscara → 255.
   */
  function extractWhite(rgbaData, mask, w, h) {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      if (mask[i] === 255) {
        out[i*4]   = rgbaData[i*4];
        out[i*4+1] = rgbaData[i*4+1];
        out[i*4+2] = rgbaData[i*4+2];
        out[i*4+3] = 255;
      } else {
        out[i*4] = out[i*4+1] = out[i*4+2] = 255;
        out[i*4+3] = 255;
      }
    }
    return new ImageData(out, w, h);
  }

  /**
   * Dibuja el contorno en verde sobre la imagen RGB (como drawContours en OpenCV).
   */
  function drawContour(rgbaData, contourPts, w, h, thickness = 3) {
    const out = new Uint8ClampedArray(rgbaData); // copia
    for (const [cx, cy] of contourPts) {
      for (let dy = -thickness; dy <= thickness; dy++) {
        for (let dx = -thickness; dx <= thickness; dx++) {
          if (dx*dx + dy*dy > thickness*thickness) continue;
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const i = (ny * w + nx) * 4;
          out[i]   = 0;
          out[i+1] = 255;
          out[i+2] = 0;
          out[i+3] = 255;
        }
      }
    }
    return new ImageData(out, w, h);
  }

  /* ──────────────────────────── Proceso completo ───────────────────────────── */

  /**
   * Pipeline completo. Recibe un ImageData con la imagen original
   * y devuelve todas las etapas + métricas.
   *
   * @param {ImageData} inputID       Imagen original (RGBA)
   * @param {number}    threshold_val Umbral de binarización (default 112)
   * @param {number}    kernelSize    Tamaño del kernel morfológico (default 5)
   * @param {function}  onStep        Callback(stepIndex 1-5) al finalizar cada etapa
   * @returns {object}  { stages: ImageData[], area, perimeter, threshold }
   */
  async function run(inputID, threshold_val = 112, kernelSize = 5, useOtsu = false, onStep = () => {}) {

    const w = inputID.width, h = inputID.height;
    const rgbaData = inputID.data;

    /* 0. Original (ya lo tenemos) */
    const original = inputID;

    /* 1. Conversión a escala de grises + Bilateral + Mediana */
    let gray = toGray(inputID);
    gray = bilateralFilter(gray, w, h, 11, 80, 80);
    gray = medianBlur3(gray, w, h);
    const imgPre = grayToID(gray, w, h);
    onStep(1);

    /* 2. Umbralización — Otsu o manual */
    const finalThresh = useOtsu ? otsuThreshold(gray) : threshold_val;
    let bin = threshold(gray, w, h, finalThresh);
    const mascara_bin = grayToID(bin, w, h);
    onStep(2);

    /* 3. Morfología: Close ×2 + Open ×1 */
    const kernel = ellipticKernel(kernelSize);
    bin = morphClose(bin, w, h, kernel, 2);
    bin = morphOpen(bin, w, h, kernel, 1);
    const mascara_opened = grayToID(bin, w, h);
    onStep(3);

    /* 4. Componente mayor (equivale a contorno de área máxima) */
    const { mask, objectCount } = largestComponentMaskWithCount(bin, w, h);
    const mascara_final = grayToID(mask, w, h);
    const contourPts = findContourPoints(mask, w, h);
    const area = computeArea(mask);
    const perimeter = computePerimeter(contourPts);
    onStep(4);

    /* 5. Extracción */
    const insecto_negro  = extractBlack(rgbaData, mask, w, h);
    const insecto_blanco = extractWhite(rgbaData, mask, w, h);
    const contorno_vis   = drawContour(rgbaData, contourPts, w, h, 3);
    onStep(5);

    return {
      stages: [
        { id: original,       label: 'Original' },
        { id: imgPre,         label: 'Limpieza (Bilateral + Mediana)' },
        { id: mascara_opened, label: 'Umbral + Morfología' },
        { id: mascara_final,  label: 'Máscara final' },
        { id: insecto_negro,  label: 'Objeto (fondo negro)' },
        { id: insecto_blanco, label: 'Objeto (fondo blanco)' },
      ],
      contorno_vis,
      area,
      perimeter,
      threshold: finalThresh,
      objectCount,
    };
  }

  return { run, otsuThreshold };

})();
