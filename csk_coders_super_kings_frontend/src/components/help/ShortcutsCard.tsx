import { Card } from '@/components/ui/card';
import type { HelpShortcut } from '@/lib/helpStatic';

interface ShortcutsCardProps {
  shortcuts: HelpShortcut[];
}

export function ShortcutsCard({ shortcuts }: ShortcutsCardProps) {
  if (shortcuts.length === 0) return null;

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-base font-semibold text-foreground">Keyboard shortcuts</h2>

      {/* Table on >= 768px */}
      <table className="mt-3 hidden w-full text-sm md:table">
        <thead className="sr-only">
          <tr>
            <th>Action</th>
            <th>Shortcut</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {shortcuts.map((shortcut) => (
            <tr key={shortcut.id}>
              <td className="py-2 text-muted-foreground">{shortcut.action}</td>
              <td className="py-2 text-right">
                <span className="inline-flex items-center gap-1">
                  {shortcut.keys.map((key) => (
                    <kbd
                      key={key}
                      className="inline-flex min-w-[24px] items-center justify-center rounded border border-border bg-background px-1.5 py-0.5 font-sans text-xs font-medium text-foreground"
                    >
                      {key}
                    </kbd>
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Card rows under 768px */}
      <ul className="mt-3 grid gap-2 md:hidden">
        {shortcuts.map((shortcut) => (
          <li
            key={shortcut.id}
            className="flex items-center justify-between gap-3 rounded-control border border-border bg-background/60 px-3 py-2 text-sm"
          >
            <span className="text-muted-foreground">{shortcut.action}</span>
            <span className="inline-flex shrink-0 items-center gap-1">
              {shortcut.keys.map((key) => (
                <kbd
                  key={key}
                  className="inline-flex min-w-[24px] items-center justify-center rounded border border-border bg-card px-1.5 py-0.5 font-sans text-xs font-medium text-foreground"
                >
                  {key}
                </kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
