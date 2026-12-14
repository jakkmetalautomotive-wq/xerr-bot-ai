import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {reviewStore,authorized,page} from '../lib/review.ts'
import {metaPort,toLineEvents} from '../lib/meta.ts'
function setup(fail=false){
 const calls:any[]=[]
 const store=new Map<string,string>()
 const port=metaPort('test-only',async(_,init)=>{
  calls.push(JSON.parse(String(init?.body)))
  return new Response('{}',{status:fail?400:200})
 })
 const service=reviewStore(async(op,k,v,...rest)=>{
  if(op==='GET')return store.get(k)||null
  assert.ok(rest.includes('EX'))
  if(rest.includes('NX')&&store.has(k))return null
  store.set(k,v);return 'OK'
 },(id,text)=>port.reply('fb:'+id,[{type:'text',text}]))
 return {calls,service}
}
function input(text:string,id=page,from='123456789'){
 return {object:'page',entry:[{id,messaging:[{sender:{id:from},recipient:{id},message:{text}}]}]}
}
test('admin only',()=>{
 delete process.env.REVIEW_ADMIN_KEY
 assert.equal(authorized(''),false)
 process.env.REVIEW_ADMIN_KEY=randomBytes(32).toString('hex')
 assert.equal(authorized('wrong'),false)
 assert.equal(authorized(process.env.REVIEW_ADMIN_KEY),true)
})
test('real adapter with mock transport: exact match, isolated recipient and single send',async()=>{
 const {service,calls}=setup()
 const id=await service.create(),q=(await service.action(id)).question
 for(const b of [input(q,'123'),input(q+'!'),input('other'),{...input(q),object:'instagram'}]){
  await service.capture(b);assert.equal(toLineEvents(b).length,1)
 }
 assert.equal((await service.action(id,true)).state,'Waiting')
 const b=input(q);b.entry[0].messaging.push(input('unrelated').entry[0].messaging[0])
 await service.capture(b);assert.equal(toLineEvents(b).length,1)
 await service.capture(input(q,page,'56789'))
 assert.equal((await service.action(id)).state,'Ready')
 await Promise.all([service.action(id,true),service.action(id,true)])
 const result=await service.action(id)
 assert.equal(calls.length,1);assert.equal(calls[0].recipient.id,'123456789')
 assert.equal(calls[0].message.text,result.reply)
 assert.equal(result.state,'Accepted by Meta')
 assert.ok(!JSON.stringify(result).includes('123456789'))
 await assert.rejects(service.action('invalid'))
})
test('no retry after failed send',async()=>{
 const {service,calls}=setup(true),id=await service.create()
 await service.capture(input((await service.action(id)).question))
 await service.action(id,true)
 assert.equal((await service.action(id,true)).state,'Unconfirmed')
 assert.equal(calls.length,1)
})
