from playwright.sync_api import sync_playwright
from pathlib import Path
import os
root=Path(__file__).resolve().parents[1]/'public'
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('CHROME') or None,args=['--disable-dev-shm-usage'])
 for width in [1440,390]:
  t=browser.new_page(viewport={'width':width,'height':910})
  errors=[]
  t.on('pageerror',lambda e:errors.append(str(e)))
  def serve(route):
   name=route.request.url.split('?')[0].split('test.local/')[-1]
   file=root/name
   if file.is_file() and root in file.resolve().parents:route.fulfill(path=str(file))
   else:route.abort()
  t.route('**/*',serve)
  for f in sorted(root.glob('*.html')):
   t.goto('https://test.local/'+f.name,wait_until='networkidle')
   if not t.evaluate('document.documentElement.scrollWidth<=innerWidth && Array.from(document.images).every(x=>x.naturalWidth>0)'):errors.append(f.name)
   if f.stem in ['shop','index']:t.screenshot(path=f'/tmp/{f.stem}{width}.png')
  t.goto('https://test.local/shop.html')
  t.locator('[data-add="cap"]').click(timeout=3500)
  t.locator('[data-qty]').fill('3');t.locator('[data-qty]').press('Tab')
  t.get_by_text('Request a quote →').click()
  t.wait_for_selector('textarea',timeout=3000)
  assert '3 × MTT embroidered cap' in t.locator('textarea').input_value()
  print(width,errors,flush=True)
  assert not errors
  t.close()
