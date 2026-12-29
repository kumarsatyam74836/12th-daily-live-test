import { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { PaperFileInfo } from '../types';
import { apiUrl } from '../utils/client';
import { destroyPdfDoc, openPdfFromUrl } from '../utils/pdfLoader';
import type { PDFDocumentProxy } from 'pdfjs-dist';

interface PaperViewerProps {
  paperFile: PaperFileInfo;
  onClose?: () => void;
}

export function PaperViewer({ paperFile, onClose }: PaperViewerProps) {
  const url = apiUrl(`/api/files/${encodeURIComponent(paperFile.fileId)}`);
  const isPdf =
    paperFile.mimeType === 'application/pdf' ||
    paperFile.originalName.toLowerCase().endsWith('.pdf');
  const isImage = paperFile.mimeType.startsWith('image/');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setNumPages(0);
    setTextContent(null);

    if (isPdf) {
      openPdfFromUrl(url)
        .then((doc) => {
          if (!active) {
            destroyPdfDoc(doc);
            return;
          }
          setPdfDoc(doc);
          setNumPages(doc.numPages);
          setLoading(false);
        })
        .catch(() => {
          if (!active) return;
          setError('PDF paper खुल नहीं पाया। दोबारा कोशिश करें।');
          setLoading(false);
        });
    } else if (isImage) {
      setLoading(false);
    } else {
      fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error('fail');
          return r.text();
        })
        .then((txt) => {
          if (!active) return;
          setTextContent(txt);
          setLoading(false);
        })
        .catch(() => {
          if (!active) return;
          setError('Paper file खुल नहीं पाई। दोबारा कोशिश करें।');
          setLoading(false);
        });
    }

    return () => {
      active = false;
    };
  }, [url, isPdf, isImage, retryKey]);

  useEffect(() => {
    return () => {
      destroyPdfDoc(pdfDoc);
    };
  }, [pdfDoc]);

  return (
    <div className="rounded-xl border border-[#e5d5c8] bg-[#faf7f4] overflow-hidden mb-5">
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#f3ebe4] border-b border-[#e5d5c8] text-[#2b1a12]">
        <span className="text-xs font-bold truncate">{paperFile.originalName}</span>
        <div className="flex items-center gap-1 shrink-0">
          {(isPdf || isImage) && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.2).toFixed(2)))}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/10 transition-colors"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2, +(z + 0.2).toFixed(2)))}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/10 transition-colors"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/10 transition-colors"
              aria-label="Paper बंद करो"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="max-h-[70vh] overflow-auto p-3">
        {loading && (
          <div className="py-10 flex flex-col items-center justify-center gap-2 text-[#5a3620] text-sm">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Paper खुल रहा है…</span>
          </div>
        )}

        {error && (
          <div className="py-8 text-center text-sm text-[#dc2626] space-y-3">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => setRetryKey((k) => k + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2b1a12] text-white text-xs font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              दोबारा कोशिश करो
            </button>
          </div>
        )}

        {!loading && !error && isPdf && pdfDoc && (
          <div className="flex flex-col items-center gap-3">
            {Array.from({ length: numPages }, (_, i) => (
              <PdfCanvasPage key={`${retryKey}-${i + 1}`} pdf={pdfDoc} pageNumber={i + 1} zoom={zoom} />
            ))}
          </div>
        )}

        {!loading && !error && isImage && (
          <div className="flex justify-center">
            <img
              src={url}
              alt={paperFile.originalName}
              style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom > 1 ? 'none' : '100%' }}
              className="rounded-lg border border-[#e5d5c8] bg-white"
              onError={() => setError('Paper photo खुल नहीं पाई। दोबारा कोशिश करें।')}
            />
          </div>
        )}

        {!loading && !error && !isPdf && !isImage && textContent !== null && (
          <pre className="whitespace-pre-wrap text-sm leading-relaxed text-[#2b1a12] font-exam-serif bg-white p-4 rounded-lg border border-[#e5d5c8]">
            {textContent}
          </pre>
        )}
      </div>
    </div>
  );
}

function PdfCanvasPage({
  pdf,
  pageNumber,
  zoom,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  zoom: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    pdf.getPage(pageNumber).then((page) => {
      if (cancelled || !canvasRef.current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetWidth = Math.min(760, window.innerWidth - 52) * zoom;
      const scale = (targetWidth / baseViewport.width) * dpr;
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
      canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      page.render({ canvasContext: ctx, viewport, canvas }).promise.catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [pdf, pageNumber, zoom]);

  return (
    <div className="bg-white rounded-lg shadow-sm border border-[#e5d5c8] overflow-hidden">
      <div className="text-[11px] font-semibold text-[#5a3620] px-2.5 py-1 bg-[#f8f3ef] border-b border-[#e5d5c8]">
        Page {pageNumber}
      </div>
      <canvas ref={canvasRef} className="block max-w-full" />
    </div>
  );
}
