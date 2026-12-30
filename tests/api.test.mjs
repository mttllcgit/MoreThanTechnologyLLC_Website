import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as core from '../supabase/functions/mtt/core.mjs'
const src=readFileSync(new URL('../supabase/functions/mtt/index.ts',import.meta.url),'utf8').split("import Stripe from 'npm:stripe@18.5.0'")[1]
let handler,active=true,session=true,paths=[]
const uid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',org='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',origin='https://test.invalid'
const mock=async(url,opt)=>{
 const path=new URL(url).pathname;paths.push(url)
 if(path.endsWith('/user'))return Response.json({id:uid})
 if(path.endsWith('mtt_session'))return Response.json(session)
 if(path.endsWith('mtt_hit'))return Response.json(1)
 if(path.endsWith('mtt_members'))return Response.json(active?[{uid,org,active,role:'client'}]:[])
 if(path.endsWith('mtt_products'))return Response.json([])
 if(path.endsWith('mtt_records'))return Response.json([])
 if(path.endsWith('mtt_audit'))return Response.json([])
 throw Error('Unmocked endpoint')
}
Function('Deno','fetch',...Object.keys(core),src)({env:{get:k=>({ORIGINS:origin,SUPABASE_URL:'https://fake.invalid'})[k]},serve:f=>handler=f},mock,...Object.values(core))
const call=(action,kind,aal='aal2',from=origin)=>handler(new Request(origin+'/functions/v1/mtt',{method:'POST',headers:{origin:from,Authorization:'Bearer x.'+btoa(JSON.stringify({sub:uid,session_id:uid,role:'authenticated',aal,exp:Date.now()/1000+60}))+'.x'},body:JSON.stringify({action,kind,org:'evil',uid:'evil'})}))
test('mocked gateway rejects single factor, inactive sessions, revoked roles and unapproved origins',async()=>{
 assert.equal((await call('list','Tickets','aal1')).status,400)
 session=false;assert.equal((await call('list','Tickets')).status,400);session=true
 active=false;assert.equal((await call('me')).status,400);active=true
 assert.equal((await call('catalog',null,'aal2','https://bad.invalid')).status,400)
 assert.equal((await call('catalog')).status,200)
 assert.equal((await call('list','Users')).status,400)
 assert.equal((await call('list','Tickets')).status,200)
 assert.ok(paths.at(-1).includes('org=eq.'+org+'&uid=eq.'+uid))
})
