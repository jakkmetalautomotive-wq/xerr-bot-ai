import {createHash, randomBytes} from 'node:crypto'
import {authorized, db, review, page} from '@/lib/review.ts'
import {cardReview} from '@/lib/card-review.ts'

const inviteKey = 'xerr:review:invite'
const digest = (code:string) => createHash('sha256').update(code).digest('hex')
const json = (body:unknown, status=200) =>
  Response.json(body, {status, headers:{'Cache-Control':'private, no-store'}})

export async function POST(req:Request) {
  const key = req.headers.get('x-review-key') || ''
  const admin = authorized(key)
  const locked = () => json({error:'Access denied or expired.'},403)
  try {
    if (!admin && (!/^rev_[a-f0-9]{48}$/.test(key) ||
        (process.env.REVIEW_ADMIN_KEY || '').length < 32 ||
        await db('GET', inviteKey) !== digest(key))) return locked()
    const {op,id,selected} = await req.json()
    if (op === 'issue' || op === 'revoke') {
      if (!admin) return locked()
      if (op === 'revoke') {
        await db('DEL',inviteKey)
        return json({revoked:true})
      }
      const code = 'rev_' + randomBytes(24).toString('hex')
      if (!await db('SET',inviteKey,digest(code),'EX','1209600')) throw Error()
      return json({code})
    }
    if (selected !== page || !['open','read','send','order','watch'].includes(op)) return json({},400)
    const creating = op === 'open' || op === 'order'
    const owner = 'xerr:review:owner:'
    if (!admin && !creating && (!/^[a-f0-9]{24}$/.test(id) ||
        await db('GET',owner+id) !== digest(key))) return locked()
    if (creating || op === 'send') {
      const token=process.env.META_PAGE_ACCESS_TOKEN?.trim()
      if(!token) return json({error:'Page connection missing'},503)
      const result=await fetch('https://graph.facebook.com/v21.0/debug_token?input_token='+encodeURIComponent(token),{
        headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(5000)})
      const data=(await result.json()).data
      if(!result.ok || !data?.is_valid || String(data.profile_id)!==page ||
         String(data.app_id)!=='1915474199442920' || !data.scopes?.includes('pages_messaging'))
        return json({error:'Page identity not verified'},409)
    }
    if (creating) {
      const session = op === 'order' ? await cardReview().create() : await review.action(await review.create())
      if (!admin && !await db('SET',owner+session.id,digest(key),'EX','900')) throw Error()
      return json(session)
    }
    return json(op === 'watch' ? await cardReview().read(id) : await review.action(id,op==='send'))
  } catch {
    return json({error:'Session expired or unavailable. Check Messenger before starting again.'},503)
  }
}
