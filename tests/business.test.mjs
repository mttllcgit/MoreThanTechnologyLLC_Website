import test from 'node:test'
import assert from 'node:assert/strict'
import {scope,cart,paid,submission,forms,modules} from '../supabase/functions/mtt/core.mjs'
import {readFileSync} from 'node:fs'
const products=JSON.parse(readFileSync(new URL('../public/catalog.json',import.meta.url)))
const client={role:'client',org:'alpha',uid:'1',active:true}
test('tenant and user restrictions',()=>{
 assert.equal(scope(client,'Tickets'),'&org=eq.alpha&uid=eq.1')
 assert.equal(scope({...client,role:'manager'},'Tickets'),'&org=eq.alpha')
 for(const k of ['Catalog','Users','Integrations','Security','Invoices','Audit'])assert.throws(()=>scope(client,k))
 assert.throws(()=>scope({...client,active:false},'Tickets'))
 assert.throws(()=>scope(client,'Documents',true))
 assert.throws(()=>scope({...client,role:'auditor'},'Catalog',true))
 assert.throws(()=>scope({...client,role:'finance'},'Tickets'))
 assert.throws(()=>scope({...client,role:'admin'},'Users',true))
})
test('public requests cannot assign org, role, status or metadata',()=>{
 for(const form of Object.keys(forms)){
 const b={email:'user@example.com',name:'Test',consent:true,details:'text',form,org:'fake',role:'owner',status:'Published'}
 const r=submission(b)
 assert.equal(r.data.status,'New');assert.ok(!r.org&&!r.data.role)
 assert.throws(()=>submission({...b,consent:false}));assert.throws(()=>submission({...b,email:'bad'}));assert.throws(()=>submission({...b,website:'bot'}))
 }
 assert.throws(()=>submission({form:'__proto__'}))
})
const p={...products[0],cents:3400},l={sku:p.sku,qty:2,variant:p.variants[0],cents:1}
test('price comes from database and variants are validated',()=>{
 assert.equal(cart([l],[p]).subtotal,6800)
 for(const lines of [[],[l,l],[{...l,qty:0}],[{...l,qty:0.9}],[{...l,qty:100}],[{...l,variant:'fake'}]])assert.throws(()=>cart(lines,[p]))
 assert.throws(()=>cart([l],[{...p,published:false}]))
 assert.throws(()=>cart([l],products))
})
test('payment must match stored checkout session',()=>{
 const order={id:'abc',subtotal:6800,stripe_id:'cs'},s={metadata:{order:'abc'},id:'cs',mode:'payment',payment_status:'paid',currency:'usd',amount_subtotal:6800,amount_total:7300}
 assert.ok(paid(order,s))
 for(const bad of [{currency:'gbp'},{id:'other'},{metadata:{}},{payment_status:'unpaid'},{amount_subtotal:1}])assert.ok(!paid(order,{...s,...bad}))
})
test('catalog has unique SKUs and eight categories',()=>{
 assert.equal(new Set(products.map(p=>p.sku)).size,products.length)
 assert.equal(new Set(products.map(p=>p.category)).size,8)
})
