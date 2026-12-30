// @ts-nocheck
// Public gateway. Only explicitly listed public actions can skip verified identity.
import {check, modules, published, customer, scope, cart, paid, submission} from './core.mjs'
import Stripe from 'npm:stripe@18.5.0'
const env=(k)=>Deno.env.get(k)||''
const base=env('SUPABASE_URL'),key=JSON.parse(env('SUPABASE_SECRET_KEYS')||'{}').default||env('SUPABASE_SERVICE_ROLE_KEY')
const headers={apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json'}
const valid=id=>typeof id==='string'&&/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)
const str=(s,n=180)=>{check(typeof s==='string'&&s.trim()&&s.length<=n,'Check field length');return s.trim()}
async function fetchOK(url,options={}){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000),...options})
 check(r.ok,'Provider unavailable')
 return r
}
async function db(path,body,method=body?'POST':'GET'){
 return (await fetchOK(base+'/rest/v1/'+(path.startsWith('rpc/')?'':'mtt_')+path,{method,headers:{...headers,Prefer:'return=representation'},body:JSON.stringify(body)})).json()
}
const log=(actor,event,subject='')=>db('audit',{actor,event,subject})
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('')
async function limit(name,max){
 check(await db('rpc/mtt_hit',{k:await hash(name+':'+Math.floor(Date.now()/600000))})<=max,'Please try again later')
}
async function auth(req){
 const bearer=req.headers.get('Authorization')||''
 check(bearer.startsWith('Bearer ')&&bearer.length<8200)
 const user=await (await fetchOK(base+'/auth/v1/user',{headers:{apikey:key,Authorization:bearer}})).json()
 const token=JSON.parse(atob(bearer.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')))
 check(valid(user.id)&&token.sub===user.id&&token.aal==='aal2'&&token.role==='authenticated'&&token.exp>Date.now()/1000&&valid(token.session_id),'MFA required')
 check(await db('rpc/mtt_session',{u:user.id,s:token.session_id}),'Sign in again')
 const [u]=await db('members?uid=eq.'+user.id+'&active=is.true')
 check(u&&Object.hasOwn(modules,u.role),'An active invitation is required')
 await limit(user.id,240)
 return u
}
async function notify(row){
 if(!env('RESEND_KEY')||!env('MAIL_FROM')||!env('TEAM_EMAIL'))return false
 const send=(to,subject,text,k)=>fetchOK('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env('RESEND_KEY'),'Content-Type':'application/json','Idempotency-Key':row.id+'-'+k},body:JSON.stringify({from:env('MAIL_FROM'),to:[to],subject,text})})
 await send(env('TEAM_EMAIL'),'MTT · '+row.kind,'Review request '+row.id+' in the staff portal.','team')
 await send(row.data.email,'Your More Than Technology request','We received your request. Your reference is '+row.id+'. Please keep passwords and sensitive records out of email.','receipt')
 return true
}
const providers={
 Stripe:['STRIPE_KEY','STRIPE_WEBHOOK','STORE_URL'],
 Resend:['RESEND_KEY','MAIL_FROM','TEAM_EMAIL'],
 Syncro:['SYNCRO_HOST','SYNCRO_KEY'],Hudu:['HUDU_HOST','HUDU_KEY'],
 PandaDoc:['PANDADOC_KEY'],Cal:['CAL_KEY'],Microsoft:['MS_TOKEN'],QuickBooks:['QBO_TOKEN','QBO_REALM'],
 ThreatDown:['THREATDOWN_URL','THREATDOWN_TOKEN'],TIARA:['TIARA_URL','TIARA_TOKEN']}
const endpoint=(s)=>{const url=new URL(s);check(url.protocol==='https:'&&!url.username&&!url.password);return url.href}
async function probe(name){
 const e=env
 const specs={
 Stripe:['https://api.stripe.com/v1/balance','STRIPE_KEY'],
 Resend:['https://api.resend.com/domains','RESEND_KEY'],
 Syncro:['https://'+e('SYNCRO_HOST')+'/api/v1/tickets?page=1','SYNCRO_KEY'],
 Hudu:['https://'+e('HUDU_HOST')+'/api/v1/companies?page=1','HUDU_KEY','x-api-key',''],
 Cal:['https://api.cal.com/v2/bookings?take=1','CAL_KEY'],
 Microsoft:['https://graph.microsoft.com/v1.0/me','MS_TOKEN'],
 PandaDoc:['https://api.pandadoc.com/public/v1/documents?count=1','PANDADOC_KEY','Authorization','API-Key '],
 QuickBooks:['https://sandbox-quickbooks.api.intuit.com/v3/company/'+e('QBO_REALM')+'/companyinfo/'+e('QBO_REALM'),'QBO_TOKEN'],
 ThreatDown:[e('THREATDOWN_URL'),'THREATDOWN_TOKEN'],TIARA:[e('TIARA_URL'),'TIARA_TOKEN']}
 const [url,k,h='Authorization',prefix='Bearer ']=specs[name]
 const r=await fetchOK(endpoint(url),{headers:{[h]:prefix+env(k),Accept:'application/json',...(name==='Cal'?{'cal-api-version':'2024-08-13'}:{})}})
 check(r.headers.get('content-type')?.includes('json'),'Unexpected provider response')
 await r.body?.cancel()
}
const stripe=()=>{check(env('STRIPE_KEY').startsWith('sk_test_')||env('ALLOW_LIVE')==='yes','Test mode only');return new Stripe(str(env('STRIPE_KEY'),500))}
async function webhook(req,raw){
 const e=await stripe().webhooks.constructEventAsync(raw,req.headers.get('stripe-signature')||'',str(env('STRIPE_WEBHOOK')),undefined,Stripe.createSubtleCryptoProvider())
 if(e.type==='checkout.session.expired'){
  const s=e.data.object
  if(valid(s.metadata?.order))await db('orders?id=eq.'+s.metadata.order+'&stripe_id=eq.'+encodeURIComponent(s.id)+'&status=eq.pending',{status:'expired'},'PATCH')
  return {}
 }
 if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(e.type))return {}
 const s=e.data.object
 if(!valid(s.metadata?.order)||s.payment_status!=='paid')return {}
 const [o]=await db('orders?id=eq.'+s.metadata.order)
 check(paid(o,s))
 await db('orders?id=eq.'+o.id+'&status=eq.pending',{status:'paid',total:s.amount_total},'PATCH')
 return {}
}
async function route(req,b,origin){
 const a=b.action,k=b.kind
 if(a==='catalog')return (await db('products?data->>published=eq.true&order=sku')).map(x=>x.data)
 if(a==='resources')return (await db('records?kind=in.('+published.join(',')+')&data->>status=eq.Published&order=created.desc&limit=80')).map(r=>({kind:r.kind,title:r.data.title,body:r.data.body}))
 if(a==='submit'){
  const row=submission(b)
  check(env('TURNSTILE_SECRET'),'Verification unavailable')
  await limit('mail:'+row.data.email.toLowerCase(),5)
  await limit('ip:'+(req.headers.get('x-forwarded-for')||'').split(',').at(-1),50)
  const verify=await (await fetchOK('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:str(env('TURNSTILE_SECRET')),response:str(b.captcha,2048)})})).json()
  check(verify.success&&verify.action==='inquiry'&&verify.hostname===new URL(origin).hostname,'Verification failed')
  const unique=await hash(JSON.stringify({...row.data,consentAt:null}))
  const saved=await db('rpc/mtt_intake',{k:row.kind,payload:row.data,fp:unique})
  if(saved.duplicate)return {reference:saved.id,sent:false}
  const sent=await notify(saved).catch(()=>false)
  await log(null,sent?'receipt.sent':'receipt.pending',saved.id)
  return {reference:saved.id,sent}
 }
 const u=await auth(req),staff=!customer(u.role),owner=u.role==='owner'
 if(a==='me'){await log(u.uid,'portal.open');return {role:u.role,modules:modules[u.role],staff}}
 if(a==='overview'){
  return db('rpc/mtt_summary',{member_uid:u.uid,kinds:modules[u.role]})
 }
 if(a==='checkout'){
  check(modules[u.role].includes('Orders'))
  check(env('STORE_URL')===origin&&env('STRIPE_WEBHOOK'),'Checkout disabled')
  const c=cart(b.lines,(await db('products')).map(x=>x.data))
  if(c.shipping)check(env('SHIPPING_RATE').startsWith('shr_'),'Shipping is not configured')
  const [o]=await db('orders',{org:u.org,uid:u.uid,items:c.items,subtotal:c.subtotal})
  const s=await stripe().checkout.sessions.create({mode:'payment',metadata:{order:o.id},automatic_tax:{enabled:true},billing_address_collection:'required',
   ...(c.shipping?{shipping_address_collection:{allowed_countries:['US']},shipping_options:[{shipping_rate:env('SHIPPING_RATE')}]}:{}),
   success_url:origin+'/portal.html?return=orders',cancel_url:origin+'/shop.html#cart',
   line_items:c.items.map(i=>({quantity:i.qty,price_data:{currency:'usd',unit_amount:i.cents,product_data:{name:(i.name+' '+i.variant).trim()}}}))},{idempotencyKey:o.id})
  await db('orders?id=eq.'+o.id,{stripe_id:s.id},'PATCH')
  return {url:s.url}
 }
 check(typeof k==='string'&&modules[u.role].includes(k))
 const filter=scope(u,k,!['list','download','decision'].includes(a))
 if(a==='download')check(k==='Documents')
 if(a==='list')await log(u.uid,'view.'+k)
 const prefix='records?kind=eq.'+encodeURIComponent(k)+filter
 if(a==='list'){
  const offset=Number.isInteger(b.offset)&&b.offset>=0?b.offset:0
  const page='&limit=50&offset='+offset
  if(k==='Companies')return db('companies?order=name'+page)
  if(k==='Users')return db('members?order=updated.desc'+page)
  if(k==='Audit')return db('audit?order=created.desc'+page)
  if(k==='Orders')return db('orders?select=id,items,subtotal,total,status,created'+(staff?',org,uid,stripe_id':'')+'&order=created.desc'+filter+page)
  if(k==='Catalog')return db('products?order=sku'+page)
  if(k==='Integrations')return Object.entries(providers).map(([name,fields])=>({name,configured:fields.every(f=>!!env(f))}))
  return db(prefix+'&order=created.desc'+page)
 }
 await log(u.uid,a+'.'+k,valid(b.id)?b.id:'')
 if(k==='Integrations'&&a==='test'){
  check(Object.hasOwn(providers,b.name)&&providers[b.name].every(f=>env(f)))
  await probe(b.name);await log(u.uid,'test.ok',b.name);return {}
 }
 if(k==='Companies'&&a==='company'){
  const [company]=await db('companies',{name:str(b.name,150)})
  return {id:company.id}
 }
 if(k==='Users'&&owner&&a==='member'){
  check(valid(b.id)&&b.id!==u.uid&&valid(b.org)&&Object.hasOwn(modules,b.role)&&b.role!=='owner'&&typeof b.active==='boolean')
  const [old]=await db('members?uid=eq.'+b.id)
  check(old?.role!=='owner')
  const data={org:b.org,role:b.role,active:b.active,updated:new Date().toISOString(),syncro_id:b.syncro?Number(b.syncro):null}
  if(data.syncro_id!==null)check(Number.isSafeInteger(data.syncro_id)&&data.syncro_id>0)
  if(old)await db('members?uid=eq.'+b.id+'&role=neq.owner',data,'PATCH')
  else await db('members',{uid:b.id,...data})
  return {}
 }
 if(k==='Catalog'&&a==='product'){
  check(/^[a-z0-9-]{1,45}$/.test(b.sku)&&Number.isInteger(b.cents)&&b.cents>=0&&b.cents<=99999999)
  const data={sku:b.sku,name:str(b.name,100),category:str(b.category,60),description:str(b.description,450),variants:str(b.variants||'-',250)==='-'?[]:b.variants.split(',').map(x=>str(x,40)),shipping:b.shipping===true,published:b.published===true,cents:b.cents}
  check(!data.cents||env('STORE_URL')&&env('STRIPE_KEY')&&env('STRIPE_WEBHOOK'),'Configure Stripe before pricing')
  if((await db('products?sku=eq.'+b.sku)).length)await db('products?sku=eq.'+b.sku,{data},'PATCH')
  else await db('products',{sku:b.sku,data})
  return {}
 }
 if(k==='Orders'&&a==='fulfill'&&valid(b.id)){
  check((await db('orders?id=eq.'+b.id+'&status=eq.paid',{status:'fulfilled'},'PATCH')).length,'Only paid orders can be fulfilled');return {}
 }
 check(!['Orders','Integrations','Catalog','Companies','Users','Audit'].includes(k))
 if(a==='create'){
  if(!staff)await limit('create:'+u.uid,20)
  const data={title:str(b.title),body:str(b.body,4500),status:'New'}
  const org=staff?b.org||null:u.org, uid=staff?b.uid||null:u.uid
  check(!org||valid(org));if(uid){check(valid(uid)&&valid(org)&&(await db('members?uid=eq.'+uid+'&org=eq.'+org)).length,'Check member and organization')}
  if(k==='Documents'){
   check(staff&&org&&env('SCAN_URL')&&env('SCAN_KEY'),'Private upload requires an organization and scanner')
   const bytes=Uint8Array.from(atob(b.file),c=>c.charCodeAt(0))
   check(bytes.length<=5242880&&new TextDecoder().decode(bytes.slice(0,5))==='%PDF-','PDF only')
   const verdict=await (await fetchOK(endpoint(env('SCAN_URL')),{method:'POST',headers:{Authorization:'Bearer '+env('SCAN_KEY'),'Content-Type':'application/pdf'},body:bytes})).json()
   check(verdict.clean===true,'Scan failed')
   data.path=org+'/'+crypto.randomUUID()+'.pdf'
   await fetchOK(base+'/storage/v1/object/mtt-docs/'+data.path,{method:'POST',headers:{...headers,'Content-Type':'application/pdf'},body:bytes})
  }
  const [saved]=await db('records',{kind:k,org,uid,data});return {id:saved.id}
 }
 check(valid(b.id))
 const [row]=await db(prefix+'&id=eq.'+b.id);check(row)
 if(a==='download'&&k==='Documents'){
  const path=row.data.path;check(path?.startsWith(row.org+'/'))
  const r=await (await fetchOK(base+'/storage/v1/object/sign/mtt-docs/'+path,{method:'POST',headers,body:JSON.stringify({expiresIn:60})})).json()
  return {url:base+'/storage/v1'+r.signedURL+'&download=MTT.pdf'}
 }
 const update=async data=>{check((await db(prefix+'&id=eq.'+b.id+'&updated=eq.'+encodeURIComponent(row.updated),{data,updated:new Date().toISOString()},'PATCH')).length,'Refresh before editing');return {}}
 if(a==='reply'&&['Messages','Tickets'].includes(k)){
  check(row.org && !['Archived','Closed'].includes(row.data.status))
  const replies=row.data.replies||[]
  check(replies.length<100,'Please start a new thread')
  return update({...row.data,replies:[...replies,{by:staff?'MTT':'Client',at:new Date().toISOString(),message:str(b.message,1800)}]})
 }
 if(a==='decision'){
  check(k==='Quotes'&&['billing','manager'].includes(u.role)&&row.org===u.org&&row.data.status==='Waiting'&&row.data.title&&['Approved','Declined'].includes(b.decision)&&b.version===row.updated)
  return update({...row.data,status:b.decision,decidedBy:u.uid,decisionTime:new Date().toISOString()})
 }
 check(staff)
 if(a==='resend'&&row.data.email){check(await notify(row),'Email unavailable');return {}}
 if(a==='sync'&&k==='Tickets'&&row.uid&&!row.data.syncro){
  const [m]=await db('members?active=is.true&uid=eq.'+row.uid+'&org=eq.'+row.org)
  check(m?.syncro_id&&env('SYNCRO_KEY')&&env('SYNCRO_HOST'),'Map a Syncro customer first')
  await update({...row.data,syncro:'Check Syncro before retrying'})
  const result=await (await fetchOK(endpoint('https://'+env('SYNCRO_HOST')+'/api/v1/tickets'),{method:'POST',headers:{Authorization:'Bearer '+env('SYNCRO_KEY'),'Content-Type':'application/json'},body:JSON.stringify({customer_id:m.syncro_id,subject:row.data.title+' ['+row.id+']',comments_attributes:[{subject:'Portal',body:row.data.body,hidden:true}]})})).json()
  check(result.ticket?.id)
  const [fresh]=await db(prefix+'&id=eq.'+b.id);check(fresh)
  await db(prefix+'&id=eq.'+b.id+'&updated=eq.'+encodeURIComponent(fresh.updated),{data:{...fresh.data,syncro:String(result.ticket.id)},updated:new Date().toISOString()},'PATCH');return {}
 }
 if(a==='edit'){
  check(!['Approved','Declined'].includes(row.data.status),'Please issue a new quote')
  check(b.version===row.updated,'Refresh before editing')
  check((published.includes(k)?['Draft','Published','Archived']:['New','In progress','Waiting','Closed','Archived']).includes(b.status))
  return update({...row.data,status:b.status,...(row.data.title?{title:str(b.title),body:str(b.body,4500)}:{})})
 }
 check(false)
}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'', allowed=!!origin&&(env('ORIGINS')||'https://staging.morethantechnologyllc.com').split(',').includes(origin)
 const h={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',...(allowed?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'}:{})}
 if(req.method==='OPTIONS')return new Response(null,{status:allowed?204:403,headers:h})
 try{
  if(req.method==='GET'&&new URL(req.url).pathname.endsWith('/health')){
   const rows=await db('products?select=sku&data->>published=eq.true&limit=1')
   return Response.json({service:'MTT',ok:true,catalog:rows.length>0},{headers:h})
  }
  check(req.method==='POST')
  const hook=new URL(req.url).pathname.endsWith('/stripe')
  check(hook||allowed)
  const size=Number(req.headers.get('content-length'))
  check(size<=7500000)
  const reader=req.body?.getReader();check(reader)
  const decoder=new TextDecoder()
  let raw='',count=0
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   count+=value.length
   if(count>7500000){await reader.cancel();check(false)}
   raw+=decoder.decode(value,{stream:true})
  }
  raw+=decoder.decode()
  const b=hook?{}:JSON.parse(raw)
  check(hook||typeof b.action==='string'&&/^[a-z]{1,15}$/.test(b.action)&&(raw.length<24000||b.action==='create'&&b.kind==='Documents'))
  return Response.json(hook?await webhook(req,raw):await route(req,b,origin),{headers:h})
 }catch(e){
  const message=e.message?.match(/^(Check |Please |Verification |MFA |Sign |Configure |Map |Complete |Only |Private |Refresh |An active |Shipping |Checkout |Request a |Test mode|Scan failed|Provider unavailable|Email unavailable)/)?e.message:'Request denied or service unavailable'
  return Response.json({error:message},{status:400,headers:h})
 }
})
