'use client';

import React, { useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useSpendWise } from '@/context/SpendWiseContext';
import { addDaysIso, todayIso } from '@/lib/insights';
import { SubscriptionCategory } from '@/types/spendwise';

interface AddSubscriptionModalProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORIES: SubscriptionCategory[] = [
  'CRM',
  'Design',
  'Collaboration',
  'Engineering',
  'Productivity',
  'Marketing',
];

const DEPARTMENTS = ['Sales', 'Design', 'Operations', 'Engineering', 'Product', 'Marketing'];

export function AddSubscriptionModal({ open, onClose }: AddSubscriptionModalProps) {
  const { addSubscription } = useSpendWise();
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [vendor, setVendor] = useState('');
  const [category, setCategory] = useState<SubscriptionCategory>('Productivity');
  const [department, setDepartment] = useState('Operations');
  const [owner, setOwner] = useState(() => user?.name ?? '');
  const [planTier] = useState('Enterprise');
  const [purchasedSeats, setPurchasedSeats] = useState(50);
  const [activeSeats, setActiveSeats] = useState(32);
  const [costPerSeatMonthly, setCostPerSeatMonthly] = useState(25);
  const [renewalDate, setRenewalDate] = useState(() => addDaysIso(todayIso(), 90));
  const [autoRenew, setAutoRenew] = useState(true);
  const [isShadowIt, setIsShadowIt] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !vendor.trim() || saving) return;

    setSaving(true);
    const ok = await addSubscription({
      name: name.trim(),
      vendor: vendor.trim(),
      category,
      department,
      owner: owner.trim() || 'IT Admin',
      planTier: planTier.trim() || 'Standard',
      purchasedSeats: Math.max(1, purchasedSeats),
      activeSeats: Math.min(Math.max(0, activeSeats), Math.max(1, purchasedSeats)),
      costPerSeatMonthly: Math.max(0, costPerSeatMonthly),
      renewalDate,
      autoRenew,
      isShadowIt,
    });
    setSaving(false);
    if (!ok) return; // the error is shown as a toast; keep the form filled in

    setName('');
    setVendor('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-[#20212B]">Onboard SaaS Subscription</h2>
            <p className="text-xs text-slate-500">
              Add a contract or Shadow IT tool to track utilization &amp; renewals.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Application Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Asana Business"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#8C5F4F] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Vendor *</label>
              <input
                type="text"
                required
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="e.g. Asana Inc."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#8C5F4F] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SubscriptionCategory)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#8C5F4F] focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Department</label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#8C5F4F] focus:outline-none"
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">App Owner</label>
              <input
                type="text"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#8C5F4F] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Purchased Seats
              </label>
              <input
                type="number"
                min={1}
                value={purchasedSeats}
                onChange={(e) => setPurchasedSeats(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-[#8C5F4F] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Active Seats
              </label>
              <input
                type="number"
                min={0}
                value={activeSeats}
                onChange={(e) => setActiveSeats(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-[#8C5F4F] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">$/Seat/Mo</label>
              <input
                type="number"
                min={1}
                value={costPerSeatMonthly}
                onChange={(e) => setCostPerSeatMonthly(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-[#8C5F4F] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Renewal Date
              </label>
              <input
                type="date"
                value={renewalDate}
                onChange={(e) => setRenewalDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs focus:border-[#8C5F4F] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-700">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={autoRenew}
                onChange={(e) => setAutoRenew(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#8C5F4F]"
              />
              Auto-Renew Enabled
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={isShadowIt}
                onChange={(e) => setIsShadowIt(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-rose-600"
              />
              Flag as Shadow IT (Corp Card / Unmanaged)
            </label>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#8C5F4F] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#6E4848] disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {saving ? 'Saving…' : 'Add Subscription'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
