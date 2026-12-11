// แจ้งเตือน Content System → LINE จักร · ทุกเทสต์ใช้ fetch ปลอม ไม่ยิง LINE จริง
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PATHS, sign, memoryNotifyStore, notifyStatus, notifyPreview, notifySend, retryKey, buildText, parsePayload,
  type NotifyConfig, type NotifyStore,
} from "../lib/content-notify.ts";

const SECRET = "c".repeat(40);
const ADMIN = "U" + "a".repeat(32);
const ORIGIN = "https://content.example.test";
const NOW = Date.UTC(2026, 10, 29, 3, 0, 0);
const TS = String(Math.floor(NOW / 1000));

const cfg = (over: Partial<NotifyConfig> = {}): NotifyConfig => ({
  secret: SECRET, otherSecrets: ["w".repeat(40)], recipient: ADMIN, token: "test-token", allowedOrigin: ORIGIN,
  sendMode: "on", dailyLimit: "", store: memoryNotifyStore(() => NOW), ...over,
});
const payload = (over: Record<string, unknown> = {}) => ({
  eventId: "report-2026-11-w4", type: "report_ready", source: "content-system",
  period: { start: "2026-11-22", end: "2026-11-28" }, message: "สรุปยอด Ads และคอนเทนต์สัปดาห์นี้", url: `${ORIGIN}/reports/w4`, ...over,
});
const signed = (path: string, body: unknown, ts = TS, secret = SECRET) => {
  const raw = JSON.stringify(body);
  return { raw, ts, sig: sign(secret, ts, "POST", path, raw) };
};
const sendReq = (c: NotifyConfig, body: unknown, f: any, now = NOW) => {
  const ts = String(Math.floor(now / 1000));
  const s = signed(PATHS.send, body, ts);
  return notifySend(c, s.raw, s.ts, s.sig, f, now);
};
const fakeLine = (...statuses: (number | Error)[]) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const s = statuses[Math.min(calls.length - 1, statuses.length - 1)] ?? 200;
    if (s instanceof Error) throw s;
    return new Response("{}", { status: s, headers: s === 409 ? { "x-line-accepted-request-id": "abc" } : {} });
  };
  return { f, calls };
};

test("status: ต้องมีลายเซ็น และไม่คืน token / LINE user ID", async () => {
  assert.equal((await notifyStatus(cfg({ secret: "" }), TS, "0".repeat(64), NOW)).status, 503);
  assert.equal((await notifyStatus(cfg(), TS, "0".repeat(64), NOW)).status, 401);
  const r = await notifyStatus(cfg({ sendMode: "" }), TS, sign(SECRET, TS, "GET", PATHS.status, ""), NOW);
  assert.equal(r.status, 200);
  assert.equal(r.body.enabled, false);
  assert.equal((r.body.configured as any).all, true);
  const json = JSON.stringify(r.body);
  assert.ok(!json.includes(ADMIN) && !json.includes("test-token") && !json.includes(SECRET));
});

test("status: กุญแจซ้ำกับ WordPress = ยังไม่พร้อม", async () => {
  const r = await notifyStatus(cfg({ otherSecrets: [SECRET] }), TS, sign(SECRET, TS, "GET", PATHS.status, ""), NOW);
  assert.equal(r.status, 503);
});

test("preview: คืนข้อความ + ผู้รับเป็นชื่อเรียก ไม่ยิง LINE", async () => {
  const s = signed(PATHS.preview, payload());
  const r = await notifyPreview(cfg(), s.raw, s.ts, s.sig, NOW);
  assert.equal(r.status, 200);
  assert.equal(r.body.sent, false);
  assert.match(String(r.body.text), /^📊 รายงานพร้อมแล้ว\nช่วงข้อมูล: 22 พ.ย. 2026 – 28 พ.ย. 2026\n/);
  assert.ok(String(r.body.text).includes(`${ORIGIN}/reports/w4`));
  assert.equal(r.body.eventState, "new");
  assert.ok(!JSON.stringify(r.body).includes(ADMIN));
});

test("preview: review_required ใช้หัวข้อของตัวเอง", () => {
  const p = parsePayload(JSON.stringify(payload({ type: "review_required", period: { start: "2026-11-29", end: "2026-11-29" } })), ORIGIN);
  assert.ok(p.ok);
  assert.match(buildText((p as any).p), /^📝 มีงานรอจักรตรวจ\nช่วงข้อมูล: 29 พ.ย. 2026\n/);
});

