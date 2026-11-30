import { getDb } from "./db/client";
import { systemEvents } from "./db/schema";
import { newId } from "./ids";

/** Wrap a route handler: unexpected errors become 500 JSON with an error id, logged to system_events. */
export function guarded<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      const errorId = newId().slice(0, 8);
      const message = e instanceof Error ? e.message : String(e);
      console.error(`[error ${errorId}]`, e);
      try {
        const db = await getDb();
        await db.insert(systemEvents).values({ id: newId(), kind: "server_error", ok: false, detail: { errorId, message: message.slice(0, 500) }, createdAt: new Date() });
      } catch {
        // DB itself may be the problem; the console log above still records it.
      }
      return Response.json({ error: "Unexpected server error. Nothing was sent to creators by this request.", errorId, detail: message.slice(0, 300) }, { status: 500 });
    }
  };
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** V4 §1: automated suites mark their traffic with `X-Creator-Desk-Source: test`; everything else is a person. */
export const SOURCE_HEADER = "x-creator-desk-source";
export function requestSource(req: Request): "user" | "test" {
  return (req.headers.get(SOURCE_HEADER) ?? "").trim().toLowerCase() === "test" ? "test" : "user";
}
