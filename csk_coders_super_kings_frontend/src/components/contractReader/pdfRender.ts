import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Loaded only when a PDF is previewed (DocumentPreview imports this file lazily), so pdf.js stays out of the main bundle.
GlobalWorkerOptions.workerSrc = workerUrl;

export interface PdfHandle {
  pages: number;
  /** Draws one page (1-based) to fit `width` CSS pixels, sharp on high-density screens. */
  draw: (page: number, canvas: HTMLCanvasElement, width: number) => Promise<void>;
  close: () => Promise<void>;
}

export async function openPdf(data: ArrayBuffer): Promise<PdfHandle> {
  const task = getDocument({ data: new Uint8Array(data) });
  const doc = await task.promise;
  return {
    pages: doc.numPages,
    draw: async (n, canvas, width) => {
      const page = await doc.getPage(Math.min(Math.max(n, 1), doc.numPages));
      const base = page.getViewport({ scale: 1 });
      const ratio = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: (width / base.width) * ratio });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
      canvas.style.height = `${Math.floor(viewport.height / ratio)}px`;
      await page.render({ canvas, viewport }).promise;
    },
    close: () => task.destroy(),
  };
}
