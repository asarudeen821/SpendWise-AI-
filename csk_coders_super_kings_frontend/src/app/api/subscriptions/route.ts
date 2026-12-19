import { handle, json, readBody } from "@/server/http";
import { addSubscriptionSchema } from "@/server/schemas";
import { requireSession } from "@/server/session";
import { addSubscription } from "@/server/workspace";

export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request, addSubscriptionSchema);
    const session = await requireSession();
    return json(await addSubscription(session, body), { status: 201 });
  });
}
