// แจ้งเตือน Content System → preview · สัญญา: docs/CONTENT-NOTIFY.md
import { configFromEnv, notifyPreview, readLimitedBody } from "@/lib/content-notify.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

export async function POST(req: Request) {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return Response.json({ error: "json_required", sent: false }, { status: 415, headers });
  try {
    const raw = await readLimitedBody(req);
    if (raw === null) return Response.json({ error: "too_large", sent: false }, { status: 413, headers });
    const r = await notifyPreview(configFromEnv(), raw, req.headers.get("x-xerr-timestamp") ?? "", req.headers.get("x-xerr-signature") ?? "");
    return Response.json(r.body, { status: r.status, headers });
  } catch {
    return Response.json({ error: "invalid_request", sent: false }, { status: 400, headers });
  }
}
