// แจ้งเตือนจาก XERR Content System → LINE ของจักร (แอดมิน) ผ่านบอท LINE OA เดิม
// แยกจาก webhook ตอบลูกค้า และแยกจาก WordPress order notify (กุญแจคนละตัว)
// สัญญา API: docs/CONTENT-NOTIFY.md
//
// ความปลอดภัย
// - ทุกคำขอต้องมีลายเซ็น HMAC-SHA256 ผูกกับ เวลา + method + path + body (ใช้ลายเซ็นของ preview ไปยิง send ไม่ได้)
// - ผู้รับ = ADMIN_LINE_USER_ID ฝั่ง server เท่านั้น · ลิงก์ต้องอยู่ใน origin ที่ตั้งไว้ฝั่ง server
// - ส่งจริงปิดเป็นค่าเริ่มต้น (CONTENT_NOTIFY_SEND_MODE ต้องเป็น "on")
// - กันส่งซ้ำถาวร: eventId ละครั้ง + เนื้อหาเดียวกันห้ามใช้ eventId ใหม่ · ต้องมี Redis ถาวร ไม่งั้นไม่ส่ง (ไม่ใช้หน่วยความจำชั่วคราว)
// - ผลไม่แน่ชัด (LINE ล่ม/หมดเวลา) → ส่งซ้ำได้เฉพาะ eventId เดิมภายใน 20 ชม. ด้วย X-Line-Retry-Key เดิม (LINE ตัดซ้ำให้)
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const CONTRACT_VERSION = "2026-11-29";
export const MAX_BODY_BYTES = 8192;
export const PATHS = {
  status: "/api/content-notify/status",
  preview: "/api/content-notify/preview",
  send: "/api/content-notify/send",
} as const;
const CLOCK_SKEW_S = 300;
const RETRY_WINDOW_S = 20 * 3600; // ต่ำกว่าอายุ retry key ของ LINE (24 ชม.)
const LOCK_S = 30;
const DEFAULT_DAILY_LIMIT = 10;
const MAX_DAILY_LIMIT = 50;
const TYPES = ["report_ready", "review_required"] as const;
export type NotifyType = (typeof TYPES)[number];
export type DeliveryState = "pending" | "sent" | "failed" | "unknown";

// ---------- ที่เก็บถาวร (ไม่มีหน่วยความจำสำรอง: Redis ล่ม = ไม่ส่ง) ----------
export interface NotifyStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>; // ไม่มีวันหมดอายุ
  claim(key: string, value: string, ttlSeconds?: number): Promise<boolean>; // SET NX
  del(key: string): Promise<void>;
  incr(key: string, ttlSeconds: number): Promise<number>;
  log(key: string, value: string, keep: number): Promise<void>;
}

export function memoryNotifyStore(now = () => Date.now()): NotifyStore & { dump(): Map<string, string> } {
  const data = new Map<string, { v: string; until: number }>();
  const lists = new Map<string, string[]>();
  const live = (k: string) => {
    const e = data.get(k);
    if (e && e.until <= now()) data.delete(k);
    return data.get(k);
  };
  return {
    dump: () => new Map([...data].map(([k, e]) => [k, e.v])),
    async get(k) { return live(k)?.v ?? null; },
    async put(k, v) { data.set(k, { v, until: Infinity }); },
    async claim(k, v, ttl) {
      if (live(k)) return false;
      data.set(k, { v, until: ttl ? now() + ttl * 1000 : Infinity });
      return true;
    },
    async del(k) { data.delete(k); },
    async incr(k, ttl) {
      const n = Number(live(k)?.v ?? 0) + 1;
      data.set(k, { v: String(n), until: live(k)?.until ?? now() + ttl * 1000 });
      return n;
    },
    async log(k, v, keep) { lists.set(k, [v, ...(lists.get(k) ?? [])].slice(0, keep)); },
  };
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export function redisNotifyStore(url: string, token: string, fetchFn: FetchFn = fetch as FetchFn): NotifyStore {
  const cmd = async (args: (string | number)[]) => {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(3_000),
    });
    const data = (await res.json()) as { result?: unknown; error?: string };
    if (!res.ok || data.error) throw new Error("store_error");
    return data.result;
  };
  return {
    async get(k) { const r = await cmd(["GET", k]); return r == null ? null : String(r); },
    async put(k, v) { await cmd(["SET", k, v]); },
    async claim(k, v, ttl) { return (await cmd(ttl ? ["SET", k, v, "NX", "EX", ttl] : ["SET", k, v, "NX"])) === "OK"; },
    async del(k) { await cmd(["DEL", k]); },
    async incr(k, ttl) {
      const n = Number(await cmd(["INCR", k]));
      if (n === 1) await cmd(["EXPIRE", k, ttl]);
      return n;
    },
    async log(k, v, keep) { await cmd(["LPUSH", k, v]); await cmd(["LTRIM", k, 0, keep - 1]); },
  };
}

