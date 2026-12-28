import { readFileSync, writeFileSync } from "node:fs";
// Import only reviewed product facts. Never copy prices, checkout or platform instructions.
const rows = readFileSync(process.argv[2], "utf8").split(/\r?\n/).map(line => line.split("|").map(cell => cell.trim()));
const selected = ["1 ชุดได้กี่ชิ้น","ติดตั้งเองได้ไหม"].map(q=>{
  const matches = rows.filter(row => row[2] === q);
  const answer = matches[0]?.[3];
  if(matches.length !== 1 || !answer || /ราคา|บาท|฿|โปร|ส่งฟรี|ส่วนลด|\d{3}|\.\-|Shopee|TikTok|https/i.test(answer)) throw Error(q);
  return [q,answer];
});
writeFileSync("lib/shared-answers.ts","// From Shopee-TikTok FAQ. Review diff before publishing.\nexport const sharedAnswers = "+JSON.stringify(Object.fromEntries(selected),null,2)+";\n");
