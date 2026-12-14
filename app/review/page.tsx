'use client'
import {useEffect,useRef,useState} from 'react'
type Session={id:string;question:string;reply:string;received?:number;attempted?:number;state:string;expires:number}
const stamp=(n?:number)=>n?new Date(n).toISOString().slice(11,19)+' UTC':''
export default function Console(){
 const [orders,mode]=useState(true)
 const key=useRef(''),[selected,select]=useState(''),[s,set]=useState<Session>(),[err,error]=useState(''),[busy,wait]=useState(false)
 const lock=useRef(false)
 async function run(op:string){
  if(lock.current)return
  lock.current=true
  if(op!=='read' && op!=='watch')wait(true)
  try{
   const r=await fetch('/api/review',{method:'POST',headers:{'Content-Type':'application/json','x-review-key':key.current},body:JSON.stringify({op,selected,id:s?.id})})
   const data=await r.json()
   if(!r.ok)throw Error(data.error||'Unavailable')
   set(data);error('')
  }catch(e){error((e as Error).message)}
  finally{lock.current=false;wait(false)}
 }
 useEffect(()=>{
  if(!s||err||s.attempted)return
  const timer=setInterval(()=>run(orders?'watch':'read'),1500)
  return ()=>clearInterval(timer)
 },[s,err])
 return <main lang="en">
 <style>{`
 body{margin:0;background:#0b1727;color:#edf6ff;font:16px Arial,sans-serif}
 main{max-width:770px;margin:auto;line-height:1.45}
 header,footer{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
 h1{font-size:25px;letter-spacing:-.7px;margin:0}
 small,b{font-size:12px;letter-spacing:1.1px;color:#7edbcd}
 article{background:#142841;border:1px solid #2a405b;border-radius:16px;padding:18px;margin:16px 0}
 p{overflow-wrap:anywhere;font-size:19px;margin:10px 0}
 button,input,select{font:inherit;padding:12px;border-radius:9px;border:1px solid #385473;max-width:100%;box-sizing:border-box}
 input,select{display:block;width:100%;background:#0d1b2c;color:white;margin:12px 0}
 button{background:#76e3c8;color:#052e2a;font-weight:bold;cursor:pointer}
 button:disabled{opacity:.48;cursor:default}time,footer{color:#bdcde2;font-size:14px}
 [role=alert]{color:#ffc49f}article:last-of-type{border-left:4px solid #76e3c8}
 `}</style>
 <header><h1>Jakk Chatbot</h1><b>MESSENGER / PAGE REPLIES</b></header>
 {!s?<form onSubmit={e=>{e.preventDefault();run(orders?'order':'open')}}><article>
 <p>Use the private code supplied for this review. Open Messenger in a separate tab and send the exact prompt shown after sign-in.</p><label>Reviewer code or administrator key<input type="password" autoComplete="off" required onChange={e=>key.current=e.target.value}/></label>
 <label>Facebook Page<select required value={selected} onChange={e=>select(e.target.value)}><option value="">Select a connected Page</option><option value="467028736654467">XERR Autoteam · 467028736654467</option></select></label>
 <label>Workflow<select value={orders?'order':'manual'} onChange={e=>mode(e.target.value==='order')}><option value="order">Automatic product cards and checkout</option><option value="manual">Single operator reply</option></select></label>
 <button disabled={busy}>Verify Page and start</button></article></form>:<>
 <a href="/review" style={{color:"#84bbff"}}>Start another session</a><header><strong>XERR Autoteam · {selected}</strong><time>Expires {stamp(s.expires)}</time></header>
 {orders?<article><header><b>ORDER ACTIVITY</b><time>Live · latest first</time></header>
 {!(s as any).rows.length&&<><p>Send this from the test account in Messenger</p><p>{s.question}</p></>}
 {(s as any).rows.slice(-6).reverse().map((row:any,i:number)=><div key={i} style={{borderTop:'1px solid #41566d',padding:'8px 0',opacity:i<3?1:.75}}><header><b style={{color:row.side==='Messenger'?'#84bbff':'#76e3c8'}}>{row.side}</b><time>{stamp(row.time)}</time></header><div style={{fontSize:17}}>{row.detail}</div></div>)}
 <footer>Payment details and private links are hidden.</footer></article>:<>
 <article><header><small>{s.received?'01 / RECEIVED FROM MESSENGER':'01 / SEND THIS FROM MESSENGER'}</small><time>{stamp(s.received)}</time></header>
 <p>{s.question}</p>{!s.received&&<button onClick={()=>navigator.clipboard.writeText(s.question).catch(()=>error('Copy the question manually.'))}>Copy question</button>}</article>
 <article><header><small>02 / PAGE REPLY</small><time>{stamp(s.attempted)}</time></header>
 <p>{s.reply}</p>
 <footer><strong>{s.state}</strong><button disabled={busy||s.state!=='Ready'||!!err} onClick={()=>run('send')}>Send reply</button></footer></article>
 <footer>One reply per session. Confirm delivery in Messenger.</footer></>}</>}
 {err&&<p role="alert">{err}</p>}
 </main>
}
