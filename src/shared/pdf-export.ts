import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';

export type PdfPaperFormat = 'a4' | 'a3' | 'a5' | 'letter' | 'legal';
export type PdfOrientation = 'portrait' | 'landscape';

export interface PdfExportOptions {
  format: PdfPaperFormat;
  orientation: PdfOrientation;
  marginMm: number;
}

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

export async function exportElementToPdf(
  element: HTMLElement,
  fileName: string,
  options: PdfExportOptions
): Promise<void> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const computedBg = getComputedStyle(element).backgroundColor || '#ffffff';
  const [r, g, b] = parseRgbColor(computedBg);
  const captureWidth = Math.max(element.scrollWidth, element.offsetWidth);
  const captureHeight = Math.max(element.scrollHeight, element.offsetHeight);

  const captureOptions = {
    pixelRatio: 2,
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

  let canvas: HTMLCanvasElement;
  try {
    canvas = await toCanvas(element, captureOptions);
  } catch {
    // Fallback when cross-origin stylesheets prevent reading @font-face rules
    canvas = await toCanvas(element, { ...captureOptions, skipFonts: true });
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

  let offsetY = 0;
  let pageIndex = 0;

  while (offsetY < canvas.height) {
    const sliceHeightPx = Math.min(sliceMaxPx, canvas.height - offsetY);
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