// ---------- ค่าตั้ง (อ่านจาก env ฝั่ง server เท่านั้น) ----------
export type NotifyConfig = {
  secret: string; // CONTENT_NOTIFY_SECRET
  otherSecrets: string[]; // ห้ามซ้ำกับกุญแจอื่น (เช่น WP_NOTIFY_SHARED_SECRET)
  recipient: string; // ADMIN_LINE_USER_ID
  token: string; // LINE_CHANNEL_ACCESS_TOKEN
  allowedOrigin: string; // CONTENT_NOTIFY_ALLOWED_ORIGIN เช่น https://content.example.com
  sendMode: string; // CONTENT_NOTIFY_SEND_MODE: "on" = ส่งจริง · อย่างอื่น = ปิด
  dailyLimit: string; // CONTENT_NOTIFY_DAILY_LIMIT
  store: NotifyStore | null; // null = ไม่มี Redis ถาวร
};

export function configFromEnv(env = process.env): NotifyConfig {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || "";
  const tok = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || "";
  return {
    secret: env.CONTENT_NOTIFY_SECRET ?? "",
    otherSecrets: [env.WP_NOTIFY_SHARED_SECRET ?? "", env.LINE_CHANNEL_SECRET ?? "", env.HEALTH_KEY ?? ""].filter(Boolean),
    recipient: (env.ADMIN_LINE_USER_ID ?? "").trim(),
    token: env.LINE_CHANNEL_ACCESS_TOKEN ?? "",
    allowedOrigin: (env.CONTENT_NOTIFY_ALLOWED_ORIGIN ?? "").trim(),
    sendMode: env.CONTENT_NOTIFY_SEND_MODE ?? "",
    dailyLimit: env.CONTENT_NOTIFY_DAILY_LIMIT ?? "",
    store: url && tok ? redisNotifyStore(url, tok) : null,
  };
}

const secretOk = (c: NotifyConfig) => c.secret.length >= 32 && !c.otherSecrets.includes(c.secret);
const originOk = (o: string) => {
  try {
    const u = new URL(o);
    return u.protocol === "https:" && u.origin === o && !u.username && !u.password;
  } catch {
    return false;
  }
};
const dailyLimit = (c: NotifyConfig) => {
  const n = Number(c.dailyLimit || DEFAULT_DAILY_LIMIT);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_DAILY_LIMIT) : DEFAULT_DAILY_LIMIT;
};
// เช็คครบไหม (ไม่คืนค่าจริง)
const configured = (c: NotifyConfig) => ({
  secret: secretOk(c),
  recipient: /^U[0-9a-f]{32}$/.test(c.recipient),
  lineToken: c.token.length > 0,
  allowedOrigin: originOk(c.allowedOrigin),
  persistentStore: c.store !== null,
});

// ---------- ลายเซ็น ----------
export const signingInput = (timestamp: string, method: string, path: string, raw: string) => `${timestamp}.${method}.${path}.${raw}`;
export const sign = (secret: string, timestamp: string, method: string, path: string, raw: string) =>
  createHmac("sha256", secret).update(signingInput(timestamp, method, path, raw)).digest("hex");

