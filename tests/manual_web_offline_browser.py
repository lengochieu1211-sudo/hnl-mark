"""Real Chromium and WebKit (iPhone viewport) production build offline reload.
Uses a disposable synthetic sample; no physical iPhone camera claim."""
import hashlib,io,os,sys
from pathlib import Path
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
OUT=Path(sys.argv[1]);OUT.mkdir(parents=True,exist_ok=True)
URL='http://127.0.0.1:4174/'
buf=io.BytesIO();im=Image.new('RGB',(640,480),(23,90,160))
ImageDraw.Draw(im).rectangle((90,80,550,400),fill=(245,245,245));im.save(buf,'PNG')
raw=buf.getvalue();expected=hashlib.sha256(raw).hexdigest()
with sync_playwright() as p:
 for name in ('chromium','webkit'):
  browser=getattr(p,name).launch(**({'executable_path':os.environ.get('HNL_CHROMIUM') or None,'args':['--no-sandbox','--disable-dev-shm-usage','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']} if name=='chromium' else {}))
  ctx=browser.new_context(viewport={'width':393,'height':852},device_scale_factor=3,has_touch=True,service_workers='allow',**({'permissions':['camera']} if name=='chromium' else {}))
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(URL,wait_until='domcontentloaded')
  page.wait_for_function("!!navigator.serviceWorker.controller",timeout=90000)
  # The shell includes every built local asset including OCR; not user media.
  probe=page.evaluate("""async()=>{const c=navigator.serviceWorker.controller;return await new Promise((resolve,reject)=>{const m=new MessageChannel();setTimeout(()=>reject(Error('offline probe timeout')),5000);m.port1.onmessage=e=>resolve(e.data);c.postMessage('HNL_MARK_OFFLINE_STATUS',[m.port2]);});}""")
  assert probe['ready'],probe
  if name=='chromium':
   page.wait_for_function("document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]').readyState>=2")
   assert not page.get_by_role('combobox',name='Ống kính camera sau').is_visible()
   assert page.get_by_label('Khung ngắm camera trực tiếp').evaluate("v=>getComputedStyle(v).filter==='none' && getComputedStyle(v).transform==='none'")
   page.screenshot(path=str(OUT/'web-camera-clean.png'))
  page.get_by_role('button',name='Đóng camera về trang chính').click()
  nav=lambda label:page.get_by_role('navigation',name='Điều hướng chính').get_by_role('button',name=label,exact=True)
  page.locator('#hnl-studio-picker').set_input_files({'name':'offline-fixture.png','mimeType':'image/png','buffer':raw})
  page.get_by_role('button',name='Mở offline-fixture',exact=True).wait_for(timeout=30000)
  # No network after initial install. Reload with same origin, new document.
  ctx.set_offline(True);page.reload(wait_until='domcontentloaded',timeout=30000)
  page.get_by_role('button',name='Đóng camera về trang chính').click()
  nav('Thư viện').click()
  page.get_by_role('button',name='Mở offline-fixture',exact=True).wait_for(timeout=30000)
  actual=page.evaluate("""async()=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open('hnlmark-studio-media-v1',2);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});const rows=await new Promise((res,rej)=>{const q=db.transaction('media').objectStore('media').getAll();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});db.close();const row=rows.find(x=>x.meta.title==='offline-fixture');const bytes=await row.blob.arrayBuffer();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');}""")
  assert actual==expected,(actual,expected)
  page.screenshot(path=str(OUT/f'{name}-offline-library.png'))
  nav('Cài dấu').click()
  info=page.locator('summary').filter(has_text='Thông tin ứng dụng');info.click()
  page.locator('[data-hnl-offline-ready="true"]').wait_for(timeout=10000)
  page.screenshot(path=str(OUT/f'{name}-offline-settings.png'))
  assert not errors,errors
  print(f'PASS {name}: exact cached shell, offline reload, original image SHA preserved, visible status (synthetic viewport).',flush=True)
  browser.close()
