import {randomBytes,timingSafeEqual} from 'node:crypto'
import {metaPort,type MetaWebhookBody} from './meta.ts'
export const page='467028736654467'
const ttl=600
type DB=(...args:string[])=>Promise<string|null>
export const db:DB=async(...args)=>{
 const url=process.env.KV_REST_API_URL||process.env.UPSTASH_REDIS_REST_URL
 const token=process.env.KV_REST_API_TOKEN||process.env.UPSTASH_REDIS_REST_TOKEN
 if(!url?.startsWith('https://')||!token)throw Error('Storage unavailable')
 const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),cache:'no-store',signal:AbortSignal.timeout(3000)})
 const data=await r.json()
 if(!r.ok||data.error)throw Error('Storage unavailable')
 return data.result
}
export function authorized(value:string){
 const key=process.env.REVIEW_ADMIN_KEY||''
 return key.length>=32 && Buffer.byteLength(value)===Buffer.byteLength(key)&&timingSafeEqual(Buffer.from(value),Buffer.from(key))
}
const prefix='review:xerr:'
const question=(id:string)=>'How many acrylic frames are in one set? XERR-'+id
const answer=(id:string)=>'One set includes two frames, front and rear, plus mounting screws. XERR-'+id
export function reviewStore(store:DB=db, send=async(to:string,text:string)=>metaPort().reply('fb:'+to,[{type:'text',text}])){
 async function create(){
  const id=randomBytes(12).toString('hex')
  if(!await store('SET',prefix+id,String(Date.now()),'EX',String(ttl),'NX'))throw Error()
  return id
 }
 async function capture(body:MetaWebhookBody){
  if(body.object!=='page')return
  for(const entry of body.entry||[]){
   if(entry.id!==page)continue
   for(const m of entry.messaging||[]){
    const t=m.message?.text||'',id=t.match(/XERR-([a-f0-9]{24})$/)?.[1]
    if(!id||t!==question(id)||m.message?.is_echo||m.recipient.id!==page||m.sender.id===page||!/^\d+$/.test(m.sender.id))continue
    const k=prefix+id
    if(!await store('GET',k))continue
    await store('SET',k+':in',JSON.stringify({to:m.sender.id,at:Date.now()}),'EX',String(ttl),'NX')
    entry.messaging=entry.messaging!.filter(item=>item!==m)
   }
  }
 }
 async function action(id:string,submit=false){
  if(!/^[a-f0-9]{24}$/.test(id))throw Error()
  const k=prefix+id,created=Number(await store('GET',k))
  if(!created||Date.now()-created>=ttl*1000)throw Error()
  const incoming=JSON.parse(await store('GET',k+':in')||'null')
  if(submit&&incoming&&await store('SET',k+':lock','1','EX',String(ttl),'NX')){
   let state='Unconfirmed'
   try{await send(incoming.to,answer(id));state='Accepted by Meta'}catch{}
   await store('SET',k+':out',JSON.stringify({state,at:Date.now()}),'EX',String(ttl))
  }
  const out=JSON.parse(await store('GET',k+':out')||'null')
  return {id,page,expires:created+ttl*1000,question:question(id),reply:answer(id),received:incoming?.at,attempted:out?.at,state:out?.state||(await store('GET',k+':lock')?'Sending / check Messenger':incoming?'Ready':'Waiting')}
 }
 return {create,capture,action}
}
export const review=reviewStore()
