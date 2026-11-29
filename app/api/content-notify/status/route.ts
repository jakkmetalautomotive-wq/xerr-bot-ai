// แจ้งเตือน Content System → สถานะ (อ่านอย่างเดียว ไม่มี token / LINE user ID) · สัญญา: docs/CONTENT-NOTIFY.md
import { configFromEnv, notifyStatus } from "@/lib/content-notify.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

export async function GET(req: Request) {
  const r = await notifyStatus(configFromEnv(), req.headers.get("x-xerr-timestamp") ?? "", req.headers.get("x-xerr-signature") ?? "");
  return Response.json(r.body, { status: r.status, headers });
}
