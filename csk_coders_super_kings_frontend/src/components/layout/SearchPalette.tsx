import {
  AppWindow,
  ArrowRight,
  Building2,
  FileText,
  Loader2,
  Search,
  Settings,
  User,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { SEARCH_MIN, type SearchResults } from '@/api/search';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useCompanySearch } from '@/hooks/useSearch';
import { NAV_ITEMS, PAGE_TITLES } from '@/lib/navItems';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';

/** One row in the palette: where Enter or a click goes. */
interface Option {
  key: string;
  icon: LucideIcon;
  name: string;
  detail: string | null;
  /** The page under /m/:slug, e.g. "vendors?vendor=v_1". */
  to: string;
}

interface Group {
  id: 'pages' | 'apps' | 'vendors' | 'people' | 'contracts';
  title: string;
  options: Option[];
}

const PAGE_ICON: Record<string, LucideIcon> = Object.fromEntries(
  NAV_ITEMS.map((n) => [n.page, n.icon]),
);

const enc = encodeURIComponent;

/** Colour of each group's icon tile in the live results. */
const GROUP_TINT: Record<Group['id'], string> = {
  pages: 'bg-indigo-50 text-indigo-600',
  apps: 'bg-violet-50 text-violet-600',
  vendors: 'bg-amber-50 text-amber-600',
  people: 'bg-emerald-50 text-emerald-600',
  contracts: 'bg-sky-50 text-sky-600',
};

/** Words that roll through the search pill's hint. */
const HINTS = ['apps', 'vendors', 'people', 'contracts', 'pages'];

