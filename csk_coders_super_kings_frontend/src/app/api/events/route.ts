import { joinPresence, onlineUsers, subscribe } from "@/server/events";
import { getSession } from "@/server/session";
import type { LiveEvent } from "@/types/workspace";

/**
 * Server-Sent Events stream: one long-lived connection per browser tab.
 * Pushes workspace changes and who's online for the signed-in tenant.
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });

  const tenantId = session.tenant.id;
  const encoder = new TextEncoder();
  let stop: () => void = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          stop();
        }
      };
      const send = (event: LiveEvent) => write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);

      const unsubscribe = subscribe(tenantId, send);
      const leave = joinPresence(tenantId, session.user.id, session.user.name);
      const heartbeat = setInterval(() => write(`: keep-alive\n\n`), 20_000);

      stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        leave();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      write(`retry: 3000\n\n`);
      write(`event: ready\ndata: ${JSON.stringify({ online: onlineUsers(tenantId) })}\n\n`);
      request.signal.addEventListener("abort", () => stop());
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