test("ตรวจข้อมูล: ไม่รับผู้รับจาก browser / ลิงก์นอก origin / ลิงก์ในข้อความ / ช่วงวันที่ผิด", () => {
  const bad = (over: Record<string, unknown>) => parsePayload(JSON.stringify(payload(over)), ORIGIN);
  assert.deepEqual(bad({ recipient: "Uxxx" }), { ok: false, error: "unexpected_fields" });
  assert.deepEqual(bad({ url: "https://evil.example/r" }), { ok: false, error: "url_not_allowed" });
  assert.deepEqual(bad({ url: `http://content.example.test/r` }), { ok: false, error: "url_not_allowed" });
  assert.deepEqual(bad({ message: "ดูที่ https://evil.example" }), { ok: false, error: "invalid_message" });
  assert.deepEqual(bad({ message: "x".repeat(301) }), { ok: false, error: "invalid_message" });
  assert.deepEqual(bad({ period: { start: "2026-11-30", end: "2026-11-01" } }), { ok: false, error: "invalid_period" });
  assert.deepEqual(bad({ period: { start: "2026-02-30", end: "2026-03-01" } }), { ok: false, error: "invalid_period" });
  assert.deepEqual(bad({ type: "order_created" }), { ok: false, error: "invalid_type" });
  assert.deepEqual(bad({ source: "browser" }), { ok: false, error: "invalid_source" });
  assert.deepEqual(bad({ eventId: "x" }), { ok: false, error: "invalid_event_id" });
});

test("ลายเซ็น: preview ใช้ยิง send ไม่ได้ · เวลาเก่าเกิน 5 นาทีไม่ได้ · กุญแจผิดไม่ได้", async () => {
  const { f, calls } = fakeLine(200);
  const p = signed(PATHS.preview, payload());
  assert.equal((await notifySend(cfg(), p.raw, p.ts, p.sig, f, NOW)).status, 401);
  const old = signed(PATHS.send, payload(), String(Math.floor(NOW / 1000) - 301));
  assert.equal((await notifySend(cfg(), old.raw, old.ts, old.sig, f, NOW)).status, 401);
  const wrong = signed(PATHS.send, payload(), TS, "w".repeat(40));
  assert.equal((await notifySend(cfg(), wrong.raw, wrong.ts, wrong.sig, f, NOW)).status, 401);
  assert.equal(calls.length, 0);
});

test("send: ปิดเป็นค่าเริ่มต้น → ไม่ยิง LINE และไม่จอง eventId", async () => {
  const { f, calls } = fakeLine(200);
  const c = cfg({ sendMode: "" });
  assert.deepEqual((await sendReq(c, payload(), f)).body, { error: "sending_disabled", sent: false });
  assert.equal(calls.length, 0);
  assert.equal((c.store as any).dump().size, 0);
});

test("send: ไม่มี Redis ถาวร → ไม่ส่ง", async () => {
  const { f, calls } = fakeLine(200);
  assert.equal((await sendReq(cfg({ store: null }), payload(), f)).body.error, "not_configured");
  assert.equal(calls.length, 0);
});

test("send: ส่งถึงผู้รับฝั่ง server ครั้งเดียว · ส่งซ้ำ eventId เดิมไม่ยิงอีก", async () => {
  const { f, calls } = fakeLine(200);
  const c = cfg();
  const r = await sendReq(c, payload(), f);
  assert.equal(r.status, 200);
  assert.equal(r.body.sent, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.line.me/v2/bot/message/push");
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.notificationDisabled, true); // รายงานส่งเงียบ เสียงเก็บไว้ให้สลิปเข้า
  assert.equal(body.to, ADMIN);
  assert.equal(body.messages[0].type, "text");
  assert.equal((calls[0].init.headers as any)["X-Line-Retry-Key"], retryKey(ADMIN, "report-2026-11-w4"));
  assert.match(retryKey(ADMIN, "x"), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);

  const again = await sendReq(c, payload(), f);
  assert.deepEqual(again.body, { mode: "send", sent: true, duplicate: true, state: "sent", eventId: "report-2026-11-w4" });
  assert.equal(calls.length, 1);
});

