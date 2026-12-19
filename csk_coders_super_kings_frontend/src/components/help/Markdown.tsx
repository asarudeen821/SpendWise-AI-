import { Fragment, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/*
 * A small renderer for the help articles' markdown: paragraphs, "-" / "*" lists, "1." lists,
 * headings, **bold**, *italic* and `code`. It builds React elements only (never innerHTML),
 * so article text can't inject markup.
 */

type Block =
  | { kind: 'p'; text: string }
  | { kind: 'h'; level: number; text: string }
  | { kind: 'ul' | 'ol'; items: string[] };

const UL = /^\s{0,3}[-*+]\s+(.*)$/;
const OL = /^\s{0,3}\d+[.)]\s+(.*)$/;
const H = /^\s{0,3}(#{1,6})\s+(.*)$/;

function toBlocks(md: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { kind: 'ul' | 'ol'; items: string[] } | null = null;

  const flushPara = () => {
    if (para.length) blocks.push({ kind: 'p', text: para.join(' ') });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };

  for (const raw of md.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    const h = H.exec(line);
    const ul = UL.exec(line);
    const ol = OL.exec(line);
    if (h) {
      flushPara();
      flushList();
      blocks.push({ kind: 'h', level: h[1]!.length, text: h[2]! });
    } else if (ul || ol) {
      flushPara();
      const kind = ul ? 'ul' : 'ol';
      if (!list || list.kind !== kind) {
        flushList();
        list = { kind, items: [] };
      }
      list.items.push((ul ?? ol)![1]!);
    } else if (list && /^\s+\S/.test(raw)) {
      // An indented line continues the last list item
      list.items[list.items.length - 1] += ` ${line.trim()}`;
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return blocks;
}

const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`)/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (!part) return null;
    if (/^(\*\*|__).+\1$/.test(part)) {
      return (
        <strong key={i} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (/^`.+`$/.test(part)) {
      return (
        <code key={i} className="rounded bg-background px-1 py-0.5 text-[0.9em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^([*_]).+\1$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function Markdown({ source, className }: { source: string; className?: string }) {
  return (
    <div className={cn('grid gap-3 text-sm leading-relaxed text-muted-foreground', className)}>
      {toBlocks(source).map((b, i) => {
        if (b.kind === 'h') {
          return (
            <p key={i} className="font-semibold text-foreground">
              {inline(b.text)}
            </p>
          );
        }
        if (b.kind === 'p') return <p key={i}>{inline(b.text)}</p>;
        const List = b.kind;
        return (
          <List
            key={i}
            className={cn('grid gap-1.5 pl-5', b.kind === 'ol' ? 'list-decimal' : 'list-disc')}
          >
            {b.items.map((item, j) => (
              <li key={j}>{inline(item)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
