import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ExtractJob } from '@/api/contractReader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useExtractFileUrl } from '@/hooks/useContractReader';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import type { PdfHandle } from './pdfRender';

interface Props {
  job: Pick<ExtractJob, 'id' | 'fileName' | 'fileMime' | 'preview'>;
  /** The page to show (a "Found on page N" link sets it). */
  page: number;
  onPage: (page: number) => void;
}

/** A PDF page drawn with pdf.js (loaded only now), with page buttons. */
function PdfPages({
  url,
  fileName,
  page,
  onPage,
}: {
  url: string;
  fileName: string;
  page: number;
  onPage: (n: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PdfHandle | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let opened: PdfHandle | null = null;
    (async () => {
      try {
        const { openPdf } = await import('./pdfRender');
        const data = await (await fetch(url)).arrayBuffer();
        opened = await openPdf(data);
        if (alive) setPdf(opened);
        else void opened.close();
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
      if (opened) void opened.close();
    };
  }, [url]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    const width = Math.max(box.current?.clientWidth ?? 480, 240);
    pdf.draw(page, canvas.current, width).catch(() => setFailed(true));
  }, [pdf, page]);

  if (failed)
    return (
      <p className="text-muted-foreground">
        We can't show a preview of this PDF here. Open it to read it.
      </p>
    );
  if (!pdf) return <Skeleton className="aspect-[3/4] w-full" />;
  const shown = Math.min(Math.max(page, 1), pdf.pages);
  return (
    <div ref={box} className="grid gap-2">
      <canvas
        ref={canvas}
        className="w-full rounded-control border border-border bg-white"
        aria-label={`Page ${shown} of ${fileName}`}
        role="img"
      />
      {pdf.pages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="size-10 px-0"
            aria-label="Previous page"
            disabled={shown <= 1}
            onClick={() => onPage(shown - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {shown} of {pdf.pages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="size-10 px-0"
            aria-label="Next page"
            disabled={shown >= pdf.pages}
            onClick={() => onPage(shown + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * The document beside the fields: a PDF page on a canvas, the image itself, or a Word file's text.
 * Under 768px it folds away behind "Show the document".
 */
export function DocumentPreview({ job, page, onPage }: Props) {
  const desktop = useIsDesktop();
  const isText = job.preview?.kind === 'text';
  const file = useExtractFileUrl(isText ? null : job.id);

  let content: ReactNode;
  if (job.preview?.kind === 'text') {
    content = (
      <div className="grid max-h-[32rem] gap-4 overflow-y-auto rounded-control border border-border bg-background/60 p-4 text-sm">
        {job.preview.pages.map((text, i) => (
          <section key={i} aria-label={`Part ${i + 1}`}>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Part {i + 1}
            </p>
            <p className="whitespace-pre-wrap">{text}</p>
          </section>
        ))}
      </div>
    );
  } else if (file.error) {
    content = <p className="text-muted-foreground">We couldn't load the file for a preview.</p>;
  } else if (!file.url) {
    content = <Skeleton className="aspect-[3/4] w-full" />;
  } else if (job.fileMime.startsWith('image/')) {
    content = (
      <img
        src={file.url}
        alt={`Page 1 of ${job.fileName}`}
        className="w-full rounded-control border border-border"
      />
    );
  } else {
    content = <PdfPages url={file.url} fileName={job.fileName} page={page} onPage={onPage} />;
  }

  const body = (
    <div className="grid gap-3">
      {content}
      {file.url && (
        <a
          href={file.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ExternalLink className="size-4" aria-hidden="true" /> Open {job.fileName}
        </a>
      )}
    </div>
  );

  return (
    <Card className="grid content-start gap-3 p-5">
      {desktop ? (
        <>
          <h2 className="truncate font-heading text-lg font-semibold">{job.fileName}</h2>
          {body}
        </>
      ) : (
        <details>
          <summary className="cursor-pointer font-semibold">Show the document</summary>
          <div className="mt-3">{body}</div>
        </details>
      )}
    </Card>
  );
}
