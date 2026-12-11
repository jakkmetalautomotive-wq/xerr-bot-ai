// การ์ดแจ้งจักรจากเว็บ · ไม่ยิง LINE จริง
import { test } from "node:test";
import assert from "node:assert/strict";
import { noticePush } from "../lib/wp-notify-send.ts";

const U = "U" + "a".repeat(32);
const URL = "https://xerrautoteam.com/wp-admin/tools.php?page=xerr-live-orders";

test("สลิปเข้า: มีเสียง · altText ขึ้นต้นด้วยยอดเงิน + เลขออเดอร์ · ปุ่มเปิดหลังบ้าน", () => {
  const p = noticePush(U, { event: "slip_uploaded", orderId: 1234, amountSatang: 125000 }, true, URL);
  assert.equal(p.notificationDisabled, false);
  assert.equal(p.messages[0].altText, "🚨💰 สลิปเข้า ฿1,250 — XERR-1234");
  const j = JSON.stringify(p.messages[0].contents);
  assert.ok(j.includes("฿1,250") && j.includes("ออเดอร์ XERR-1234") && j.includes("ยังไม่ได้ยืนยันเงินเข้า"));
  assert.equal(p.messages[0].contents.footer.contents[0].action.uri, URL);
});

test("ออเดอร์ใหม่ (ยังไม่จ่าย): ส่งเงียบ + ทดสอบมีป้ายกำกับ", () => {
  const live = noticePush(U, { event: "order_created", orderId: 7, amountSatang: 14000 }, true, URL);
  assert.equal(live.notificationDisabled, true);
  assert.equal(live.messages[0].altText, "🛒 ออเดอร์ใหม่ ฿140 — XERR-7");
  const t = noticePush(U, { event: "slip_uploaded", orderId: 7, amountSatang: 14000 }, false, URL);
  assert.ok(t.messages[0].altText.startsWith("[ทดสอบ ไม่รับเงินจริง] "));
  assert.ok(t.messages[0].altText.includes("TEST-7"));
});
