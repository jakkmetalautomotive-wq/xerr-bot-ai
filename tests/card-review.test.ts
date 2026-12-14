import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cardReview} from '../lib/card-review.ts'
import {page} from '../lib/review.ts'
import {randomBytes} from 'node:crypto'
test('card flow rejects other users, ignores ordinary chats and masks payment',async()=>{
 process.env.META_PAGE_ACCESS_TOKEN=randomBytes(32).toString('hex')
 const db=new Map<string,string>(),sent:any[]=[]
 const op=cardReview(async(cmd,k,v,...opts)=>{
  if(cmd==='GET')return db.get(k)||null
  if(opts.includes('NX')&&db.has(k))return null
  db.set(k,v);return 'OK'
 },async(_,o)=>{const m=JSON.parse(String(o?.body)).message;if(m)sent.push(m);return new Response('{}')})
 const s=await op.create()
 const sets=['เลือกประเภทสินค้า','อะคริลิค ขั้น 1 เลือกสี','อะคริลิค ขั้น 2 เลือกขนาด','อะคริลิค ขั้น 3 เส้นคาดกลาง'].map((name,i)=>({name,items:[{order:1,name:['อะคริลิค','สีขาว','ยาว-ยาว','มีเส้นคาดกลาง'][i],image:'https://example.org/sample.jpg',detail:'',price:'419'}]}))
 async function run(msg:any,from='1234'){
  const b={object:'page',entry:[{id:page,messaging:[{sender:{id:from},recipient:{id:page},...msg}]}]}
  await op.extract(b,{getFaq:async()=>'',getImageSets:async()=>sets,ask:async()=>({reply:'test'}),cardPauseMs:0,paymentInfo:'private-data'} as any)
  return b.entry[0].messaging.length
 }
 assert.equal(await run({message:{text:'hello'}}),1)
 await run({message:{text:s.question}})
 for(let i=0;i<4;i++){
  const payload=sent.at(-1)?.attachment?.payload?.elements[0]?.buttons[0].payload
  assert.match(payload,/^XC:/)
  const n=sent.length
  await run({postback:{payload}},'6789');assert.equal(sent.length,n)
  await run({postback:{payload}});assert.ok(sent.length>n)
  const newN=sent.length;await run({postback:{payload}});assert.equal(sent.length,newN)
 }
 const payload=sent.at(-1).attachment.payload.elements[0].buttons[0].payload
 await run({postback:{payload}})
 const r=await op.read(s.id)
 assert.match(JSON.stringify(r.rows),/Order summary/)
 assert.doesNotMatch(JSON.stringify(r.rows),/private-data|recipient/)
})
