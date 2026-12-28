import { baseUrl } from "./images.ts";
import { sharedAnswers } from "./shared-answers.ts";
export const frameQuestions = ["1 ชุดได้กี่ชิ้น", "ขนาดและเส้นคาดกลาง"];
export function frameFaq(raw: string) {
  const q = raw.trim().replace(/[?？]+$/, "").replace(/ครับผม$|ครับ$|คะ$|ค่ะ$/, "").trim();
  if (["1 ชุดได้กี่ชิ้น","1ชุดได้กี่ชิ้น","กรอบป้ายอะคริลิค 1 ชุดได้กี่ชิ้น"].includes(q))
    return [sharedAnswers["1 ชุดได้กี่ชิ้น"]];
  if (["ติดตั้งเองได้ไหม","กรอบอะคริลิคติดตั้งเองได้ไหม"].includes(q))
    return [sharedAnswers["ติดตั้งเองได้ไหม"]];
  if (["ขนาดและเส้นคาดกลาง","ขนาดกรอบป้าย","กรอบป้ายขนาดเท่าไหร่","มีเส้นคาดกลางไหม","ไม่มีเส้นคาดกลางไหม","ขนาดกรอบอะคริลิค"].includes(q)) {
    const url = baseUrl() + "/size-reference.jpg";
    return ["กรอบป้ายอะคริลิคแบบสั้น 39.5 × 16.2 ซม. แบบยาว 49.5 × 16.2 ซม. เลือกแบบมีหรือไม่มีเส้นคาดกลางได้ครับผม",
      { type: "image", originalContentUrl: url, previewImageUrl: url }];
  }
}
