import { baseUrl, CATEGORY_SET } from "./images.ts";

const categories: Record<string, string> = {
  "อะคริลิค": "01-Acrylic",
  "สแตนเลส": "02-Stainless",
  "เหล็กพ่นสี": "03-Painted-steel",
  "พลาสติก ABS": "04-ABS",
  "ไร้ขอบ": "05-Frameless",
  "รถตู้/บรรทุก": "06-Truck",
  "กรอบป้ายภาษี พรบ.": "07-Tax",
};

const colours: Record<string, string> = {
  "สีดำ มีเส้นขอบ": "1-Black-Edge",
  "สีดำ ไร้เส้นขอบ": "2-Black-Plain",
  "สีขาว มีเส้นขอบ": "3-White-Edge",
  "สีขาว ไร้เส้นขอบ": "4-White-Plain",
  "สีเทา มีเส้นขอบ": "5-Grey-Edge",
  "สีเทา ไร้เส้นขอบ": "6-Grey-Plain",
  "ลายเคฟล่า ดำ มีเส้นขอบ": "7-Kevlar",
  "สีขาว เส้นขอบเขียว": "8-Green-Edge",
  "สีขาว เส้นขอบน้ำเงิน": "9-Blue-Edge",
};

const acrylicSteps: Record<string, Record<string, string>> = {
  "อะคริลิค ขั้น 2 เลือกขนาด": {
    "สั้น-สั้น": "02-Short-Short",
    "สั้น-ยาว": "03-Short-Long",
    "ยาว-ยาว": "04-Long-Long",
  },
  "อะคริลิค ขั้น 3 เลือกเส้นคาดกลาง": {
    "มีเส้นคาดกลาง": "05-Centre",
    "ไม่มีเส้นคาดกลาง": "06-No-Centre",
  },
};

export function messengerProductPhoto(choice: string): string | undefined {
  const match = choice.match(/^เลือกแบบที่\s*\d+:\s*(.+?)\s+\(([^()]+)\)(?:\s*\|\s*เลือกแล้ว:\s*(.+))?$/);
  if (!match) return undefined;
  const [, item, set, picked = ""] = match;
  const root = `${baseUrl()}/products/premium-racing`;
  if (set === CATEGORY_SET && Object.hasOwn(categories, item)) {
    return `${root}/Categories/${categories[item]}.png`;
  }
  const choosingColour = set === "อะคริลิค ขั้น 1 เลือกสี";
  const group = choosingColour ? "01-Colour" : acrylicSteps[set]?.[item];
  const colour = choosingColour ? item : picked.split(",")[0].trim();
  if (group && Object.hasOwn(colours, colour)) {
    const revision = ["5-Grey-Edge", "6-Grey-Plain"].includes(colours[colour]) ? "?v=3" : "";
    return `${root}/Acrylic/${group}/${colours[colour]}.png${revision}`;
  }
}
