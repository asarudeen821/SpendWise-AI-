import type { TenantDb } from '../../lib/tenant';
import { App, Application } from '../../models';
import { appKey } from './dictionary';

export async function linkSubscriptions(db: TenantDb, now = new Date()) {
  const loose = await db.find(App, { applicationId: null, status: { $ne: 'RETIRED' } });
  if (loose.length === 0) return 0;
  const known = new Map((await db.find(Application)).map((a) => [a.normalisedName, a]));

  for (const sub of loose) {
    const key = appKey(sub.name);
    if (!key) continue;
    let app = known.get(key);
    if (!app) {
      app = await db.create(Application, {
        name: sub.name.slice(0, 120),
        normalisedName: key,
        category: sub.category?.slice(0, 60) ?? null,
        foundBy: ['PROCUREMENT'],
        firstSeenAt: now,
        users30d: sub.seatsUsed,
        status: 'APPROVED',
      });
      known.set(key, app);
    } else if (app.status !== 'APPROVED' || !app.foundBy.includes('PROCUREMENT')) {
      app.status = 'APPROVED';
      app.foundBy = app.foundBy.includes('PROCUREMENT') ? app.foundBy : [...app.foundBy, 'PROCUREMENT'];
      app.flagAction = null;
      app.replacedByApplicationId = null;
      app.lastDecision = null;
      await app.save();
    }
    sub.applicationId = app.id;
    await sub.save();
  }
  return loose.length;
}
