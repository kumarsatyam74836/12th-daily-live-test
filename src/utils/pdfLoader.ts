import type { PDFDocumentProxy } from 'pdfjs-dist';

let pdfjsReady: Promise<typeof import('pdfjs-dist')> | null = null;

export async function loadPdfJs() {
  if (!pdfjsReady) {
    pdfjsReady = (async () => {
      const [pdfjs, workerUrlModule] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrlModule.default;
      return pdfjs;
    })();
  }
  return pdfjsReady;
}

export async function openPdfFromFile(file: File): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs();
  const buffer = await file.arrayBuffer();
  return pdfjs.getDocument({ data: buffer }).promise;
}

export async function openPdfFromUrl(url: string): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs();
  return pdfjs.getDocument({ url }).promise;
}

export function destroyPdfDoc(pdf: PDFDocumentProxy | null | undefined): void {
  if (!pdf) return;
  const candidate = pdf as PDFDocumentProxy & { destroy?: () => Promise<void> | void };
  if (typeof candidate.destroy === 'function') {
    void candidate.destroy();
  } else if (typeof pdf.cleanup === 'function') {
    void pdf.cleanup();
  }
}

/**
 * Checks whether extracted PDF text looks clean and readable (not scanned or legacy DevLys/KrutiDev garbled).
 */
export function isTextClearlyReadable(text: string, numPages: number): boolean {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length < Math.max(80, numPages * 40)) {
    return false;
  }
  // Check for replacement characters or suspicious control glyphs common in broken Hindi font encodings
  const brokenCount = (cleaned.match(/[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) || []).length;
  if (brokenCount > cleaned.length * 0.02) {
    return false;
  }
  // If Devanagari script is present, Unicode text layer is usually clean
  const hasDevanagari = /[\u0900-\u097F]{5,}/.test(cleaned);
  // Check if common English option markers or sentences exist
  const hasEnglishOptions = /\(\s*[Aa]\s*\)|\(\s*[Bb]\s*\)|\b[Aa]\s*\)|\bwhat\b|\bwhich\b|\bthe\b/i.test(cleaned);
  // Legacy KrutiDev/DevLys PDFs often have lots of weird punctuation mixed inside words like `;`, `[`, `]`, `~`, `}`
  const weirdSymbols = (cleaned.match(/[a-zA-Z][;\\[\]{}~`^|][a-zA-Z]/g) || []).length;
  if (!hasDevanagari && weirdSymbols > 12) {
    return false;
  }
  return hasDevanagari || hasEnglishOptions;
}

export async function extractPdfTextAllPages(pdf: PDFDocumentProxy): Promise<string> {
  const parts: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (lines) {
      parts.push(`--- PAGE ${p} ---\n${lines}`);
    }
  }
  return parts.join('\n\n');
}

export async function renderPdfPageToJpegBase64(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  scale = 1.6
): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  // Keep rendered canvas reasonably sized so OCR upload stays fast
  const maxDim = 1800;
  const ratio = Math.min(1, maxDim / Math.max(viewport.width, viewport.height));
  const finalViewport = page.getViewport({ scale: scale * ratio });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(finalViewport.width));
  canvas.height = Math.max(1, Math.floor(finalViewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas तैयार नहीं हो सका।');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport: finalViewport, canvas }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl.split(',')[1] || '';
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('File पढ़ने में दिक्कत आई।'));
    reader.readAsDataURL(file);
  });
}
