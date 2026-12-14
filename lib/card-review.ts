import {db,page} from './review.ts'
import {metaPort,toLineEvents,type MetaWebhookBody} from './meta.ts'
import {memoryStore} from './state.ts'
import {handleEvent,type BotDeps} from './bot.ts'
import {randomBytes} from 'node:crypto'
const ttl=900
const start='สั่งซื้อ XERR-'
const prefix='xerr:walk:'
type Row={time:number,side:string,detail:string}
export function cardReview(store=db,transport:typeof fetch=fetch){
 const save=(k:string,v:unknown)=>store('SET',k,JSON.stringify(v),'EX',String(ttl))
 async function create(){
  const id=randomBytes(12).toString('hex')
  await save(prefix+id,Date.now()+ttl*1000)
  return read(id)
 }
 async function read(id:string){
  if(!/^[a-f0-9]{24}$/.test(id))throw Error()
  const expires=Number(await store('GET',prefix+id))
  if(!expires||expires<Date.now())throw Error()
  const rows:Row[]=JSON.parse(await store('GET',prefix+id+':rows')||'[]')
  return {id,page,expires,question:start+id,rows,state:'Orders'}
 }
 async function processOne(body:MetaWebhookBody,deps:BotDeps){
  const entry=body.entry![0],m=entry.messaging![0],to=m.sender.id
  const payload=m.postback?.payload||m.message?.quick_reply?.payload||''
  const match=payload.match(/^XC:([a-f0-9]{24}):(\d+):(\d+)$/)
  const id=match?.[1]||m.message?.text?.match(/^สั่งซื้อ XERR-([a-f0-9]{24})$/)?.[1]
  if(!id||!/^\d+$/.test(to)||m.recipient.id!==page||to===page||m.message?.is_echo)return
  const k=prefix+id,step=Number(match?.[2]||0)
  if(step>7||step<0)return
  const {rows}=await read(id)
  let action='สั่งซื้อ'
  if(match){
   if((await store('GET',k+':owner'))!==to)return
   const choices=JSON.parse(await store('GET',k+':choices:'+step)||'[]')
   const choice=choices[Number(match[3])]
   if(!choice)return
   action=choice.label
   if(m.postback)m.postback.payload=choice.payload
   else m.message!.quick_reply!.payload=choice.payload
  }else{
   if(!await store('SET',k+':owner',to,'NX','EX',String(ttl)))return
   m.message!.text=action
  }
  if(!await store('SET',k+':once:'+step,'1','EX',String(ttl),'NX'))return
  const event=toLineEvents(body)[0]
  if(event?.kind!=='line')return
  async function log(side:string,detail:string){
   rows.push({time:Date.now(),side,detail})
   await save(k+':rows',rows.slice(-24))
  }
  await log('Messenger',action)
  const choices:{label:string,payload:string}[]=[]
  const wrapped:typeof fetch=async(url,opts)=>{
   if(opts?.method!=='POST')return transport(url,opts)
   const data=JSON.parse(String(opts.body))
   if(data.recipient.id!==to)throw Error()
   const msg=data.message
   if(!msg)return transport(url,opts)
   const cards=msg.attachment?.payload?.elements
   const labels:string[]=[]
   for(const b of [...(cards||[]).flatMap((c:any)=>c.buttons||[]),...(msg.quick_replies||[])]){
    if(!b.payload?.startsWith('TX:เลือกแบบที่ ')&&!b.payload?.startsWith('PB:'))continue
    const label=b.payload.startsWith('TX:')?b.payload.slice(3).split(' (')[0]:b.title
    labels.push(label.replace(/^เลือกแบบที่ \d+: /,''))
    choices.push({label,payload:b.payload})
    b.payload='XC:'+id+':'+(step+1)+':'+(choices.length-1)
   }
   if(labels.length)await save(k+':choices:'+(step+1),choices)
   const total=msg.text?.match(/ยอดชำระ\s+([\d,]+)\.-/)?.[1]
   const detail=cards?'Cards ('+cards.length+') · '+labels.join(' / '):total?'Order summary · THB '+total+' · Payment instructions':labels.length?'Options · '+labels.join(' / '):msg.attachment?.type==='template'?'Action button · '+(msg.attachment.payload.buttons?.[0]?.title||'Checkout'):msg.attachment?'Image':'Text reply'
   const res=await transport(url,{...opts,body:JSON.stringify(data)})
   await log(res.ok?'API accepted':'Send failed',detail)
   return res
  }
  try{
   await handleEvent(event.event,{...deps,line:metaPort(undefined,wrapped),state:memoryStore(),reviewPromo:false,adminUserId:undefined,logOrder:async()=>false})
  }catch{await log('Check session','Response incomplete')}
 }
 async function extract(body:MetaWebhookBody,deps:BotDeps){
  const tasks:Promise<void>[]=[]
  if(body.object==='page')for(const entry of body.entry||[]){
   if(entry.id!==page)continue
   for(const m of entry.messaging||[]){
    if(m.message?.is_echo)continue
    if(!/^สั่งซื้อ XERR-[a-f0-9]{24}$/.test(m.message?.text||'')&&!(m.postback?.payload||m.message?.quick_reply?.payload||'').startsWith('XC:'))continue
    entry.messaging=entry.messaging!.filter(i=>i!==m)
    tasks.push(processOne({object:'page',entry:[{id:page,messaging:[m]}]},deps).catch(()=>{}))
   }
  }
  await Promise.all(tasks)
 }
 return {create,read,extract}
}
