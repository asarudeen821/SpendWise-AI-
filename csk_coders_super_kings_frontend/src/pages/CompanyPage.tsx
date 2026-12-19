import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { PAGE_TITLES } from '@/lib/navItems';
import { paths } from '@/lib/paths';
import NotFound from './NotFound';

/** Every /m/:slug/<page> that is linked from the overview but built as its own screen later. */
export default function CompanyPage({ title: fixedTitle }: { title?: string }) {
  const { page = '' } = useParams();
  const company = useOutletContext<Membership>();
  const title = fixedTitle ?? PAGE_TITLES[page];
  useDocumentTitle(title ? `${title} · ${company.name}` : 'Page not found');

  if (!title) return <NotFound />;

  return (
    <div className="grid gap-4">
      <header className="sw-head">
        <h1>{title}</h1>
      </header>
      <Card className="sw-fade grid gap-3 p-6">
        <p className="sw-note indigo font-semibold">This page is built next.</p>
        <p className="text-muted-foreground">The link from your overview already lands here.</p>
        <Button asChild variant="outline" className="justify-self-start">
          <Link to={paths.overview(company.slug)}>Back to overview</Link>
        </Button>
      </Card>
    </div>
  );
}
