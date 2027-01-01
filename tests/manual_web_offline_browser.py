"""Real Chromium and WebKit (iPhone viewport) production build offline reload.
Uses a disposable synthetic sample; no physical iPhone camera claim."""
import hashlib,io,os,sys,socket,threading,tempfile
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
OUT=Path(sys.argv[1]);OUT.mkdir(parents=True,exist_ok=True)
DIST=Path(__file__).resolve().parents[1]/'studio-ui'/'dist'
assert (DIST/'sw.js').exists()
buf=io.BytesIO();im=Image.new('RGB',(640,480),(23,90,160))
ImageDraw.Draw(im).rectangle((90,80,550,400),fill=(245,245,245));im.save(buf,'PNG')
raw=buf.getvalue();expected=hashlib.sha256(raw).hexdigest()
fixture=OUT/'offline-fixture.png';fixture.write_bytes(raw)
with sync_playwright() as p:
 for name in ('chromium','webkit'):
  # Both engines use a real local server which will be stopped later. This
  # avoids WebKit's CDP-style offline emulation rejecting a navigation before
  # the Service Worker can handle it. No mock or route fulfills requests.
  server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(DIST)))
  port=server.server_port;URL=f'http://127.0.0.1:{port}/'
  thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
  profile=tempfile.TemporaryDirectory(prefix=f'hnl-{name}-offline-')
  kwargs={'viewport':{'width':393,'height':852},'device_scale_factor':3,'has_touch':True,'service_workers':'allow'}
  if name=='chromium':
   ctx=p.chromium.launch_persistent_context(profile.name,executable_path=os.environ.get('HNL_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'],permissions=['camera'],**kwargs)
  else:
   ctx=p.webkit.launch_persistent_context(profile.name,user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',**kwargs)
   ctx.add_init_script('''() => {
     if (!navigator.mediaDevices || !HTMLCanvasElement.prototype.captureStream) return;
     const get=async()=>{const c=document.createElement('canvas');c.width=960;c.height=1280;
       const x=c.getContext('2d');let tick=0;
       const paint=()=>{x.fillStyle='#e52222';x.fillRect(0,0,480,1280);x.fillStyle='#1688ee';x.fillRect(480,0,480,1280);x.fillStyle=tick++%2?'#000':'#fff';x.fillRect(0,0,6,6);};
       paint();const stream=c.captureStream(20);const interval=setInterval(paint,50);
       window.addEventListener('pagehide',()=>{clearInterval(interval);stream.getTracks().forEach(t=>t.stop())},{once:true});
       window.__webkitFixtureStream=stream;return stream;};
     Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:get});
     window.__webkitFixtureAvailable=true;
   }''')
  page=ctx.new_page();errors=[];dialogs=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('dialog',lambda d:(dialogs.append(d.message),d.dismiss()))
  page.on('console',lambda m:print(f'{name} console {m.type}: {m.text}',flush=True) if m.type in ('error','warning') else None)
  page.goto(URL,wait_until='domcontentloaded')
  page.wait_for_function("!!navigator.serviceWorker.controller",timeout=90000)
  # The shell includes every built local asset including OCR; not user media.
  probe=page.evaluate("""async()=>{const c=navigator.serviceWorker.controller;return await new Promise((resolve,reject)=>{const m=new MessageChannel();setTimeout(()=>reject(Error('offline probe timeout')),15000);m.port1.onmessage=e=>resolve(e.data);c.postMessage('HNL_MARK_OFFLINE_STATUS',[m.port2]);});}""")
  assert probe['ready'],probe
  if name=='webkit' and page.evaluate('!!window.__webkitFixtureAvailable'):
   page.wait_for_function("document.querySelector('video').readyState>=2",timeout=20000)
   page.wait_for_function("getComputedStyle(document.querySelector('canvas[data-hnl-compatible-preview]')).visibility==='visible'",timeout=20000)
   c=page.locator('canvas[data-hnl-compatible-preview]')
   px=c.evaluate("c=>{const x=c.getContext('2d'),a=x.getImageData(Math.floor(c.width*.2),Math.floor(c.height*.5),1,1).data,b=x.getImageData(Math.floor(c.width*.8),Math.floor(c.height*.5),1,1).data;return [c.width,c.height,a[0]>a[2]*1.5,b[2]>b[0]*1.5]}")
   assert px[0]>720 and px[0]<=960 and px[1]<=1280 and px[2:]==[True,True],px
   page.screenshot(path=str(OUT/'webkit-iphone-compatible-preview.png'))
   assert page.get_by_label('Khung ngắm camera trực tiếp').evaluate("v=>v.srcObject===window.__webkitFixtureStream")
   print('PASS WebKit iPhone-UA synthetic fixture: compatible preview default, true source raster, original video stream',px,flush=True)
  elif name=='webkit':
   print('WebKit canvas captureStream fixture unavailable in this engine; no live camera verification',flush=True)
  if name=='chromium':
   page.wait_for_function("document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]').readyState>=2")
   assert not page.get_by_role('combobox',name='Ống kính camera sau').is_visible()
   assert page.get_by_label('Khung ngắm camera trực tiếp').evaluate("v=>getComputedStyle(v).filter==='none' && getComputedStyle(v).transform==='none'")
   page.screenshot(path=str(OUT/'web-camera-clean.png'))
   page.get_by_label('Khung ngắm camera trực tiếp').evaluate('v=>v.pause()')
   page.set_viewport_size({'width':852,'height':393})
   page.wait_for_function("(()=>{const v=document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]');return v&&!v.paused&&v.readyState>=2&&v.videoWidth>0})()",timeout=15000)
   page.wait_for_function("!document.querySelector('button[aria-label=\"Chụp ảnh\"]').disabled",timeout=15000)
   page.screenshot(path=str(OUT/'web-camera-landscape-resumed.png'))
   # Retained portrait raster on a landscape viewport, reproduced with a
   # real canvas media stream in Chromium. The video preview and captured
   # pixels use the same center-cover crop, never guess a quarter rotation.
   def synthetic_raster(w,h):
    page.evaluate('''([w,h])=>{const v=document.querySelector('video[aria-label="Khung ngắm camera trực tiếp"]');window.__orientationStream?.getTracks().forEach(t=>t.stop());const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');const paint=()=>{x.fillStyle='#e52222';x.fillRect(0,0,w/2,h);x.fillStyle='#1688ee';x.fillRect(w/2,0,w/2,h);x.fillStyle='#404040';x.fillRect(0,0,4,4);};paint();clearInterval(window.__orientationTimer);window.__orientationTimer=setInterval(paint,50);window.__orientationStream=c.captureStream(20);v.srcObject=window.__orientationStream;return v.play();}''',[w,h])
    page.wait_for_function('''([w,h])=>{const v=document.querySelector('video[aria-label="Khung ngắm camera trực tiếp"]');return v&&v.videoWidth===w&&v.videoHeight===h&&v.readyState>=2}''',arg=[w,h])
   def captured_dimensions():
    return page.evaluate('''async()=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open('hnlmark-studio-media-v1',2);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});const rows=await new Promise((res,rej)=>{const q=db.transaction('media').objectStore('media').getAll();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});db.close();return await Promise.all(rows.filter(r=>r.meta.id.startsWith('cam-')).map(async r=>{const b=r.blob instanceof Blob?r.blob:new Blob([r.blob],{type:r.blobType});const img=await createImageBitmap(b);const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const x=c.getContext('2d');x.drawImage(img,0,0);const a=x.getImageData(Math.floor(c.width*.2),Math.floor(c.height*.5),1,1).data,d=x.getImageData(Math.floor(c.width*.8),Math.floor(c.height*.5),1,1).data;return {w:c.width,h:c.height,leftRed:a[0]>a[2]*1.5,rightBlue:d[2]>d[0]*1.5,edits:r.meta.edits?.enhance??null};}));}''')
   synthetic_raster(480,640)
   assert page.get_by_label('Khung ngắm camera trực tiếp').evaluate("v=>Math.abs(v.clientWidth/v.clientHeight-4/3)<.02")
   page.get_by_role('button',name='Bộ lọc camera').click()
   page.get_by_role('button',name='Chất lượng HD',exact=True).click()
   page.get_by_role('slider',name='Độ nét',exact=True).fill('30')
   page.get_by_text('HD áp dụng khi lưu ảnh; giữ khung ngắm gốc.',exact=True).wait_for()
   # No software canvas overlays the raw web preview even with HD selected.
   assert page.get_by_label('Khung ngắm camera trực tiếp').evaluate("v=>getComputedStyle(v.nextElementSibling).visibility==='hidden'")
   page.get_by_role('button',name='Bộ lọc camera').click()
   # Alternate compositor route on the same live stream, no new camera or
   # software HD downsample; test actual raster and fallback.
   page.get_by_role('button',name='Tùy chỉnh chất lượng ảnh').click()
   page.get_by_label('Chế độ khung ngắm').select_option('compatible')
   page.get_by_role('button',name='Xong',exact=True).click()
   preview=page.locator('canvas[data-hnl-compatible-preview]')
   page.wait_for_function("getComputedStyle(document.querySelector('canvas[data-hnl-compatible-preview]')).visibility==='visible'")
   dims=preview.evaluate('''c=>{const a=c.getContext('2d').getImageData(Math.floor(c.width*.2),Math.floor(c.height*.5),1,1).data,b=c.getContext('2d').getImageData(Math.floor(c.width*.8),Math.floor(c.height*.5),1,1).data;return [c.width,c.height,a[0]>a[2]*1.5,b[2]>b[0]*1.5]}''')
   assert dims==[480,360,True,True],dims
   assert page.get_by_label('Khung ngắm camera trực tiếp').evaluate("v=>v.srcObject===window.__orientationStream")
   page.screenshot(path=str(OUT/'web-camera-compatible-preview.png'))
   page.get_by_label('Khung ngắm camera trực tiếp').evaluate('v=>v.pause()')
   page.wait_for_function("getComputedStyle(document.querySelector('canvas[data-hnl-compatible-preview]')).visibility==='hidden'")
   page.get_by_label('Khung ngắm camera trực tiếp').evaluate('v=>v.play()')
   page.wait_for_function("getComputedStyle(document.querySelector('canvas[data-hnl-compatible-preview]')).visibility==='visible'")
   # Saved image still comes from the original video.
   page.get_by_role('button',name='Chụp ảnh',exact=True).click()
   page.wait_for_function("!document.querySelector('button[aria-label=\"Chụp ảnh\"]').disabled",timeout=30000)
   rows=captured_dimensions();assert len(rows)==1 and rows[0]['w']==480 and rows[0]['h']==360 and rows[0]['leftRed'] and rows[0]['rightBlue'] and rows[0]['edits']['sharpness']==30,rows
   page.screenshot(path=str(OUT/'web-camera-landscape-captured.png'))
   print('PASS chromium portrait raster -> landscape JPEG 480x360, HD edits retained; raw preview',flush=True)

   page.set_viewport_size({'width':393,'height':852})
   page.wait_for_function("(()=>{const v=document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]');return v&&!v.paused&&v.readyState>=2})()",timeout=15000)
   synthetic_raster(640,480)
   assert page.get_by_label('Khung ngắm camera trực tiếp').evaluate("v=>Math.abs(v.clientWidth/v.clientHeight-3/4)<.02")
   page.get_by_role('button',name='Chụp ảnh',exact=True).click()
   page.wait_for_function("!document.querySelector('button[aria-label=\"Chụp ảnh\"]').disabled",timeout=30000)
   rows=captured_dimensions();assert len(rows)==2 and any(r['w']==360 and r['h']==480 and r['leftRed'] and r['rightBlue'] for r in rows),rows
   page.screenshot(path=str(OUT/'web-camera-portrait-captured.png'))
   page.get_by_role('button',name='Tùy chỉnh chất lượng ảnh').click()
   page.get_by_label('Chế độ khung ngắm').select_option('direct')
   page.get_by_role('button',name='Xong',exact=True).click()
   assert preview.evaluate("c=>getComputedStyle(c).visibility==='hidden'")
   assert page.evaluate("localStorage.getItem('hnlmark-web-preview-mode')")=='direct'
   print('PASS alternate drawImage preview accurate pixels, paused fallback, original capture, manual switch',flush=True)
   print('PASS chromium landscape raster -> portrait JPEG 360x480; no sideways pixels',flush=True)
   page.evaluate("()=>{clearInterval(window.__orientationTimer);window.__orientationStream.getTracks().forEach(t=>t.stop())}")

  page.get_by_role('button',name='Đóng camera về trang chính').click()
  nav=lambda label:page.get_by_role('navigation',name='Điều hướng chính').get_by_role('button',name=label,exact=True)
  nav('Thư viện').click()
  # User-visible library initialized and the actual file picker, real file path.
  if name=='webkit':page.get_by_text('Chưa có ảnh hoặc video trong thư viện',exact=True).wait_for(timeout=20000)
  else:page.get_by_text('Thư viện HNL Mark',exact=True).wait_for(timeout=20000)
  with page.expect_file_chooser() as chooser:
   page.get_by_role('button',name='Chọn ảnh / video từ máy',exact=True).click()
  chooser.value.set_files(str(fixture.resolve()))
  try:
   page.get_by_role('button',name='Mở offline-fixture',exact=True).wait_for(timeout=30000)
  except Exception:
   page.screenshot(path=str(OUT/f'{name}-offline-import-failure.png'))
   print(f'{name} import failure: dialogs={dialogs}; errors={errors}; body={page.locator("body").inner_text()[:2500]}',flush=True)
   raise
  def read_sha():
   return page.evaluate("""async()=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open('hnlmark-studio-media-v1',2);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});const rows=await new Promise((res,rej)=>{const q=db.transaction('media').objectStore('media').getAll();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});db.close();const row=rows.find(x=>x.meta.title==='offline-fixture');const bytes=row.blob instanceof Blob?await row.blob.arrayBuffer():row.blob; if((row.blob instanceof Blob?row.blob.type:row.blobType)!=="image/png")throw Error("original MIME lost");return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');}""")
  actual=read_sha();assert actual==expected,(actual,expected)
  print(f'PASS {name}: original committed online; testing reopen with origin server stopped.',flush=True)
  # Shut down the origin itself and check the TCP connection fails before
  # navigating a NEW page, equivalent to reopening the web app offline.
  server.shutdown();server.server_close();thread.join(timeout=3)
  try:
   with socket.create_connection(('127.0.0.1',port),timeout=1):
    raise AssertionError('Origin server unexpectedly still reachable')
  except OSError:pass
  # Keep a blank tab during transition so the browser profile remains alive,
  # but close the prior app document; no existing rendered UI can satisfy it.
  previous=page;page=ctx.new_page();previous.close()
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('console',lambda m:print(f'{name} offline console {m.type}: {m.text}',flush=True) if m.type in ('error','warning') else None)
  page.goto(URL,wait_until='domcontentloaded',timeout=30000)
  page.get_by_role('button',name='Đóng camera về trang chính').click()
  nav('Thư viện').click()
  page.get_by_role('button',name='Mở offline-fixture',exact=True).wait_for(timeout=30000)
  actual=read_sha();assert actual==expected,(actual,expected)
  page.wait_for_function("Array.from(document.images).some(i=>i.alt==='offline-fixture'&&i.naturalWidth===640)",timeout=15000)
  page.screenshot(path=str(OUT/f'{name}-offline-library.png'))
  nav('Xuất').click()
  page.get_by_role('button',name='Lưu / Chia sẻ',exact=True).click()
  sheet=page.get_by_role('dialog',name='Lưu và chia sẻ',exact=True);sheet.wait_for()
  if name=='chromium':
   # Synthetic OS share endpoint; verify fresh user gesture and prepared bytes.
   page.evaluate("""()=>{window.__shareProbe=null;Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.__shareProbe={active:navigator.userActivation.isActive,type:data.files[0].type,size:data.files[0].size};}})}""")
  sheet.get_by_role('button',name='Lưu ảnh / video có dấu vào máy',exact=True).click()
  ready=sheet.get_by_label('Ảnh đã chuẩn bị');ready.wait_for(timeout=30000)
  page.screenshot(path=str(OUT/f'{name}-prepared-save.png'))
  if name=='chromium':
   assert page.evaluate('window.__shareProbe===null')
   ready.get_by_role('button',name='Lưu vào Ảnh / Chia sẻ',exact=True).click()
   result=page.evaluate('window.__shareProbe')
   assert result and result['active'] and result['type']=='image/jpeg' and result['size']>0,result
  with page.expect_download(timeout=30000) as event:
   ready.get_by_role('button',name='Tải tệp xuống',exact=True).click()
  downloaded=OUT/f'{name}-offline-export.jpg';event.value.save_as(downloaded)
  with Image.open(downloaded) as saved:assert saved.format=='JPEG' and saved.size==(640,480),saved.size
  assert read_sha()==expected,'export changed original bytes'
  sheet.get_by_role('button',name='Đóng',exact=True).click()
  nav('Cài dấu').click()
  info=page.locator('summary').filter(has_text='Thông tin ứng dụng');info.click()
  page.locator('[data-hnl-offline-ready="true"]').wait_for(timeout=20000)
  page.screenshot(path=str(OUT/f'{name}-offline-settings.png'))
  assert not errors,errors
  print(f'PASS {name}: exact cached shell, offline reload, original image SHA preserved, visible status (synthetic viewport).',flush=True)
  ctx.close();profile.cleanup()