test("send: เนื้อหาเดิมกับ eventId ใหม่ = ซ้ำ · eventId เดิมกับเนื้อหาใหม่ = ชน", async () => {
  const { f, calls } = fakeLine(200);
  const c = cfg();
  await sendReq(c, payload(), f);
  const dup = await sendReq(c, payload({ eventId: "report-2026-11-w4-again" }), f);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, "duplicate_content");
  assert.equal(dup.body.existingEventId, "report-2026-11-w4");
  const conflict = await sendReq(c, payload({ message: "ข้อความใหม่" }), f);
  assert.equal(conflict.body.error, "event_id_conflict");
  assert.equal(calls.length, 1);
});

test("send: LINE ล่ม (ผลไม่แน่ชัด) → ส่งซ้ำได้ด้วย eventId เดิม ใช้ retry key เดิม · eventId ใหม่ไม่ได้", async () => {
  const { f, calls } = fakeLine(new Error("timeout"), 200);
  const c = cfg();
  const r1 = await sendReq(c, payload(), f);
  assert.equal(r1.status, 502);
  assert.equal(r1.body.state, "unknown");
  assert.equal((await sendReq(c, payload({ eventId: "report-new-id-123" }), f)).body.error, "duplicate_content");
  const r2 = await sendReq(c, payload(), f);
  assert.equal(r2.body.sent, true);
  assert.equal(calls.length, 2);
  assert.equal((calls[0].init.headers as any)["X-Line-Retry-Key"], (calls[1].init.headers as any)["X-Line-Retry-Key"]);
});

test("send: LINE ตอบ 409 พร้อม accepted id = ส่งไปแล้ว (ไม่นับเป็นพัง)", async () => {
  const { f } = fakeLine(409);
  const r = await sendReq(cfg(), payload(), f);
  assert.equal(r.body.sent, true);
  assert.equal(r.body.duplicate, true);
});

test("send: ผลไม่แน่ชัดเกิน 20 ชม. → ไม่ส่งซ้ำ ให้จักรเช็คเอง", async () => {
  const { f, calls } = fakeLine(500, 200);
  const c = cfg({ store: memoryNotifyStore(() => NOW) });
  assert.equal((await sendReq(c, payload(), f)).body.state, "unknown");
  const later = NOW + 21 * 3600_000;
  const r = await sendReq(c, payload(), f, later);
  assert.equal(r.status, 410);
  assert.equal(calls.length, 1);
});

test("send: LINE ปฏิเสธ (4xx) = failed ลองใหม่ด้วย eventId เดิมได้", async () => {
  const { f, calls } = fakeLine(400, 200);
  const c = cfg();
  const r1 = await sendReq(c, payload(), f);
  assert.equal(r1.status, 422);
  assert.equal(r1.body.state, "failed");
  assert.equal((await sendReq(c, payload(), f)).body.sent, true);
  assert.equal(calls.length, 2);
});

test("send: จำกัดจำนวนต่อวัน", async () => {
  const { f, calls } = fakeLine(200);
  const c = cfg({ dailyLimit: "2" });
  for (let i = 0; i < 2; i++) assert.equal((await sendReq(c, payload({ eventId: `event-limit-${i}`, message: `ข้อความ ${i}` }), f)).status, 200);
  const r = await sendReq(c, payload({ eventId: "event-limit-9", message: "ข้อความ 9" }), f);
  assert.equal(r.status, 429);
  assert.equal(calls.length, 2);
});

test("send: ที่เก็บล่ม → ไม่ยิง LINE", async () => {
  const { f, calls } = fakeLine(200);
  const broken: NotifyStore = {
    get: async () => { throw new Error("down"); }, put: async () => { throw new Error("down"); }, claim: async () => { throw new Error("down"); },
    del: async () => {}, incr: async () => { throw new Error("down"); }, log: async () => {},
  };
  const r = await sendReq(cfg({ store: broken }), payload(), f);
  assert.equal(r.body.error, "store_unavailable");
  assert.equal(calls.length, 0);
});

test("send: ยิงพร้อมกัน 2 คำขอ eventId เดียวกัน → ส่งครั้งเดียว", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const calls: unknown[] = [];
  const slow = async () => { calls.push(1); await gate; return new Response("{}", { status: 200 }); };
  const c = cfg();
  const a = sendReq(c, payload(), slow);
  await new Promise((r) => setTimeout(r, 5));
  const b = await sendReq(c, payload(), slow);
  assert.equal(b.body.error, "in_progress");
  release();
  assert.equal((await a).body.sent, true);
  assert.equal(calls.length, 1);
});
