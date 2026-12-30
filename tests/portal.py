"""Offline activation and MFA UI simulation. Intercept every network request."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit
import os
root=Path(__file__).resolve().parents[1]/'public'
host='https://staging.morethantechnologyllc.com'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME') or None)
 t=b.new_page()
 t.set_default_timeout(4000)
 calls=[]
 def intercept(route):
  req=route.request
  path=urlsplit(req.url).path
  if req.url.startswith(host+'/'):
   f=root/path.lstrip('/')
   if f.is_file() and root in f.resolve().parents: return route.fulfill(path=str(f))
   return route.abort()
  if path.startswith('/auth/v1/'):
   response={'user':{'factors':[]},'factors':{'id':'fake','totp':{'secret':'dummy'}},'challenge':{'id':'test'},'verify':{'access_token':'verified'}}[path.split('/')[-1]]
  else:
   assert req.headers.get('authorization')=='Bearer verified'
   action=req.post_data_json['action']
   calls.append(action)
   response={'me':{'role':'owner','modules':['Tickets'],'staff':True},'overview':[{'module':'Tickets','total':4,'open_count':2}]}[action]
  route.fulfill(json=response,headers={'Access-Control-Allow-Origin':host})
 t.route('**/*',intercept)
 t.goto(host+'/portal.html#type=invite&access_token=dummy')
 t.fill('[name=password]','example-only-123456')
 assert '#' not in t.url
 t.click('form button')
 t.fill('[name=code]','123456')
 assert not calls
 t.click('form button')
 assert t.inner_text('[data-module=Tickets] strong')=='4'
 assert calls==['me','overview']
 print('Offline invitation, MFA and dashboard simulation passed')
 b.close()
