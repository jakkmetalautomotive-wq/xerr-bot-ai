# Content System → LINE แจ้งเตือนจักร (สัญญา API)

> สัญญาเวอร์ชัน `2026-11-29` · เจ้าของ: repo `xerr-bot-ai` (ห้องแชทบอท)
> ไฟล์นี้ไม่มีความลับ ไม่มี token และไม่มี LINE user ID

## สถานะ ณ 29 พ.ย. 2026

| เรื่อง | สถานะ |
|---|---|
| โค้ด + เทสต์ (ไม่ยิง LINE จริง) | ✅ เทสต์ 17 ข้อของส่วนนี้ผ่าน (ทั้ง repo 143 ข้อ) |
| ขึ้น production (Vercel) | ✅ commit `56e2fd6` deploy สำเร็จ 29 พ.ย. 2026 · `https://xerr-bot-ai.vercel.app/api/content-notify/{status,preview,send}` |
| ตั้งค่า env ใน Vercel | ❌ **ยังไม่ครบ** · เช็คจริงหลัง deploy: ทั้ง 3 endpoint ตอบ `503 not_configured` = ยังไม่มี `CONTENT_NOTIFY_SECRET` ที่ใช้ได้ · `CONTENT_NOTIFY_ALLOWED_ORIGIN` เช็คจากภายนอกไม่ได้จนกว่าจะมีกุญแจ (ดู `configured.allowedOrigin` ใน status) |
| ส่งจริง | ❌ **ปิด** (ค่าเริ่มต้น) · เปิดได้หลังจักรดูข้อความกับปลายทางใน preview แล้วอนุมัติ |
| ส่งตามตาราง (schedule) | ❌ ไม่มี และจะไม่ทำจนกว่าจักรกำหนด |
| ขอบเขตรอบนี้ | ข้อ 1–5 ของคำขอ: status / preview / send สำหรับ `report_ready`, `review_required` |
| ไม่อยู่ในรอบนี้ | ยอดขายรวม (ข้อ 6), Inbox / takeover (ข้อ 7–8) |

สิ่งที่**ไม่ได้แตะ**: webhook LINE (`/api/line-webhook`), flow ตอบลูกค้า, `/api/wp-order-notify*` (WordPress), `/api/weekly-report`, repo XERR Content System

## ภาพรวม

```
Content System (server) ──ลายเซ็น HMAC──▶ xerr-bot-ai /api/content-notify/*
                                              │ ผู้รับ = ADMIN_LINE_USER_ID (ฝั่ง server)
                                              ▼
                                       LINE push → แชทจักรกับ LINE OA เดิม
```

- ต้องเรียกจาก **server ของ Content System** เท่านั้น ห้ามเซ็นใน browser เพราะ browser จะเห็นกุญแจ
- ข้อความเป็นแค่**แจ้งพร้อมลิงก์** รายงานยังเปิดอ่านในเว็บ Content System

## การเซ็นคำขอ (ทุก endpoint)

| Header | ค่า |
|---|---|
| `X-Xerr-Timestamp` | เวลา Unix หน่วยวินาที (10 หลัก) ต่างจากเวลา server ได้ไม่เกิน 300 วินาที |
| `X-Xerr-Signature` | hex ตัวเล็ก 64 ตัวของ `HMAC-SHA256(CONTENT_NOTIFY_SECRET, signingInput)` |
| `Content-Type` | `application/json` (เฉพาะ POST) |

```
signingInput = `${timestamp}.${METHOD}.${path}.${rawBody}`
```
- `METHOD` = `GET` หรือ `POST` · `path` = path เต็ม เช่น `/api/content-notify/send` (ไม่มี query และไม่มีโดเมน)
- `rawBody` = ไบต์ของ body ที่ส่งจริง (GET ใช้สตริงว่าง) **เซ็นสตริงเดียวกับที่ส่ง** ห้าม serialize JSON ใหม่หลังเซ็น
- ลายเซ็นผูกกับ path → เอาลายเซ็นของ preview ไปยิง send ไม่ได้
- body ไม่เกิน 8,192 ไบต์

