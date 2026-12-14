// Run after next build in an isolated local process.
const http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const next=require('next')
const key=()=>crypto.randomBytes(32).toString('hex')
Object.assign(process.env,{REVIEW_ADMIN_KEY:key(),META_APP_SECRET:key(),META_PAGE_ACCESS_TOKEN:key(),KV_REST_API_URL:'https://mock.invalid',KV_REST_API_TOKEN:key(),NEXT_TELEMETRY_DISABLED:'1'})
const page='467028736654467',db=new Map(),calls=[],real=global.fetch
global.fetch=async(url,init={})=>{
 const u=new URL(url.url||url)
 if(u.hostname==='127.0.0.1')return real(url,init)
 if(u.hostname==='mock.invalid'){
  const [op,k,v,...args]=JSON.parse(init.body)
  if(op==='DEL')return Response.json({result:Number(db.delete(k))})
  if(op==='GET')return Response.json({result:db.get(k)||null})
  if(args.includes('NX')&&db.has(k))return Response.json({result:null})
  db.set(k,v);return Response.json({result:'OK'})
 }
 if(u.hostname==='graph.facebook.com'&&u.pathname.endsWith('/debug_token'))return Response.json({data:{is_valid:true,app_id:'1915474199442920',profile_id:page,scopes:['pages_messaging']}})
 if(u.hostname==='graph.facebook.com'&&u.pathname.endsWith('/me/messages')){
  calls.push(JSON.parse(init.body));return Response.json({message_id:'mock'})
 }
 throw Error('External transport disabled')
}
;(async()=>{
 const app=next({dev:false,hostname:'127.0.0.1'});await app.prepare()
 const server=http.createServer(app.getRequestHandler())
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const url='http://127.0.0.1:'+server.address().port
 const post=(op,id,auth=process.env.REVIEW_ADMIN_KEY)=>fetch(url+'/api/review',{method:'POST',headers:{'x-review-key':auth,'Content-Type':'application/json'},body:JSON.stringify({op,id,selected:page})})
 try{
  assert.match(await (await fetch(url+'/review')).text(),/Verify Page and start/)
  assert.equal((await post('open','','')).status,403)
  const s=await (await post('open')).json()
  assert.equal(s.state,'Waiting')
  assert.match(await (await fetch(url+'/')).text(),/Reviewer sign-in/)
  const invitation=await (await post('issue')).json()
  const guest=invitation.code
  assert.ok(guest && ![...db.values()].includes(guest))
  assert.equal((await post('issue','',guest)).status,403)
  assert.equal((await post('revoke','',guest)).status,403)
  const session=await (await post('order','',guest)).json()
  assert.equal((await post('watch',session.id,guest)).status,200)
  assert.equal((await post('read',s.id,guest)).status,403)
  const replacement=await (await post('issue')).json()
  assert.equal((await post('watch',session.id,guest)).status,403)
  assert.equal((await post('watch',session.id,replacement.code)).status,403)
  assert.equal((await post('open','',replacement.code)).status,200)
  assert.equal((await post('revoke')).status,200)
  assert.equal((await post('open','',replacement.code)).status,403)
  console.log('PASS issue, scope, order, rotation, revocation')
  const body=JSON.stringify({object:'page',entry:[{id:page,messaging:[{sender:{id:'123456'},recipient:{id:page},message:{text:s.question}}]}]})
  const hook=signature=>fetch(url+'/api/meta-webhook',{method:'POST',body,headers:{'x-hub-signature-256':signature}})
  assert.equal((await hook('invalid')).status,401)
  assert.equal((await hook('sha256='+crypto.createHmac('sha256',process.env.META_APP_SECRET).update(body).digest('hex'))).status,200)
  assert.equal((await (await post('read',s.id)).json()).state,'Ready')
  assert.equal((await (await post('send',s.id)).json()).state,'Accepted by Meta')
  assert.equal(calls.length,1);assert.equal(calls[0].message.text,s.reply)
  console.log('PASS local HTTP: dashboard, access, signed webhook, reply, exact message')
 }finally{server.close();await app.close()}
})().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1)})