function verify(c: NotifyConfig, method: string, path: string, raw: string, timestamp: string, signature: string, now: number) {
  if (!/^\d{10}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > CLOCK_SKEW_S || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const mac = createHmac("sha256", c.secret).update(signingInput(timestamp, method, path, raw)).digest();
  return timingSafeEqual(mac, Buffer.from(signature, "hex"));
}

// ---------- ตรวจข้อมูล + สร้างข้อความ ----------
export type NotifyPayload = { eventId: string; type: NotifyType; source: "content-system"; period: { start: string; end: string }; message: string; url: string };
const KEYS = ["eventId", "type", "source", "period", "message", "url"];
const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

const isDate = (s: unknown): s is string => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const thaiDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
export const periodText = (p: { start: string; end: string }) => (p.start === p.end ? thaiDate(p.start) : `${thaiDate(p.start)} – ${thaiDate(p.end)}`);

export function parsePayload(raw: string, allowedOrigin: string): { ok: true; p: NotifyPayload } | { ok: false; error: string } {
  let p: any;
  try { p = JSON.parse(raw); } catch { return { ok: false, error: "invalid_json" }; }
  if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, error: "invalid_payload" };
  const keys = Object.keys(p);
  if (keys.length !== KEYS.length || keys.some((k) => !KEYS.includes(k))) return { ok: false, error: "unexpected_fields" }; // ไม่รับ recipient/to/อื่น ๆ
  if (typeof p.eventId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,79}$/.test(p.eventId)) return { ok: false, error: "invalid_event_id" };
  if (!TYPES.includes(p.type)) return { ok: false, error: "invalid_type" };
  if (p.source !== "content-system") return { ok: false, error: "invalid_source" };
  const per = p.period;
  if (!per || typeof per !== "object" || Array.isArray(per) || Object.keys(per).sort().join() !== "end,start" || !isDate(per.start) || !isDate(per.end) || per.start > per.end)
    return { ok: false, error: "invalid_period" };
  if ((Date.parse(per.end) - Date.parse(per.start)) / 86_400_000 > 366) return { ok: false, error: "invalid_period" };
  if (typeof p.message !== "string") return { ok: false, error: "invalid_message" };
  const message = p.message.replace(/\r\n?/g, "\n").trim();
  if (!message || [...message].length > 300 || message.split("\n").length > 6 || /[\u0000-\u0009\u000b-\u001f\u007f‪-‮⁦-⁩]/.test(message) || /:\/\/|www\./i.test(message))
    return { ok: false, error: "invalid_message" }; // ลิงก์ส่งได้ทางช่อง url เท่านั้น
  if (typeof p.url !== "string" || p.url.length > 500) return { ok: false, error: "invalid_url" };
  let u: URL;
  try { u = new URL(p.url); } catch { return { ok: false, error: "invalid_url" }; }
  if (!originOk(allowedOrigin) || u.origin !== allowedOrigin || u.username || u.password) return { ok: false, error: "url_not_allowed" };
  return { ok: true, p: { eventId: p.eventId, type: p.type, source: "content-system", period: { start: per.start, end: per.end }, message, url: u.href } };
}

export function buildText(p: NotifyPayload): string {
  const period = periodText(p.period);
  if (p.type === "report_ready") return `📊 รายงานพร้อมแล้ว\nช่วงข้อมูล: ${period}\n${p.message}\n\nเปิดอ่านรายงาน:\n${p.url}\n— XERR Content System`;
  return `📝 มีงานรอจักรตรวจ\nช่วงข้อมูล: ${period}\n${p.message}\n\nเปิดตรวจ:\n${p.url}\n— XERR Content System`;
}

// ลายนิ้วมือเนื้อหา (ชนิด + ช่วงวันที่ + ข้อความ + ลิงก์) → เนื้อหาเดียวกันใช้ eventId ใหม่ไม่ได้
export const contentHash = (p: NotifyPayload) =>
  createHash("sha256").update(JSON.stringify([p.type, p.period.start, p.period.end, p.message, p.url])).digest("hex");

