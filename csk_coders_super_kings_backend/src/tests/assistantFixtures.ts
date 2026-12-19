import { withTenant } from '../lib/tenant';
import { App, AppSeat, AssistantConversation, AssistantMessage, Department, Employee } from '../models';

const DAY = 24 * 3600 * 1000;

/** Parse an SSE body into [{event, data}] (comments such as ": ping" are skipped). */
export function parseSse(text: string): { event: string; data: Record<string, unknown> }[] {
  return text
    .split(/\n\n/)
    .map((block) => {
      const lines = block.split('\n');
      const event = lines.find((l) => l.startsWith('event:'))?.slice(6).trim();
      const data = lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      return event ? { event, data: data ? JSON.parse(data) : {} } : null;
    })
    .filter((e): e is { event: string; data: Record<string, unknown> } => e !== null);
}

export const textOf = (events: ReturnType<typeof parseSse>) =>
  events.filter((e) => e.event === 'text').map((e) => e.data.delta as string).join('');

/**
 * Acme-like data: "Zoom Business" with 3 seats idle for 90+ days and 1 active, and one person who
 * left but still holds a Zoom seat (their e-mail must never reach a model).
 */
export async function seedAssistantCompany(merchantId: string, opts: { appName?: string; cost?: number } = {}) {
  return withTenant(merchantId, async (db) => {
    const dept = await db.create(Department, { name: 'Engineering' });
    const app = await db.create(App, {
      name: opts.appName ?? 'Zoom Business', category: 'Collaboration', annualCost: opts.cost ?? 100_000,
      seatsPurchased: 10, seatsUsed: 5, renewalDate: new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10),
    });
    const people = await Promise.all(
      [0, 1, 2, 3].map((i) => db.create(Employee, { name: `Staff ${i}`, email: `staff${i}-${merchantId.slice(0, 6)}@corp.example`, departmentId: dept.id })),
    );
    const leaver = await db.create(Employee, {
      name: 'Rohan Leaver', email: `rohan.leaver-${merchantId.slice(0, 6)}@corp.example`, departmentId: dept.id,
      status: 'INACTIVE', leftOn: new Date(Date.now() - 20 * DAY).toISOString().slice(0, 10),
    });
    const seat = (employeeId: string, lastActiveAt: Date | null) => db.create(AppSeat, { appId: app.id, employeeId, lastActiveAt });
    await seat(people[0].id, null);
    await seat(people[1].id, new Date(Date.now() - 120 * DAY));
    await seat(people[2].id, new Date(Date.now() - 100 * DAY));
    await seat(people[3].id, new Date(Date.now() - 2 * DAY));
    await seat(leaver.id, new Date(Date.now() - 20 * DAY));
    return { app, leaver };
  });
}

/** A saved conversation with one question and one answer, owned by userId. */
export async function makeConversation(merchantId: string, userId: string, title = 'Earlier question') {
  return withTenant(merchantId, async (db) => {
    const conversation = await db.create(AssistantConversation, { userId, title });
    const question = await db.create(AssistantMessage, { conversationId: conversation.id, userId, role: 'user', content: title });
    const answer = await db.create(AssistantMessage, {
      conversationId: conversation.id, userId, role: 'assistant', content: 'An earlier answer.', provider: 'fallback',
      payload: { table: null, sources: [{ label: 'See overview', href: '/m/x/overview' }], basis: null, suggestions: [] },
    });
    return { conversation: conversation as AssistantConversation, question: question as AssistantMessage, answer: answer as AssistantMessage };
  });
}
