import {authorized,review,page} from '@/lib/review.ts'
import {cardReview} from '@/lib/card-review.ts'
export async function POST(req:Request){
 const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
 if(!authorized(req.headers.get('x-review-key')||''))return json({error:'Locked'},403)
 try{
  const {op,id,selected}=await req.json()
  if(selected!==page||!['open','read','send','order','watch'].includes(op))return json({},400)
  if(op==='open'||op==='send'||op==='order'){
   const token=process.env.META_PAGE_ACCESS_TOKEN?.trim()
   if(!token)return json({error:'Page connection missing'},503)
   const r=await fetch('https://graph.facebook.com/v21.0/debug_token?input_token='+encodeURIComponent(token),{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(5000)})
   const d=(await r.json()).data
   if(!r.ok||!d?.is_valid||String(d.profile_id)!==page||String(d.app_id)!=='1915474199442920'||!d.scopes?.includes('pages_messaging'))return json({error:'Page identity not verified'},409)
  }
  if(op==='order')return json(await cardReview().create())
  if(op==='watch')return json(await cardReview().read(id))
  return json(await review.action(op==='open'?await review.create():id,op==='send'))
 }catch{return json({error:'Session expired or unavailable. Check Messenger before starting again.'},503)}
}
