import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';

interface SavingsCategoryCardProps {
  icon: LucideIcon;
  title: string;
  /** e.g. "412 seats · ₹14.2 L" */
  value: string;
}

export function SavingsCategoryCard({ icon: Icon, title, value }: SavingsCategoryCardProps) {
  return (
    <Card className="grid gap-3 p-4">
      <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4.5" aria-hidden="true" />
      </span>
      <div className="grid gap-1">
        <h3 className="text-sm text-muted-foreground">{title}</h3>
        <p className="font-heading text-lg font-semibold">{value}</p>
      </div>
    </Card>
  );
}
