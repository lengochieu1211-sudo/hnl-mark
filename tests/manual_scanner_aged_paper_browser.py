"""Real UI test for suggested reversible dewarp; synthetic ruled aged paper."""
import base64,io,math,os,sys
from pathlib import Path
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
OUT=Path(sys.argv[1]);OUT.mkdir(parents=True,exist_ok=True)
URL=os.environ.get('HNL_TEST_URL','http://127.0.0.1:4173/')
im=Image.new('RGB',(760,820),(73,79,83));d=ImageDraw.Draw(im)
x0,y0,w,h=91,98,578,624
d.rectangle((x0,y0,x0+w,y0+h),fill=(217,199,166))
for v in [.23,.34,.48,.58,.73]:
 pts=[(x0+x,y0+(v+.054*math.sin(math.pi*x/w))*h) for x in range(w+1)]
 d.line(pts,fill=(68,57,47),width=5)
b=io.BytesIO();im.save(b,'PNG');raw=base64.b64encode(b.getvalue()).decode()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('HNL_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
 context=browser.new_context(viewport={'width':393,'height':852},service_workers='block',permissions=['camera'])
 page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(URL,wait_until='domcontentloaded')
 page.evaluate("""async data=>{const s=await import('/src/services/documentScanner.ts');
 const original=new Blob([Uint8Array.from(atob(data),x=>x.charCodeAt(0))],{type:'image/png'});
 await s.putScanFolder({id:'old',name:'Giấy thử',createdAt:1});
 const corners=[{x:.12,y:.12},{x:.88,y:.12},{x:.88,y:.88},{x:.12,y:.88}];
 await s.putScan({id:'old-fold',name:'Giấy cong',folderId:'old',order:0,createdAt:1,original,corners,filter:'color',sharpness:'off',detectionConfidence:'estimated'});}""",raw)
 def record():
  return page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');const p=await s.getScan('old-fold');return {hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await p.original.arrayBuffer()))).join(','),warp:p.warpGrid||null,processed:!!p.processed};}""")
 before=record()
 page.get_by_role('button',name='Đóng camera về trang chính').click()
 page.get_by_role('button',name='Thư viện',exact=True).click()
 page.get_by_role('button',name='Quét tài liệu / CCCD').click()
 page.get_by_role('button',name='Giấy thử',exact=True).click()
 page.get_by_alt_text('Giấy cong',exact=True).click()
 editor=page.locator('[data-hnl-scan-corners="true"]');editor.wait_for()
 fold=editor.locator('[data-hnl-scan-fold-section] > summary');fold.click()
 button=page.get_by_role('button',name='Tự nắn chữ & đường kẻ',exact=True)
 button.scroll_into_view_if_needed()
 page.screenshot(path=str(OUT/'aged-paper-nan-truoc.png'))
 button.click()
 page.get_by_text('Đã đề xuất nắn đường cong.',exact=False).wait_for(timeout=30000)
 assert record()==before, 'draft must not persist automatically'
 page.get_by_label('Số điểm chỉnh nếp gấp').scroll_into_view_if_needed()
 assert page.get_by_label('Số điểm chỉnh nếp gấp').input_value()=='12'
 page.screenshot(path=str(OUT/'aged-paper-nan-de-xuat.png'))
 page.get_by_role('button',name='Làm phẳng & lưu bản scan').click()
 page.get_by_text('Đã làm phẳng ảnh và lưu bản scan; ảnh gốc giữ nguyên.',exact=False).wait_for(timeout=30000)
 after=record();print('Persisted dewarp',{'originalUnchanged':after['hash']==before['hash'],'processed':after['processed'],'points':len(after['warp']['points']) if after['warp'] else 0},flush=True)
 assert after['hash']==before['hash'] and after['processed'] and after['warp'], (before,after)
 assert len(after['warp']['points'])==12
 assert page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');const p=await s.getScan('old-fold');return s.validScanWarp(p.corners,p.warpGrid);}""")
 assert not errors,errors
 page.screenshot(path=str(OUT/'aged-paper-nan-da-luu.png'))
 print('PASS synthetic aged curved rules: real UI draft, 12 points, explicit save, unchanged original SHA.')
 browser.close()