// X-Line-Retry-Key คงที่ต่อ ผู้รับ + eventId (UUID v4 รูปแบบที่ LINE รับ)
export function retryKey(recipient: string, eventId: string) {
  const h = createHash("sha256").update(`content-notify:${recipient}:${eventId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ---------- บันทึกผล ----------
type EventRecord = { state: DeliveryState; type: NotifyType; hash: string; firstAttemptAt: number; lastAttemptAt: number; attempts: number; lineStatus?: number };
const K = {
  event: (id: string) => `cnotify:event:${id}`,
  content: (h: string) => `cnotify:content:${h}`,
  lock: (id: string) => `cnotify:lock:${id}`,
  day: (d: string) => `cnotify:day:${d}`,
  last: "cnotify:last",
  log: "cnotify:log",
};
const bangkokDay = (now: number) => new Date(now + 7 * 3600_000).toISOString().slice(0, 10);
const readRecord = async (s: NotifyStore, id: string): Promise<EventRecord | null> => {
  const v = await s.get(K.event(id));
  return v ? (JSON.parse(v) as EventRecord) : null;
};

type Result = { status: number; body: Record<string, unknown> };
const fail = (status: number, error: string, extra: Record<string, unknown> = {}): Result => ({ status, body: { error, sent: false, ...extra } });

// ---------- status (อ่านอย่างเดียว) ----------
export async function notifyStatus(c: NotifyConfig, timestamp: string, signature: string, now = Date.now()): Promise<Result> {
  if (!secretOk(c)) return fail(503, "not_configured");
  if (!verify(c, "GET", PATHS.status, "", timestamp, signature, now)) return fail(401, "invalid_signature");
  const conf = configured(c);
  let sentToday: number | null = null;
  let last: { state: DeliveryState; type: NotifyType; at: string } | null = null;
  let storeOk: boolean | null = null;
  if (c.store) {
    try {
      sentToday = Number((await c.store.get(K.day(bangkokDay(now)))) ?? 0);
      const l = await c.store.get(K.last);
      last = l ? JSON.parse(l) : null;
      storeOk = true;
    } catch {
      storeOk = false;
    }
  }
  return {
    status: 200,
    body: {
      contractVersion: CONTRACT_VERSION,
      configured: { ...conf, all: Object.values(conf).every(Boolean) },
      enabled: c.sendMode === "on",
      storeOk,
      dailyLimit: dailyLimit(c),
      sentToday,
      updatedAt: last?.at ?? null,
      lastResult: last ? { state: last.state, type: last.type } : null,
      checkedAt: new Date(now).toISOString(),
    },
  };
}

// ตรวจลายเซ็น + ข้อมูล (ใช้ร่วมกันระหว่าง preview และ send)
function validate(c: NotifyConfig, path: string, raw: string, timestamp: string, signature: string, now: number): Result | { p: NotifyPayload } {
  if (!secretOk(c)) return fail(503, "not_configured");
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return fail(413, "too_large");
  if (!verify(c, "POST", path, raw, timestamp, signature, now)) return fail(401, "invalid_signature");
  if (!originOk(c.allowedOrigin)) return fail(503, "not_configured");
  const parsed = parsePayload(raw, c.allowedOrigin);
  if (!parsed.ok) return fail(400, parsed.error);
  return { p: parsed.p };
}

// ---------- preview (ไม่ส่ง LINE ไม่บันทึกอะไร) ----------
export async function notifyPreview(c: NotifyConfig, raw: string, timestamp: string, signature: string, now = Date.now()): Promise<Result> {
  const v = validate(c, PATHS.preview, raw, timestamp, signature, now);
  if ("status" in v) return v;
  const { p } = v;
  const hash = contentHash(p);
  let eventState: DeliveryState | "new" | null = null;
  let duplicateContentOf: string | null = null;
  if (c.store) {
    try {
      const rec = await readRecord(c.store, p.eventId);
      eventState = rec ? (rec.hash === hash ? rec.state : "new") : "new";
      if (rec && rec.hash !== hash) return fail(409, "event_id_conflict");
      const owner = await c.store.get(K.content(hash));
      duplicateContentOf = owner && owner !== p.eventId ? owner : null;
    } catch {
      eventState = null;
    }
  }
  const conf = configured(c);
  const text = buildText(p);
  return {
    status: 200,
    body: {
      mode: "preview",
      sent: false,
      eventId: p.eventId,
      type: p.type,
      text,
      chars: [...text].length,
      recipient: { label: "จักร (แอดมิน LINE OA XERR)", configured: conf.recipient },
      sendEnabled: c.sendMode === "on" && Object.values(conf).every(Boolean),
      eventState,
      duplicateContentOf,
    },
  };
}

// ---------- send ----------
export async function notifySend(c: NotifyConfig, raw: string, timestamp: string, signature: string, fetchFn: FetchFn = fetch as FetchFn, now = Date.now()): Promise<Result> {
  const v = validate(c, PATHS.send, raw, timestamp, signature, now);
  if ("status" in v) return v;
  const { p } = v;
  if (c.sendMode !== "on") return fail(503, "sending_disabled");
  const conf = configured(c);
  if (!Object.values(conf).every(Boolean) || !c.store) return fail(503, "not_configured");
  const store = c.store;
  const hash = contentHash(p);
  const nowS = Math.floor(now / 1000);

  try {
    // 1) eventId นี้เคยมาแล้ว?
    let rec = await readRecord(store, p.eventId);
    if (rec && rec.hash !== hash) return fail(409, "event_id_conflict");
    if (rec?.state === "sent") return { status: 200, body: { mode: "send", sent: true, duplicate: true, state: "sent", eventId: p.eventId } };
    if (rec && (rec.state === "pending" || rec.state === "unknown") && nowS - rec.firstAttemptAt > RETRY_WINDOW_S)
      return fail(410, "retry_window_expired", { state: rec.state, eventId: p.eventId }); // ให้จักรเช็คใน LINE เอง ห้ามส่งด้วย eventId ใหม่

    // 2) eventId ใหม่: เนื้อหาเดียวกันต้องไม่เคยผูกกับ eventId อื่น
    if (!rec) {
      if (!(await store.claim(K.content(hash), p.eventId))) {
        const owner = await store.get(K.content(hash));
        if (owner !== p.eventId) return fail(409, "duplicate_content", { existingEventId: owner });
      }
    }

    // 3) ล็อกกันสองคำขอยิงพร้อมกัน
    if (!(await store.claim(K.lock(p.eventId), String(nowS), LOCK_S))) return fail(409, "in_progress", { eventId: p.eventId });
    try {
      // 4) จำกัดจำนวนต่อวัน (นับทุกครั้งที่จะยิง LINE)
      const day = bangkokDay(now);
      const used = Number((await store.get(K.day(day))) ?? 0);
      if (used >= dailyLimit(c)) return fail(429, "daily_limit_reached", { dailyLimit: dailyLimit(c) });

      // 5) บันทึก pending ก่อนยิง (เขียนไม่ได้ = ไม่ยิง)
      rec = await readRecord(store, p.eventId);
      if (rec?.state === "sent") return { status: 200, body: { mode: "send", sent: true, duplicate: true, state: "sent", eventId: p.eventId } };
      const base: EventRecord = rec
        ? { ...rec, state: "pending", lastAttemptAt: nowS, attempts: rec.attempts + 1 }
        : { state: "pending", type: p.type, hash, firstAttemptAt: nowS, lastAttemptAt: nowS, attempts: 1 };
      await store.put(K.event(p.eventId), JSON.stringify(base));
      await store.incr(K.day(day), 3 * 86_400);

      // 6) ยิง LINE push (retry key เดิมทุกครั้ง)
      let state: DeliveryState;
      let lineStatus: number | undefined;
      let duplicate = false;
      try {
        const r = await fetchFn("https://api.line.me/v2/bot/message/push", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(7_000),
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.token}`, "X-Line-Retry-Key": retryKey(c.recipient, p.eventId) },
          // รายงานส่งแบบเงียบ: เสียงแจ้งเตือนเก็บไว้ให้ "สลิปเข้า" อย่างเดียว (จักรขอ 11 ธ.ค. 2026)
          body: JSON.stringify({ to: c.recipient, notificationDisabled: true, messages: [{ type: "text", text: buildText(p) }] }),
        });
        lineStatus = r.status;
        if (r.status === 200) state = "sent";
        else if (r.status === 409 && r.headers.get("x-line-accepted-request-id")) (state = "sent"), (duplicate = true);
        else if (r.status >= 500) state = "unknown";
        else state = "failed"; // 4xx (รวม 429) = LINE ไม่รับ ข้อความไม่ได้ส่ง
      } catch {
        state = "unknown"; // หมดเวลา/เน็ตหลุด — อาจส่งไปแล้ว
      }

      // 7) บันทึกผล (เขียนไม่ได้ → record ค้าง pending = นับเป็น unknown รอบหน้า ใช้ retry key เดิม)
      const at = new Date(now).toISOString();
      await store.put(K.event(p.eventId), JSON.stringify({ ...base, state, lineStatus })).catch(() => {});
      await store.put(K.last, JSON.stringify({ state, type: p.type, at })).catch(() => {});
      await store.log(K.log, JSON.stringify({ eventId: p.eventId, type: p.type, state, lineStatus: lineStatus ?? null, at }), 200).catch(() => {});

      if (state === "sent") return { status: 200, body: { mode: "send", sent: true, duplicate, state, eventId: p.eventId } };
      if (state === "failed") return fail(lineStatus === 429 ? 503 : 422, `line_rejected_${lineStatus}`, { state, eventId: p.eventId, retry: "same_event_id" });
      return fail(502, "delivery_unknown", { state, eventId: p.eventId, retry: "same_event_id_within_20h" });
    } finally {
      await store.del(K.lock(p.eventId)).catch(() => {});
    }
  } catch {
    return fail(503, "store_unavailable"); // ไม่ได้ยิง LINE (ทุกขั้นก่อนยิงต้องเขียน/อ่านที่เก็บได้)
  }
}

// อ่าน body แบบจำกัดขนาด (ใช้ใน route)
export async function readLimitedBody(req: Request): Promise<string | null> {
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