/** The name with the typed text marked (looks only: the text itself is unchanged). */
function Highlight({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

/** Up to 8 of each kind (the server sends no more; this keeps the list short whatever it sends). */
const GROUP_LIMIT = 8;

/** The server's groups, in the order shown, with an icon and one detail each. */
function resultGroups(data: SearchResults): Group[] {
  const groups: Group[] = [
    {
      id: 'apps',
      title: 'Apps',
      options: data.apps.map((a) => ({
        key: `app-${a.id}`,
        icon: AppWindow,
        name: a.name,
        detail: `${a.yearlyCostFormatted} a year`,
        // subscriptions/:id forwards to the app page, which takes the subscription id
        to: `subscriptions/${enc(a.id)}`,
      })),
    },
    {
      id: 'vendors',
      title: 'Vendors',
      options: data.vendors.map((v) => ({
        key: `vendor-${v.id}`,
        icon: Building2,
        name: v.name,
        detail: 'Vendor',
        to: `vendors?vendor=${enc(v.id)}`,
      })),
    },
    {
      id: 'people',
      title: 'People',
      options: data.people.map((p) => ({
        key: `person-${p.id}`,
        icon: User,
        name: p.name,
        detail: p.team ?? 'No team',
        to: `people?person=${enc(p.id)}`,
      })),
    },
    {
      id: 'contracts',
      title: 'Contracts',
      options: data.contracts.map((c) => ({
        key: `contract-${c.id}`,
        icon: FileText,
        name: c.title,
        detail: c.vendor,
        to: `contracts?contract=${enc(c.id)}`,
      })),
    },
  ];
  return groups
    .map((g) => ({ ...g, options: g.options.slice(0, GROUP_LIMIT) }))
    .filter((g) => g.options.length > 0);
}

/**
 * Search button in the top bar. Ctrl K (or ⌘ K) opens it from anywhere, unless `shortcut`
 * is false (a page with its own search on Ctrl K, like Help & support).
 * It finds pages straight away; from 2 characters it also asks the server for apps, vendors,
 * people and contracts. Arrow keys move through every group, Enter opens, Esc closes.
 */
export function SearchPalette({ slug, shortcut = true }: { slug: string; shortcut?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const listId = useId();
  const optionId = (i: number) => `${listId}-option-${i}`;
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!shortcut) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcut]);

  const trimmed = query.trim();
  const wantsServer = trimmed.length >= SEARCH_MIN;
  const search = useCompanySearch(open && wantsServer ? trimmed : '');

  const pages: Group = useMemo(() => {
    const q = trimmed.toLowerCase();
    return {
      id: 'pages',
      title: 'Pages',
      options: Object.entries(PAGE_TITLES)
        .filter(([, title]) => title.toLowerCase().includes(q))
        .map(([page, title]) => ({
          key: `page-${page}`,
          icon: PAGE_ICON[page] ?? Settings,
          name: title,
          detail: null,
          to: page,
        })),
    };
  }, [trimmed]);

  // Server results only once they belong to what is typed now (or the last answer, while the next one comes)
  const serverGroups = useMemo(
    () => (wantsServer && search.data ? resultGroups(search.data) : []),
    [wantsServer, search.data],
  );
  const groups = useMemo(
    () => [pages, ...serverGroups].filter((g) => g.options.length > 0),
    [pages, serverGroups],
  );
  const flat = useMemo(() => groups.flatMap((g) => g.options), [groups]);

  // A new search starts at the top; fewer results never leave the highlight past the end
  useEffect(() => setActive(0), [trimmed]);
  useEffect(() => {
    if (active > 0 && active >= flat.length) setActive(Math.max(0, flat.length - 1));
  }, [active, flat.length]);

  // Keep the highlighted row in view
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  // The soft highlight slides to the active row (decoration only: moved straight in the page)
  const cursorRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const cursor = cursorRef.current;
    if (!cursor) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    cursor.style.opacity = el ? '1' : '0';
    if (el) {
      cursor.style.top = `${el.offsetTop}px`;
      cursor.style.height = `${el.offsetHeight}px`;
    }
  }, [open, active, flat]);

  const close = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery('');
      setActive(0);
    }
  };

  const openOption = (option: Option | undefined) => {
    if (!option) return;
    navigate(paths.companyPage(slug, option.to));
    close(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + flat.length) % flat.length);
    } else if (event.key === 'Home' && flat.length > 0) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End' && flat.length > 0) {
      event.preventDefault();
      setActive(flat.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openOption(flat[active]);
    }
    // Esc: the dialog closes itself
  };

  const searching = wantsServer && search.isFetching;
  const failed = wantsServer && search.isError && !search.data;
  const settled = !wantsServer || (!search.isFetching && search.q === trimmed.slice(0, 80));

  let index = -1;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={shortcut ? 'Search (Ctrl K)' : 'Search pages'}
        className="sw-live-trigger flex h-10 items-center gap-2 rounded-full border border-border px-3.5 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-[260px]"
      >
        <Search className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="hidden flex-1 text-left text-sm sm:block" aria-hidden="true">
          Search{' '}
          <span className="sw-live-words font-medium text-foreground/70">
            {/* Drawn by CSS from data-word, so it is decoration, not page text */}
            {HINTS.map((w) => (
              <span key={w} data-word={w} />
            ))}
          </span>
        </span>
        {shortcut && (
          <kbd className="sw-kbd hidden sm:inline-grid" aria-hidden="true">
            Ctrl K
          </kbd>
        )}
      </button>

      <Dialog open={open} onOpenChange={close}>
        <DialogContent placement="top" className="sw-glass sw-live-panel">
          <DialogTitle className="sr-only">Search</DialogTitle>
          <DialogDescription className="sr-only">
            Type to find a page, app, vendor, person or contract. Use the arrow keys to move, Enter
            to open and Esc to close.
          </DialogDescription>
          <div
            className="sw-live-field flex items-center gap-3 border-b border-border/70 px-4"
            data-typing={trimmed.length > 0}
          >
            <span
              className="grid size-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/30"
              aria-hidden="true"
            >
              {searching ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Search className="size-4" />
              )}
            </span>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              maxLength={80}
              placeholder="Search pages, apps, vendors, people, contracts"
              aria-label="Search pages, apps, vendors, people and contracts"
              role="combobox"
              aria-expanded={flat.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={flat.length > 0 ? optionId(active) : undefined}
              className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/70"
            />
            <span
              className="hidden shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground sm:flex"
              aria-hidden="true"
            >
              {wantsServer && (
                <>
                  <span className="sw-live-dot" />
                  Live
                </>
              )}
              <kbd className="sw-kbd ml-1">Esc</kbd>
            </span>
          </div>

          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="Results"
            className="relative max-h-[60vh] overflow-y-auto p-2"
          >
            <div
              aria-hidden="true"
              ref={cursorRef}
              className="sw-live-cursor"
              style={{ opacity: 0 }}
            />
            {groups.map((group) => (
              <div
                key={group.id}
                role="group"
                aria-labelledby={`${listId}-${group.id}`}
                className="pb-1"
              >
                <p
                  id={`${listId}-${group.id}`}
                  role="presentation"
                  className="flex items-center gap-2 px-3 pb-1.5 pt-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                >
                  {group.title}
                  <span className="h-px flex-1 bg-gradient-to-r from-border to-transparent" />
                </p>
                {group.options.map((option) => {
                  index += 1;
                  const i = index;
                  const selected = i === active;
                  const Icon = option.icon;
                  return (
                    <div
                      key={option.key}
                      id={optionId(i)}
                      data-index={i}
                      role="option"
                      aria-selected={selected}
                      onMouseMove={() => !selected && setActive(i)}
                      onMouseDown={(e) => e.preventDefault()} // keep focus in the box
                      onClick={() => openOption(option)}
                      className={cn(
                        'sw-live-row flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2',
                        selected && 'text-foreground',
                      )}
                    >
                      <span className={cn('sw-live-icon', GROUP_TINT[group.id])} aria-hidden="true">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        <Highlight text={option.name} query={trimmed} />
                      </span>
                      {option.detail ? (
                        <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">
                          {option.detail}
                        </span>
                      ) : null}
                      <ArrowRight
                        className="sw-live-go size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    </div>
                  );
                })}
              </div>
            ))}

            {failed ? (
              <p role="alert" className="px-3 py-3 text-sm text-danger">
                We couldn&apos;t search your company right now.{' '}
                <button
                  type="button"
                  onClick={() => void search.refetch()}
                  className="rounded font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Try again
                </button>
              </p>
            ) : null}

            {flat.length === 0 && !failed && settled ? (
              <p className="px-3 py-6 text-center text-muted-foreground">
                Nothing matches &quot;{trimmed}&quot;.
              </p>
            ) : null}

            {flat.length === 0 && !failed && !settled ? (
              <p className="px-3 py-6 text-center text-muted-foreground" aria-live="polite">
                Searching…
              </p>
            ) : null}
          </div>

          <div
            className="hidden items-center gap-4 border-t border-border/70 bg-white/40 px-4 py-2.5 text-[11px] text-muted-foreground sm:flex"
            aria-hidden="true"
          >
            <span className="flex items-center gap-1.5">
              <kbd className="sw-kbd">↑</kbd>
              <kbd className="sw-kbd">↓</kbd>
              to move
            </span>
            <span className="flex items-center gap-1.5">
              <kbd className="sw-kbd">↵</kbd>
              to open
            </span>
            <span className="ml-auto">
              {flat.length} {flat.length === 1 ? 'result' : 'results'}
            </span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