ตัวอย่าง (Node.js ฝั่ง server):
```js
import { createHmac } from "node:crypto";
const path = "/api/content-notify/preview";
const raw = JSON.stringify(payload);
const ts = String(Math.floor(Date.now() / 1000));
const sig = createHmac("sha256", process.env.CONTENT_NOTIFY_SECRET).update(`${ts}.POST.${path}.${raw}`).digest("hex");
await fetch(`${BOT_ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Xerr-Timestamp": ts, "X-Xerr-Signature": sig }, body: raw });
```

## 1. `GET /api/content-notify/status` (อ่านอย่างเดียว)

ไม่ส่ง LINE ไม่เขียนอะไร

```json
{
  "contractVersion": "2026-11-29",
  "configured": { "secret": true, "recipient": true, "lineToken": true, "allowedOrigin": true, "persistentStore": true, "all": true },
  "enabled": false,
  "storeOk": true,
  "dailyLimit": 10,
  "sentToday": 0,
  "updatedAt": null,
  "lastResult": null,
  "checkedAt": "2026-11-29T03:00:00.000Z"
}
```
- `configured.*` บอกแค่ว่าตั้งค่าครบไหม **ไม่คืนค่าจริง** · `enabled` = เปิดส่งจริงหรือยัง
- `updatedAt` = เวลาบันทึกผลส่งล่าสุด · `lastResult` = `{ state, type }` ของครั้งล่าสุด (ไม่มีเนื้อหาข้อความ)

## 2. `POST /api/content-notify/preview`

ตรวจข้อมูลและคืนข้อความที่จะส่ง **ไม่ส่ง LINE ไม่จอง eventId ไม่นับโควตา**

### Payload (ใช้เหมือนกันทั้ง preview และ send)
```json
{
  "eventId": "report-2026-11-w4",
  "type": "report_ready",
  "source": "content-system",
  "period": { "start": "2026-11-22", "end": "2026-11-28" },
  "message": "สรุปยอด Ads และคอนเทนต์สัปดาห์นี้",
  "url": "https://<origin ของ Content System>/reports/w4"
}
```

| ช่อง | กติกา |
|---|---|
| `eventId` | 8–80 ตัว `A-Z a-z 0-9 . _ : -` ขึ้นต้นด้วยตัวอักษรหรือตัวเลข · **ตั้งครั้งเดียวต่อเหตุการณ์ และเก็บไว้ก่อนยิงครั้งแรก** |
| `type` | `report_ready` หรือ `review_required` |
| `source` | ต้องเป็น `content-system` |
| `period` | `{start, end}` รูปแบบ `YYYY-MM-DD` วันที่มีจริง · start ≤ end · ห่างกันไม่เกิน 366 วัน |
| `message` | 1–300 ตัวอักษร · ไม่เกิน 6 บรรทัด · **ห้ามมีลิงก์** (`://`, `www.`) · ห้ามอักขระควบคุม |
| `url` | https และ origin ต้องตรงกับ `CONTENT_NOTIFY_ALLOWED_ORIGIN` ฝั่งบอท · ไม่เกิน 500 ตัว |

**ห้ามมีช่องอื่น** เช่น `recipient`, `to`, `userId` → ตอบ `400 unexpected_fields` ผู้รับกำหนดฝั่ง server เท่านั้น

### ตอบกลับ
```json
{
  "mode": "preview",
  "sent": false,
  "eventId": "report-2026-11-w4",
  "type": "report_ready",
  "text": "📊 รายงานพร้อมแล้ว\nช่วงข้อมูล: 22 พ.ย. 2026 – 28 พ.ย. 2026\nสรุปยอด Ads และคอนเทนต์สัปดาห์นี้\n\nเปิดอ่านรายงาน:\nhttps://…/reports/w4\n— XERR Content System",
  "chars": 140,
  "recipient": { "label": "จักร (แอดมิน LINE OA XERR)", "configured": true },
  "sendEnabled": false,
  "eventState": "new",
  "duplicateContentOf": null
}
```
- `chars` = จำนวนตัวอักษรของ `text` (ตัวเลขในตัวอย่างเป็นค่าสมมุติ)
- `eventState`: `new` / `pending` / `sent` / `failed` / `unknown` · `null` = อ่านที่เก็บไม่ได้
- `duplicateContentOf`: eventId อื่นที่เคยใช้เนื้อหานี้ไปแล้ว (ถ้ามี send จะถูกปฏิเสธ)

### หน้าตาข้อความ
`report_ready`
```
📊 รายงานพร้อมแล้ว
ช่วงข้อมูล: 22 พ.ย. 2026 – 28 พ.ย. 2026
<message>

เปิดอ่านรายงาน:
<url>
— XERR Content System
```
`review_required`
```
📝 มีงานรอจักรตรวจ
ช่วงข้อมูล: 29 พ.ย. 2026
<message>

เปิดตรวจ:
<url>
— XERR Content System
```
(ช่วงวันเดียวแสดงวันเดียว)

## 3. `POST /api/content-notify/send`

Payload เหมือน preview ส่งเป็นข้อความตัวอักษร 1 ข้อความไปที่ LINE ของจักร

### ลำดับที่ server ทำ
1. ตรวจลายเซ็น เวลา และข้อมูล
2. ส่งจริงปิดอยู่ → `503 sending_disabled` (ไม่จองอะไร)
3. ตั้งค่าไม่ครบ หรือไม่มี Redis ถาวร → `503 not_configured` (**ไม่ใช้หน่วยความจำชั่วคราว** เพราะกันซ้ำไม่ได้จริง)
4. eventId เคย**ส่งสำเร็จ**แล้ว → `200 duplicate:true` ไม่ส่งซ้ำ
5. eventId ใหม่ แต่เนื้อหา (type + period + message + url) เคยใช้กับ eventId อื่น → `409 duplicate_content`
6. ล็อก eventId 30 วินาที (คำขอพร้อมกัน → `409 in_progress`) → เช็คโควตาวัน → บันทึก `pending` → ยิง LINE
7. บันทึกผล `sent` / `failed` / `unknown` แบบถาวร (ไม่มีวันหมดอายุ) + บันทึกล่าสุด 200 รายการ

### ตอบกลับ

| HTTP | `error` / ผล | ความหมาย | ฝั่ง Content System ควรทำ |
|---|---|---|---|
| 200 | `sent:true` | ส่งแล้ว (หรือ `duplicate:true` = เคยส่งแล้ว) | จบ |
| 400 | `invalid_*`, `unexpected_fields` | ข้อมูลผิด | แก้ข้อมูล |
| 401 | `invalid_signature` | ลายเซ็นหรือเวลาไม่ถูก | เช็คกุญแจ/นาฬิกา |
| 409 | `event_id_conflict` | eventId เดิมแต่เนื้อหาต่าง | ห้ามแก้เนื้อหาใต้ eventId เดิม |
| 409 | `duplicate_content` | เนื้อหาเดิมเคยผูกกับ `existingEventId` | ใช้ eventId เดิม |
| 409 | `in_progress` | มีคำขอเดียวกันกำลังส่ง | รอแล้วเรียกซ้ำด้วย eventId เดิม |
| 410 | `retry_window_expired` | ผลไม่แน่ชัดเกิน 20 ชม. | **ไม่ส่งซ้ำ** ให้จักรเช็คใน LINE เอง |
| 413 / 415 | `too_large` / `json_required` | body ใหญ่เกิน / ไม่ใช่ JSON | แก้คำขอ |
| 422 | `line_rejected_4xx`, `state:"failed"` | LINE ไม่รับ ข้อความไม่ได้ส่ง | ลองใหม่ได้ด้วย **eventId เดิม** |
| 429 | `daily_limit_reached` | เกินโควตาวัน (ค่าเริ่มต้น 10 ครั้ง/วัน เวลาไทย) | รอวันถัดไป |
| 502 | `delivery_unknown`, `state:"unknown"` | LINE ล่ม/หมดเวลา อาจส่งไปแล้ว | ลองใหม่ด้วย **eventId เดิม** ภายใน 20 ชม. |
| 503 | `sending_disabled` / `not_configured` / `store_unavailable` | ยังไม่เปิด / ตั้งค่าไม่ครบ / Redis ล่ม (ไม่ได้ยิง LINE) | รอ |

**กติกาสำคัญ:** ผลไม่แน่ชัด**ห้ามสร้าง eventId ใหม่** ให้ส่งซ้ำด้วย eventId เดิม บอทใช้ `X-Line-Retry-Key` เดิม LINE จึงตัดข้อความซ้ำให้ภายใน 24 ชม. ถ้าลองด้วย eventId ใหม่จะโดน `duplicate_content`

## ค่าที่จักรต้องตั้งใน Vercel (ชื่อเท่านั้น ห้ามส่งค่าในแชท)

| ชื่อ | ใช้ทำอะไร |
|---|---|
| `CONTENT_NOTIFY_SECRET` | กุญแจลายเซ็น 32 ตัวขึ้นไป **ต้องไม่ซ้ำ** กับ `WP_NOTIFY_SHARED_SECRET`, `LINE_CHANNEL_SECRET`, `HEALTH_KEY` · ตั้งค่าเดียวกันใน runtime secret store ของ Content System |
| `CONTENT_NOTIFY_ALLOWED_ORIGIN` | origin ของ Content System เช่น `https://xxxx` (https ไม่มี path ไม่มี / ท้าย) |
| `CONTENT_NOTIFY_SEND_MODE` | `on` = ส่งจริง · ไม่ตั้ง/ค่าอื่น = ปิด (**ค่าเริ่มต้น**) |
| `CONTENT_NOTIFY_DAILY_LIMIT` | (ไม่บังคับ) จำนวนส่งต่อวัน ค่าเริ่มต้น 10 สูงสุด 50 |

ใช้ของเดิมที่ตั้งไว้แล้ว: `ADMIN_LINE_USER_ID` (ผู้รับ = จักร), `LINE_CHANNEL_ACCESS_TOKEN`, Upstash Redis (`KV_REST_API_URL` / `KV_REST_API_TOKEN`)

## จักรตั้งค่าเอง (ไม่ต้องแก้ token เดิม · ห้ามวางค่าในแชทหรือไฟล์)

**ก. สร้างกุญแจ** ในเครื่องจักร เปิด PowerShell แล้ววางคำสั่งนี้ กุญแจ 64 ตัวจะถูกคัดลอกเข้าคลิปบอร์ดเลย ไม่แสดงบนจอ
```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) | Set-Clipboard
```

**ข. ใส่ใน Vercel** (โปรเจกต์ xerr-bot-ai › Settings › Environment Variables › Add)
1. `CONTENT_NOTIFY_SECRET` = วางจากคลิปบอร์ด · เลือก Production · Sensitive
2. `CONTENT_NOTIFY_ALLOWED_ORIGIN` = ที่อยู่เว็บ Content System แบบ `https://ชื่อโดเมน` (ไม่มี path ไม่มี / ท้าย) · ถามห้อง Content System ได้ถ้าไม่แน่ใจ
3. **ไม่ต้องเพิ่ม** `CONTENT_NOTIFY_SEND_MODE` (ไม่มี = ส่งจริงปิด)
4. Deployments › อันล่าสุด › ⋯ › Redeploy

**ค. ใส่กุญแจเดียวกันฝั่ง Content System** ในที่เก็บค่าลับของ runtime (ไม่ใช่ไฟล์ในโค้ด) ตามวิธีของห้อง Content System แล้วล้างคลิปบอร์ด

**ง. เช็คว่าติดแล้ว** เปิด `https://xerr-bot-ai.vercel.app/api/content-notify/status` ในเบราว์เซอร์
- `not_configured` = กุญแจยังไม่ติด (ยังไม่ Redeploy / สั้นกว่า 32 ตัว / ซ้ำกับกุญแจอื่น)
- `invalid_signature` = **กุญแจติดแล้ว** (เบราว์เซอร์ไม่มีลายเซ็นจึงถูกปฏิเสธ ถูกต้อง) → ให้ Content System เรียก status ด้วยลายเซ็น ต้องได้ `configured.all: true` และ `enabled: false`

## ขั้นเปิดใช้ (ทำทีละขั้น ต้องได้อนุมัติจากจักรก่อนข้อ 4)
1. ✅ commit + push → Vercel deploy (ส่งจริงยังปิด) — `56e2fd6`
2. จักรตั้ง `CONTENT_NOTIFY_SECRET` + `CONTENT_NOTIFY_ALLOWED_ORIGIN` ใน Vercel และใน Content System → Redeploy
3. Content System เรียก `status` (ต้องได้ `configured.all: true`, `enabled: false`) แล้วเรียก `preview` ให้จักรดูข้อความกับปลายทาง
4. จักรอนุมัติ → ตั้ง `CONTENT_NOTIFY_SEND_MODE=on` → Redeploy → ส่งทดสอบ 1 ข้อความ แล้วจักรยืนยันว่าเข้า LINE จริง
5. ส่งอัตโนมัติตามตาราง → ยังไม่ทำ จนกว่าจักรกำหนด

## ไฟล์ในโค้ด
- `lib/content-notify.ts`: ตรวจลายเซ็น ตรวจข้อมูล สร้างข้อความ กันซ้ำ และส่ง
- `app/api/content-notify/{status,preview,send}/route.ts`
- `tests/content-notify.test.ts`: 17 เทสต์ ใช้ fetch ปลอม ไม่ยิง LINE จริง
