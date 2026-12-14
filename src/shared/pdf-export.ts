import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';

export type PdfPaperFormat = 'a4' | 'a3' | 'a5' | 'letter' | 'legal';
export type PdfOrientation = 'portrait' | 'landscape';

export interface PdfExportOptions {
  format: PdfPaperFormat;
  orientation: PdfOrientation;
  marginMm: number;
}

export interface AvoidBreakRange {
  top: number;
  bottom: number;
  keepWithNext?: boolean;
}

const AVOID_BREAK_SELECTOR =
  'h1, h2, h3, h4, h5, h6, tr, pre, blockquote, .mermaid-block, .plantuml-block, .chromex-math-block, img, p, li';

function parseRgbColor(colorStr: string): [number, number, number] {
  const match = colorStr.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!match) return [255, 255, 255];
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function sanitizePdfFileName(rawName: string): string {
  const base = rawName.split('/').pop()?.trim() || 'document';
  const stripped = base.replace(/\.(?:markdown|mdown|mkdn|md|mkd|mdwn|mdtxt|mdtext|text)$/i, '');
  const clean = stripped.replace(/[<>:"/\\|?*]+/g, '_') || 'document';
  return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
}

/**
 * Collect vertical bounding boxes (scaled to canvas coordinates) for elements
 * that should not be sliced across PDF page boundaries.
 */
export function collectAvoidBreakRanges(element: HTMLElement, scaleY: number): AvoidBreakRange[] {
  const rootRect = element.getBoundingClientRect();
  const ranges: AvoidBreakRange[] = [];

  for (const node of element.querySelectorAll<HTMLElement>(AVOID_BREAK_SELECTOR)) {
    const rect = node.getBoundingClientRect();
    if (rect.height <= 0) continue;

    const top = (rect.top - rootRect.top) * scaleY;
    const bottom = (rect.bottom - rootRect.top) * scaleY;
    if (bottom <= top) continue;

    ranges.push({
      top,
      bottom,
      keepWithNext: /^H[1-6]$/.test(node.tagName),
    });
  }

  return ranges;
}

/**
 * Scan upward from targetY to minY for a clean horizontal cut line that avoids slicing text.
 */
export function findWhitespaceCutRow(
  canvas: HTMLCanvasElement,
  targetY: number,
  minY: number,
  bgRgb: [number, number, number]
): number {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) {
    return targetY;
  }

  const searchTop = Math.max(1, Math.min(canvas.height - 1, Math.floor(minY)));
  const searchBottom = Math.max(searchTop, Math.min(canvas.height - 1, Math.floor(targetY)));
  const bandHeight = searchBottom - searchTop + 1;

  const { data } = ctx.getImageData(0, searchTop, canvas.width, bandHeight);
  const startX = Math.floor(canvas.width * 0.02);
  const endX = Math.max(startX + 1, Math.ceil(canvas.width * 0.98));
  const stepX = 2;
  const [bgR, bgG, bgB] = bgRgb;

  let minTransitions = Number.POSITIVE_INFINITY;
  let bestRunBottom = searchBottom;
  let bestRunTop = searchBottom;
  let currentRunBottom = -1;

  for (let y = searchBottom; y >= searchTop; y--) {
    const rowOffset = (y - searchTop) * canvas.width * 4;
    let samples = 0;
    let bgMismatches = 0;
    let transitions = 0;
    let prevR = data[rowOffset + startX * 4];
    let prevG = data[rowOffset + startX * 4 + 1];
    let prevB = data[rowOffset + startX * 4 + 2];

    for (let x = startX; x < endX; x += stepX) {
      const idx = rowOffset + x * 4;
      const pr = data[idx];
      const pg = data[idx + 1];
      const pb = data[idx + 2];

      samples++;
      if (Math.abs(pr - bgR) > 14 || Math.abs(pg - bgG) > 14 || Math.abs(pb - bgB) > 14) {
        bgMismatches++;
      }

      if (Math.abs(pr - prevR) + Math.abs(pg - prevG) + Math.abs(pb - prevB) > 30) {
        transitions++;
      }
      prevR = pr;
      prevG = pg;
      prevB = pb;
    }

    if (samples > 0 && bgMismatches <= Math.floor(samples * 0.015)) {
      return y;
    }

    if (transitions < minTransitions) {
      minTransitions = transitions;
      bestRunBottom = y;
      bestRunTop = y;
      currentRunBottom = y;
    } else if (transitions === minTransitions) {
      if (currentRunBottom >= 0 && y === bestRunTop - 1) {
        bestRunTop = y;
      } else if (currentRunBottom < 0) {
        // Ignore separated earlier runs; prefer the contiguous run closest to searchBottom
      }
    } else if (currentRunBottom >= 0) {
      currentRunBottom = -1;
    }
  }

  return Math.floor((bestRunTop + bestRunBottom) / 2);
}

/**
 * Compute a safe page bottom cut Y that keeps table rows, headings, code blocks,
 * paragraphs, and diagrams intact across page boundaries.
 */
export function computeSmartPageCutY(params: {
  startY: number;
  maxPageHeightPx: number;
  totalHeightPx: number;
  avoidRanges: AvoidBreakRange[];
  fallbackWhitespaceCut?: (minY: number, maxEndY: number) => number;
}): number {
  const { startY, maxPageHeightPx, totalHeightPx, avoidRanges, fallbackWhitespaceCut } = params;
  const idealEndY = Math.min(totalHeightPx, startY + maxPageHeightPx);
  if (idealEndY >= totalHeightPx) {
    return totalHeightPx;
  }

  const minForwardProgressPx = Math.max(8, Math.floor(maxPageHeightPx * 0.15));
  const oversizedHeightThreshold = maxPageHeightPx * 0.92;
  const orphanHeadingMarginPx = Math.min(80, Math.floor(maxPageHeightPx * 0.12));

  let candidateCutY = idealEndY;
  let adjustedByBlock = false;

  for (let pass = 0; pass < 5; pass++) {
    let earliestStraddleTop: number | null = null;

    for (const range of avoidRanges) {
      const rangeHeight = range.bottom - range.top;
      if (rangeHeight > oversizedHeightThreshold) {
        continue;
      }
      if (
        range.top < candidateCutY &&
        range.bottom > candidateCutY &&
        range.top > startY + minForwardProgressPx
      ) {
        if (earliestStraddleTop === null || range.top < earliestStraddleTop) {
          earliestStraddleTop = range.top;
        }
      }
    }

    let nextCutY = candidateCutY;
    if (earliestStraddleTop !== null) {
      nextCutY = Math.max(startY + 1, Math.floor(earliestStraddleTop) - 1);
      adjustedByBlock = true;
    }

    // Avoid leaving a heading orphaned right above the page break
    let pulledHeadingTop: number | null = null;
    for (const range of avoidRanges) {
      if (!range.keepWithNext) continue;
      if (
        range.bottom <= nextCutY &&
        nextCutY - range.bottom < orphanHeadingMarginPx &&
        range.top > startY + minForwardProgressPx
      ) {
        if (pulledHeadingTop === null || range.top < pulledHeadingTop) {
          pulledHeadingTop = range.top;
        }
      }
    }

    if (pulledHeadingTop !== null) {
      nextCutY = Math.max(startY + 1, Math.floor(pulledHeadingTop) - 1);
      adjustedByBlock = true;
    }

    if (nextCutY === candidateCutY) {
      break;
    }
    candidateCutY = nextCutY;
  }

  const hitsOversizedBlock = avoidRanges.some(
    (range) =>
      range.bottom - range.top > oversizedHeightThreshold &&
      range.top < candidateCutY &&
      range.bottom > candidateCutY
  );

  if ((!adjustedByBlock || hitsOversizedBlock) && fallbackWhitespaceCut) {
    const searchWindow = Math.floor(maxPageHeightPx * 0.22);
    const minSearchY = Math.max(
      startY + Math.floor(maxPageHeightPx * 0.5),
      candidateCutY - searchWindow
    );
    const scannedY = fallbackWhitespaceCut(minSearchY, candidateCutY);
    if (scannedY > startY && scannedY <= candidateCutY) {
      return scannedY;
    }
  }

  return Math.max(startY + 1, Math.min(idealEndY, candidateCutY));
}

export async function exportElementToPdf(
  element: HTMLElement,
  fileName: string,
  options: PdfExportOptions
): Promise<void> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  element.classList.add('chromex-pdf-capturing');
  let canvas: HTMLCanvasElement;
  let avoidRanges: AvoidBreakRange[] = [];
  let r = 255;
  let g = 255;
  let b = 255;

  try {
    const computedBg = getComputedStyle(element).backgroundColor || '#ffffff';
    [r, g, b] = parseRgbColor(computedBg);

    const captureWidth = Math.max(element.scrollWidth, element.offsetWidth);
    const captureHeight = Math.max(element.scrollHeight, element.offsetHeight);
    const scaleFactor = 2;

    avoidRanges = collectAvoidBreakRanges(element, scaleFactor);

    const captureOptions = {
      pixelRatio: scaleFactor,
      backgroundColor: computedBg,
      width: captureWidth,
      height: captureHeight,
      style: {
        margin: '0',
        boxShadow: 'none',
        maxWidth: 'none',
        width: `${captureWidth}px`,
      },
      filter: (node: HTMLElement) =>
        !(node instanceof HTMLElement && node.classList.contains('chromex-code-copy')),
    };

    try {
      canvas = await toCanvas(element, captureOptions);
    } catch {
      // Fallback when cross-origin stylesheets prevent reading @font-face rules
      canvas = await toCanvas(element, { ...captureOptions, skipFonts: true });
    }

    if (captureHeight > 0 && Math.abs(canvas.height - captureHeight * scaleFactor) > 4) {
      avoidRanges = collectAvoidBreakRanges(element, canvas.height / captureHeight);
    }
  } finally {
    element.classList.remove('chromex-pdf-capturing');
  }

  const pdf = new jsPDF({
    unit: 'mm',
    format: options.format,
    orientation: options.orientation,
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = Math.max(0, options.marginMm);
  const printableWidth = pageWidth - margin * 2;
  const printableHeight = pageHeight - margin * 2;

  const mmPerPx = printableWidth / canvas.width;
  const sliceMaxPx = Math.max(1, Math.floor(printableHeight / mmPerPx));

  let readbackCanvas: HTMLCanvasElement | null = null;
  const getReadbackCanvas = (): HTMLCanvasElement => {
    if (!readbackCanvas) {
      readbackCanvas = document.createElement('canvas');
      readbackCanvas.width = canvas.width;
      readbackCanvas.height = canvas.height;
      const rctx = readbackCanvas.getContext('2d', { willReadFrequently: true });
      rctx?.drawImage(canvas, 0, 0);
    }
    return readbackCanvas;
  };

  let offsetY = 0;
  let pageIndex = 0;

  while (offsetY < canvas.height) {
    const nextCutY = computeSmartPageCutY({
      startY: offsetY,
      maxPageHeightPx: sliceMaxPx,
      totalHeightPx: canvas.height,
      avoidRanges,
      fallbackWhitespaceCut: (minY, maxEndY) =>
        findWhitespaceCutRow(getReadbackCanvas(), maxEndY, minY, [r, g, b]),
    });
    const sliceHeightPx = Math.max(1, Math.min(sliceMaxPx, nextCutY - offsetY));
    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = canvas.width;
    pageCanvas.height = sliceHeightPx;

    const ctx = pageCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        offsetY,
        canvas.width,
        sliceHeightPx,
        0,
        0,
        canvas.width,
        sliceHeightPx
      );
    }

    if (pageIndex > 0) {
      pdf.addPage();
    }

    pdf.setFillColor(r, g, b);
    pdf.rect(0, 0, pageWidth, pageHeight, 'F');

    const sliceHeightMm = sliceHeightPx * mmPerPx;
    const imgData = pageCanvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', margin, margin, printableWidth, sliceHeightMm, undefined, 'FAST');

    offsetY += sliceHeightPx;
    pageIndex++;
  }

  pdf.save(sanitizePdfFileName(fileName));
}

