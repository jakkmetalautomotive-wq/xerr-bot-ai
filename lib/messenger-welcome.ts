// การ์ดเริ่มต้น (Welcome Card) + เมนูถาวรของ Facebook Messenger
// ปุ่มทั้งหมดยาวไม่เกิน 20 ตัวอักษรตามข้อจำกัดของ Messenger และเชื่อมตรงกับคำสั่งเดิมของบอท
import { baseUrl, type FlexOut } from "./images.ts";
import { MENU } from "./shop.ts";
import type { OutMessage } from "./bot.ts";

export const WELCOME_POSTBACK = "xerr_welcome_v1";

// คำทักทายล้วนหรือคำขอเปิดเมนู (ไม่มีคำถามเฉพาะเจาะจงต่อท้าย) → ส่งการ์ดเริ่มต้นให้เลือกเองทันที
const GREETING_RE = /^(?:สวัสดี|หวัดดี|ดีครับ|ดีค่ะ|ทักครับ|ทักค่ะ|ทักทาย|สนใจ|สนใจครับ|สนใจค่ะ|สอบถาม|สอบถามครับ|สอบถามค่ะ|เมนู|เมนูหลัก|หน้าหลัก|เริ่มต้น|เริ่มใช้งาน|hi|hello|hey|start|menu)(?:\s*(?:ครับ|ครับผม|ค่ะ|คะ|จ้า|จ้ะ|น้า|นะ|นะครับ|นะคะ|[!?.🙏😊👋]+))*$/i;

export function isMessengerWelcomeTrigger(text: string): boolean {
  return GREETING_RE.test(text.trim());
}

type WelcomeAction = { label: string; text: string };
type WelcomeCardDef = {
  title: string;
  subtitle: string;
  image: string;
  actions: readonly WelcomeAction[];
};

export function messengerWelcomeCards(): WelcomeCardDef[] {
  const root = baseUrl();
  return [
    {
      title: "XERR AUTOTEAM · สั่งซื้อ & โปรโมชั่น",
      subtitle: "สั่งซื้อกรอบป้าย เช็กโปรโมชั่น และดูราคา Facebook กับขนาดสินค้าครับ",
      image: `${root}/welcome-card-a.png`,
      actions: [
        { label: "🛒 สั่งซื้อสินค้า", text: MENU.order },
        { label: "🎉 โปรโมชั่น", text: MENU.promo },
        { label: "💰 ราคาและขนาดสินค้า", text: "ราคาและขนาดสินค้า" },
      ],
    },
    {
      title: "รีวิวสินค้า · วิธีติดตั้ง · แอดมิน",
      subtitle: "ดูรูปรีวิวรถลูกค้าจริง คลิปสอนติดตั้ง หรือติดต่อแอดมินได้เลยครับ",
      image: `${root}/welcome-card-b.png`,
      actions: [
        { label: "⭐ รีวิวสินค้า", text: MENU.review },
        { label: "🔧 วิธีติดตั้ง", text: MENU.install },
        { label: "💬 ติดต่อแอดมิน", text: MENU.admin },
      ],
    },
  ];
}

export function messengerWelcomeCarousel(): FlexOut {
  const cards = messengerWelcomeCards();
  return {
    type: "flex",
    altText: "เมนูหลัก XERR AUTOTEAM — สั่งซื้อ วิธีติดตั้ง รีวิว ราคา และคุยกับแอดมิน",
    contents: {
      type: "carousel",
      contents: cards.map((card) => ({
        type: "bubble",
        hero: { type: "image", url: card.image, size: "full", aspectRatio: "1:1", aspectMode: "cover" },
        body: {
          type: "box",
          layout: "vertical",
          contents: [
            { type: "text", text: card.title, weight: "bold", size: "md" },
            { type: "text", text: card.subtitle, size: "sm", wrap: true },
          ],
        },
        footer: {
          type: "box",
          layout: "vertical",
          contents: card.actions.map((a) => ({
            type: "button",
            action: { type: "message", label: a.label, text: a.text },
          })),
        },
      })),
    },
  };
}

export function messengerWelcomeMessages(): OutMessage[] {
  return [
    "สวัสดีครับ ยินดีต้อนรับสู่ XERR AUTOTEAM 🏁 เลือกหัวข้อจากการ์ดด้านล่างได้เลยครับผม",
    messengerWelcomeCarousel(),
  ];
}

// โครงสำหรับอัปเดต Messenger Profile API (/me/messenger_profile) เมื่อจักรอนุมัติ
export const MESSENGER_PROFILE_PAYLOAD = {
  greeting: [
    {
      locale: "default",
      text: "สวัสดีครับ ยินดีต้อนรับสู่ XERR AUTOTEAM 🏁 กรอบป้ายทะเบียนรถยนต์จากโรงงาน กดเริ่มต้นเพื่อดูเมนูได้เลยครับ",
    },
  ],
  get_started: { payload: `PB:${WELCOME_POSTBACK}` },
  persistent_menu: [
    {
      locale: "default",
      composer_input_disabled: false,
      call_to_actions: [
        { type: "postback", title: "🏠 เมนูหลัก", payload: `PB:${WELCOME_POSTBACK}` },
        { type: "postback", title: "🛒 สั่งซื้อสินค้า", payload: `TX:${MENU.order}` },
        { type: "postback", title: "🔧 วิธีติดตั้ง", payload: `TX:${MENU.install}` },
        { type: "postback", title: "⭐ รีวิวสินค้า", payload: `TX:${MENU.review}` },
        { type: "postback", title: "💬 คุยกับแอดมิน", payload: `TX:${MENU.admin}` },
      ],
    },
  ],
};
