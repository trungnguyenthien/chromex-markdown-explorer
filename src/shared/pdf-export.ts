import html2canvas from 'html2canvas';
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
  const computedBg = getComputedStyle(element).backgroundColor || '#ffffff';
  const [r, g, b] = parseRgbColor(computedBg);

  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    logging: false,
    backgroundColor: computedBg,
    ignoreElements: (el) => el.classList.contains('chromex-code-copy'),
  });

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

export function openPdfExportModal(params: {
  getTargetElement: () => HTMLElement | null;
  getFileName: () => string;
}): void {
  const existing = document.getElementById('chromex-pdf-modal');
  existing?.remove();

  const target = params.getTargetElement();
  if (!target) {
    alert('Chưa có nội dung Markdown nào đang mở để xuất PDF.');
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

  dialog.innerHTML = `
    <div class="chromex-pdf-header">
      <h3 id="chromex-pdf-title">Xuất file PDF</h3>
      <button type="button" class="chromex-pdf-close" aria-label="Đóng">✕</button>
    </div>
    <div class="chromex-pdf-body">
      <label class="chromex-pdf-field">
        <span>Khổ giấy</span>
        <select id="chromex-pdf-format">
          <option value="a4" selected>A4 (210 × 297 mm)</option>
          <option value="a3">A3 (297 × 420 mm)</option>
          <option value="a5">A5 (148 × 210 mm)</option>
          <option value="letter">Letter (215.9 × 279.4 mm)</option>
          <option value="legal">Legal (215.9 × 355.6 mm)</option>
        </select>
      </label>
      <label class="chromex-pdf-field">
        <span>Hướng giấy</span>
        <select id="chromex-pdf-orientation">
          <option value="portrait" selected>Dọc (Portrait)</option>
          <option value="landscape">Ngang (Landscape)</option>
        </select>
      </label>
      <label class="chromex-pdf-field">
        <span>Lề trang</span>
        <select id="chromex-pdf-margin">
          <option value="10" selected>10 mm (Tiêu chuẩn)</option>
          <option value="5">5 mm (Hẹp)</option>
          <option value="0">0 mm (Tràn lề)</option>
        </select>
      </label>
      <div id="chromex-pdf-error" class="chromex-pdf-error" hidden></div>
    </div>
    <div class="chromex-pdf-footer">
      <button type="button" id="chromex-pdf-cancel" class="chromex-pdf-btn">Hủy</button>
      <button type="button" id="chromex-pdf-submit" class="chromex-pdf-btn primary">Tải PDF</button>
    </div>
  `;

  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);

  const selFormat = dialog.querySelector<HTMLSelectElement>('#chromex-pdf-format')!;
  const selOrientation = dialog.querySelector<HTMLSelectElement>('#chromex-pdf-orientation')!;
  const selMargin = dialog.querySelector<HTMLSelectElement>('#chromex-pdf-margin')!;
  const errorBox = dialog.querySelector<HTMLElement>('#chromex-pdf-error')!;
  const btnClose = dialog.querySelector<HTMLButtonElement>('.chromex-pdf-close')!;
  const btnCancel = dialog.querySelector<HTMLButtonElement>('#chromex-pdf-cancel')!;
  const btnSubmit = dialog.querySelector<HTMLButtonElement>('#chromex-pdf-submit')!;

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

  btnSubmit.addEventListener('click', async () => {
    const activeTarget = params.getTargetElement();
    if (!activeTarget) {
      errorBox.textContent = 'Không tìm thấy nội dung để xuất PDF.';
      errorBox.hidden = false;
      return;
    }

    errorBox.hidden = true;
    btnSubmit.disabled = true;
    btnCancel.disabled = true;
    btnSubmit.textContent = 'Đang tạo PDF...';

    try {
      await exportElementToPdf(activeTarget, params.getFileName(), {
        format: selFormat.value as PdfPaperFormat,
        orientation: selOrientation.value as PdfOrientation,
        marginMm: Number(selMargin.value),
      });
      closeModal();
    } catch (err) {
      errorBox.textContent =
        err instanceof Error ? `Lỗi tạo PDF: ${err.message}` : 'Không thể tạo file PDF.';
      errorBox.hidden = false;
      btnSubmit.disabled = false;
      btnCancel.disabled = false;
      btnSubmit.textContent = 'Tải PDF';
    }
  });
}
