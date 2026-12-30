export const modules={
 sales:['Leads','Assessments','Quotes','Appointments','Projects','Training','Surveys','Recruitment','Feedback','Newsletter','Messages'],
 tech:['Tickets','Projects','Assets','Agreements','Reports','Security','Backups','Documents','Messages'],
 finance:['Invoices','Orders','Quotes','Agreements','Documents','Messages'],
 editor:['Articles','Testimonials','Portfolio','Pages','Newsletter','Feedback'],
 client:['Tickets','Projects','Assets','Reports','Documents','Messages','Orders','Appointments'],
 billing:['Invoices','Orders','Quotes','Agreements','Documents','Messages']
}
export const published=['Articles','Testimonials','Portfolio','Pages']
export const all=[...new Set([...Object.values(modules).flat(),'Catalog','Companies','Users','Integrations','Audit'])]
modules.owner=all;modules.admin=all.filter(x=>x!=='Users');modules.auditor=all.filter(x=>!['Users','Integrations'].includes(x))
modules.manager=[...new Set([...modules.client,...modules.billing,'Security','Backups'])]
export const customer=r=>['client','manager','billing'].includes(r)
export function check(ok,msg='Access denied'){if(!ok)throw new Error(msg)}
export function scope(u,kind,write=false){
 check(u?.active && modules[u.role]?.includes(kind) && (!write||u.role!=='auditor'))
 if(customer(u.role)){
  if(write)check(['Tickets','Messages','Appointments'].includes(kind))
  return '&org=eq.'+u.org+(u.role==='client'?'&uid=eq.'+u.uid:'')
 }
 return ''
}
export function cart(lines,products){
 check(Array.isArray(lines)&&lines.length&&lines.length<=30,'Check cart')
 let subtotal=0,shipping=false
 const seen=new Set()
 const items=lines.map(l=>{
 const p=products.find(x=>x.sku===l.sku&&x.published)
 check(p&&Number.isInteger(l.qty)&&l.qty>0&&l.qty<=99&&(p.variants.length?p.variants.includes(l.variant):!l.variant)&&!seen.has(l.sku+':'+l.variant),'Check selection')
 seen.add(l.sku+':'+l.variant)
 check(Number.isInteger(p.cents)&&p.cents>0,'Request a quote for these items')
 subtotal+=p.cents*l.qty;shipping ||= p.shipping
 return {sku:p.sku,name:p.name,variant:l.variant||'',qty:l.qty,cents:p.cents}
 })
 check(subtotal>=50&&subtotal<=99999999,'Check total')
 return {items,subtotal,shipping}
}
export function paid(order,s){
 return !!order&&s.payment_status==='paid'&&s.mode==='payment'&&s.currency==='usd'&&s.amount_subtotal===order.subtotal&&s.amount_total>=order.subtotal&&s.id===order.stripe_id&&s.metadata?.order===order.id
}
export const forms={contact:'Leads',assessment:'Assessments',quote:'Quotes',appointment:'Appointments',managed:'Leads',security:'Assessments',web:'Projects',cctv:'Surveys',integration:'Projects',comfort:'Projects',training:'Training',feedback:'Feedback',testimonial:'Feedback',jobs:'Recruitment',newsletter:'Newsletter',store:'Quotes'}
export function submission(b){
 check(Object.hasOwn(forms,b.form)&&!b.website&&b.consent===true&&typeof b.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)&&b.email.length<=200,'Check contact information')
 const data={form:b.form,email:b.email,status:'New'}
 for(const k of ['name','company','phone','topic','details','extra']){
 const val=b[k]??''
 check(typeof val==='string'&&val.length<=(k==='details'?3500:250)&&!/[\x00-\x08]/.test(val),'Check field length')
 data[k]=val.trim()
 }
 check(data.name&&(!['store','quote'].includes(b.form)||data.details),'Complete required fields')
 return {kind:forms[b.form],data:{...data,consentAt:new Date().toISOString()}}
}