export function printElementAsVectorPdf(options: PdfExportOptions): void {
  const existingStyle = document.getElementById('chromex-dynamic-page-style');
  existingStyle?.remove();

  const styleEl = document.createElement('style');
  styleEl.id = 'chromex-dynamic-page-style';
  styleEl.textContent = `@page { size: ${options.format} ${options.orientation}; margin: ${options.marginMm}mm; }`;
  document.head.appendChild(styleEl);

  const cleanup = () => {
    styleEl.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}

export function openPdfExportModal(params: {
  getTargetElement: () => HTMLElement | null;
  getFileName: () => string;
}): void {
  const existing = document.getElementById('chromex-pdf-modal');
  existing?.remove();

  const target = params.getTargetElement();
  if (!target) {
    alert('No Markdown content is currently open to export as PDF.');
    return;
  }

  const backdrop = document.createElement('div');
  backdrop.id = 'chromex-pdf-modal';
  backdrop.className = 'chromex-pdf-backdrop';

  const dialog = document.createElement('div');
  dialog.className = 'chromex-pdf-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'chromex-pdf-title');

  const displayFileName = sanitizePdfFileName(fileNameHint());

  function fileNameHint(): string {
    return params.getFileName() || 'document';
  }

  const chevronSvg = `<svg class="chromex-select-chevron" width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M6 8l4 4 4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  dialog.innerHTML = `
    <div class="chromex-pdf-header">
      <div>
        <h3 id="chromex-pdf-title">Export PDF</h3>
        <div class="chromex-pdf-subtitle"></div>
      </div>
      <button type="button" class="chromex-pdf-close" aria-label="Close">✕</button>
    </div>
    <div class="chromex-pdf-body">
      <label class="chromex-pdf-field">
        <span class="chromex-pdf-label">Paper Size</span>
        <div class="chromex-select-wrap">
          <select id="chromex-pdf-format">
            <option value="a4" selected>A4 (210 × 297 mm)</option>
            <option value="a3">A3 (297 × 420 mm)</option>
            <option value="a5">A5 (148 × 210 mm)</option>
            <option value="letter">Letter (215.9 × 279.4 mm)</option>
            <option value="legal">Legal (215.9 × 355.6 mm)</option>
          </select>
          ${chevronSvg}
        </div>
      </label>

      <div class="chromex-pdf-field">
        <span class="chromex-pdf-label">Orientation</span>
        <div class="chromex-segmented" role="group" aria-label="Orientation">
          <button type="button" class="chromex-seg-btn active" data-orientation="portrait">
            Portrait
          </button>
          <button type="button" class="chromex-seg-btn" data-orientation="landscape">
            Landscape
          </button>
        </div>
      </div>

      <label class="chromex-pdf-field">
        <span class="chromex-pdf-label">Page Margins</span>
        <div class="chromex-select-wrap">
          <select id="chromex-pdf-margin">
            <option value="0">0 mm (Borderless)</option>
            <option value="5">5 mm (Extra Narrow)</option>
            <option value="8">8 mm (Narrow)</option>
            <option value="10" selected>10 mm (Standard)</option>
            <option value="15">15 mm (Comfortable)</option>
            <option value="20">20 mm (Wide)</option>
            <option value="25">25 mm (Extra Wide / Print)</option>
            <option value="custom">Custom (mm)...</option>
          </select>
          ${chevronSvg}
        </div>
      </label>

      <div id="chromex-pdf-custom-wrap" class="chromex-custom-margin" hidden>
        <label class="chromex-pdf-field">
          <span class="chromex-pdf-label">Custom margin (0 – 50 mm)</span>
          <div class="chromex-input-unit">
            <input id="chromex-pdf-custom-margin" type="number" min="0" max="50" step="1" value="12" />
            <span>mm</span>
          </div>
        </label>
      </div>

      <div id="chromex-pdf-error" class="chromex-pdf-error" hidden></div>
    </div>
    <div class="chromex-pdf-footer">
      <button type="button" id="chromex-pdf-cancel" class="chromex-pdf-btn">Cancel</button>
      <button type="button" id="chromex-pdf-vector" class="chromex-pdf-btn" title="Use Chrome's native Save as PDF dialog for crisp vector text">Print PDF (Vector)</button>
      <button type="button" id="chromex-pdf-submit" class="chromex-pdf-btn primary">Download PDF</button>
    </div>
  `;

  const subtitleEl = dialog.querySelector<HTMLElement>('.chromex-pdf-subtitle')!;
  subtitleEl.textContent = displayFileName;

  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);

  const selFormat = dialog.querySelector<HTMLSelectElement>('#chromex-pdf-format')!;
  const segButtons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.chromex-seg-btn'));
  const selMargin = dialog.querySelector<HTMLSelectElement>('#chromex-pdf-margin')!;
  const customWrap = dialog.querySelector<HTMLElement>('#chromex-pdf-custom-wrap')!;
  const inputCustomMargin = dialog.querySelector<HTMLInputElement>('#chromex-pdf-custom-margin')!;
  const errorBox = dialog.querySelector<HTMLElement>('#chromex-pdf-error')!;
  const btnClose = dialog.querySelector<HTMLButtonElement>('.chromex-pdf-close')!;
  const btnCancel = dialog.querySelector<HTMLButtonElement>('#chromex-pdf-cancel')!;
  const btnVector = dialog.querySelector<HTMLButtonElement>('#chromex-pdf-vector')!;
  const btnSubmit = dialog.querySelector<HTMLButtonElement>('#chromex-pdf-submit')!;

  let selectedOrientation: PdfOrientation = 'portrait';

  const readValidatedOptions = (): PdfExportOptions | null => {
    let marginMm = 10;
    if (selMargin.value === 'custom') {
      const parsed = Number(inputCustomMargin.value);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
        errorBox.textContent = 'Custom margin must be between 0 and 50 mm.';
        errorBox.hidden = false;
        return null;
      }
      marginMm = parsed;
    } else {
      marginMm = Number(selMargin.value);
    }
    errorBox.hidden = true;
    return {
      format: selFormat.value as PdfPaperFormat,
      orientation: selectedOrientation,
      marginMm,
    };
  };

  for (const btn of segButtons) {
    btn.addEventListener('click', () => {
      selectedOrientation = (btn.dataset.orientation as PdfOrientation) || 'portrait';
      for (const b of segButtons) {
        b.classList.toggle('active', b === btn);
      }
    });
  }

  selMargin.addEventListener('change', () => {
    const isCustom = selMargin.value === 'custom';
    customWrap.hidden = !isCustom;
    if (isCustom) {
      inputCustomMargin.focus();
      inputCustomMargin.select();
    }
  });

  const closeModal = () => {
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !btnSubmit.disabled) {
      closeModal();
    }
  };

  window.addEventListener('keydown', onKeyDown);
  btnClose.addEventListener('click', () => {
    if (!btnSubmit.disabled) closeModal();
  });
  btnCancel.addEventListener('click', () => {
    if (!btnSubmit.disabled) closeModal();
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && !btnSubmit.disabled) closeModal();
  });

  btnVector.addEventListener('click', () => {
    const opts = readValidatedOptions();
    if (!opts) return;
    closeModal();
    printElementAsVectorPdf(opts);
  });

  btnSubmit.addEventListener('click', async () => {
    const activeTarget = params.getTargetElement();
    if (!activeTarget) {
      errorBox.textContent = 'No content found to export as PDF.';
      errorBox.hidden = false;
      return;
    }

    const opts = readValidatedOptions();
    if (!opts) return;

    btnSubmit.disabled = true;
    btnVector.disabled = true;
    btnCancel.disabled = true;
    btnSubmit.textContent = 'Generating PDF...';

    try {
      await exportElementToPdf(activeTarget, params.getFileName(), opts);
      closeModal();
    } catch (err) {
      errorBox.textContent =
        err instanceof Error ? `PDF export error: ${err.message}` : 'Failed to generate PDF file.';
      errorBox.hidden = false;
      btnSubmit.disabled = false;
      btnVector.disabled = false;
      btnCancel.disabled = false;
      btnSubmit.textContent = 'Download PDF';
    }
  });
}
