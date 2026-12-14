'use client'
import {useState,useRef} from 'react'

export default function Access() {
  const key=useRef<HTMLInputElement>(null)
  const [code,setCode]=useState('')
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  async function change(op:'issue'|'revoke') {
    if (!key.current?.value || busy) return
    if (!confirm('This invalidates the previous reviewer code. Continue?')) return
    setBusy(true)
    setCode('')
    setStatus('')
    try {
      const result=await fetch('/api/review',{method:'POST',headers:{
        'Content-Type':'application/json','x-review-key':key.current.value
      },body:JSON.stringify({op})})
      if (!result.ok) throw Error()
      const data=await result.json()
      setCode(data.code || '')
      setStatus(data.revoked ? 'Access revoked.' : 'Copy the code into the private reviewer access field. It expires in 14 days.')
    } catch {
      setStatus('Change unconfirmed. Check administrator access and try again.')
    } finally {
      if(key.current) key.current.value=''
      setBusy(false)
    }
  }
  return <main lang="en" style={{maxWidth:600,margin:'4rem auto',lineHeight:1.6}}>
    <h1>Jakk Chatbot · Reviewer access</h1>
    <p>Only one reviewer code is active at a time. Replacing it ends access through the old code.</p>
    <label>Administrator key <input type="password" ref={key} autoComplete="off"/></label>
    <p><button disabled={busy} onClick={()=>change('issue')}>Issue 14-day code</button>{' '}
    <button disabled={busy} onClick={()=>change('revoke')}>Revoke access</button></p>
    <p role="status">{status}</p>
    {code && <label>Reviewer code <input type="password" readOnly value={code} onFocus={e=>e.target.select()} style={{width:'100%'}}/></label>}
  </main>
}
