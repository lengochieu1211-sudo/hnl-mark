"""Actual local WASM OCR + browser UI, using only synthetic documents."""
import base64, hashlib, os, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright
from scanner_orientation_fixtures import make_fixtures
OUT=Path(sys.argv[1]);OUT.mkdir(parents=True,exist_ok=True)
FIX=OUT/'orientation-fixtures';make_fixtures(FIX)
URL=os.environ.get('HNL_TEST_URL','http://127.0.0.1:4173/')
def enc(p):return base64.b64encode(p.read_bytes()).decode()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('HNL_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage'])
    context=browser.new_context(viewport={'width':390,'height':844},service_workers='block')
    external=[]; local_ocr=[]
    def routing(route):
        url=route.request.url
        if url.startswith(URL) or url.startswith(('data:','blob:')):
            route.continue_()
        else:
            external.append(url);route.abort()
    context.route('**/*',routing)
    context.on('request',lambda req:local_ocr.append(req.url) if '/ocr/' in req.url else None)
    page=context.new_page()
    page.goto(URL,wait_until='domcontentloaded')
    # Actual four-angle recognition. Each fixture is independent and Browser
    # creates the same worker, model, canvas transform and score as the app.
    cases=[('id',0),('id',90),('id',180),('id',270),('licence',90),('licence',180),('document',270),('document',180),('blank',None),('blurred',None)]
    for kind,angle in ([] if os.environ.get('HNL_ORIENTATION_UI_ONLY') else cases):
        filename=f'{kind}-{angle}.png' if angle is not None else f'{kind}.png'
        t=time.monotonic()
        result=page.evaluate("""async b64=>{
          const service=await import('/src/services/scannerTextOrientation.ts');
          const blob=new Blob([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))],{type:'image/png'});
          return await service.detectScannerTextOrientation(blob);
        }""",enc(FIX/filename))
        print(f'{filename}: {result} ({time.monotonic()-t:.1f}s)',flush=True)
        assert (result['reliable'] and result['turn']==(-angle)%360) if angle is not None else (not result['reliable'] and result['reason']=='uncertain'), result
    if not os.environ.get('HNL_ORIENTATION_UI_ONLY'):
        assert any('vie.traineddata.gz' in u for u in local_ocr),local_ocr
        assert any('eng.traineddata.gz' in u for u in local_ocr),local_ocr
        assert any('wasm.js' in u for u in local_ocr),local_ocr
    # Seed an existing unmodified, upside-down page and exercise actual controls.
    page.evaluate("""async b64=>{
      const scan=await import('/src/services/documentScanner.ts');
      const original=new Blob([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))],{type:'image/png'});
      const corners=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
      const processed=await scan.flattenDocument(original,corners,'color',undefined,{sharpness:'off'});
      await scan.putScan({id:'synthetic-rotated',name:'Synthetic rotated licence',folderId:'',order:1,createdAt:1,original,processed,corners,filter:'color',sharpness:'off',detectionConfidence:'estimated'});
    }""",enc(FIX/'licence-180.png'))
    page.get_by_role('button',name='Đóng camera về trang chính').click()
    page.get_by_role('button',name='Thư viện',exact=True).click()
    page.get_by_role('button',name='Quét tài liệu / CCCD').click()
    page.get_by_role('checkbox',name='Tự xoay theo chữ',exact=True).wait_for()
    assert page.get_by_role('checkbox',name='Tự xoay theo chữ',exact=True).is_checked()
    page.get_by_alt_text('Synthetic rotated licence',exact=True).click()
    page.get_by_text('Xoay / lật ảnh',exact=True).click()
    page.get_by_role('button',name='Tự xoay theo chữ',exact=True).click()
    page.get_by_text('Đã xoay theo chữ 180°.',exact=False).wait_for(timeout=60000)
    page.get_by_role('button',name='Làm phẳng & lưu bản scan',exact=True).click()
    page.get_by_text('Đã làm phẳng ảnh và lưu bản scan; ảnh gốc giữ nguyên.',exact=True).wait_for(timeout=30000)
    record=page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');const p=await s.getScan('synthetic-rotated');const digest=await crypto.subtle.digest('SHA-256',await p.original.arrayBuffer());const b=await createImageBitmap(p.processed);const dims=[b.width,b.height];b.close();return {sha:Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join(''),dims,ops:p.transformOps}}""")
    assert record['sha']==hashlib.sha256((FIX/'licence-180.png').read_bytes()).hexdigest()
    print('MANUAL SAVE',record,flush=True)
    assert record['dims'][0]>record['dims'][1] and record['ops']==['cw','cw'],record
    upright=page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');const o=await import('/src/services/scannerTextOrientation.ts');return o.detectScannerTextOrientation((await s.getScan('synthetic-rotated')).processed)}""")
    assert upright['reliable'] and upright['turn']==0,upright
    page.screenshot(path=str(OUT/'orientation-manual-ui.png'))
    print('PASS manual actual UI, persisted rotation, original SHA256 unchanged',flush=True)
    # Normal new import; wait for the atomic auto-processing record to be saved.
    page.get_by_role('button',name='Đóng chỉnh góc').click()
    page.locator('input[type=file][multiple][accept="image/*"]').set_input_files(str(FIX/'photograph.jpg'))
    deadline=time.monotonic()+90
    while time.monotonic()<deadline:
        if page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');const p=(await s.listScans()).find(x=>x.name==='photograph');return !!p&&!p.autoProcessPending}"""):
            break
        page.wait_for_timeout(250)
    else: raise AssertionError('Automatic import did not finish')
    record=page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');const p=(await s.listScans()).find(x=>x.name==='photograph');const digest=await crypto.subtle.digest('SHA-256',await p.original.arrayBuffer());return {sha:Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join(''),processed:!!p.processed,ops:p.transformOps,autoTextRotate:p.autoTextRotate}}""")
    print('AUTO IMPORT',record,flush=True)
    assert record['processed'] and record['ops']==['cw','cw'] and record['autoTextRotate']
    assert record['sha']==hashlib.sha256((FIX/'photograph.jpg').read_bytes()).hexdigest()
    upright=page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');const o=await import('/src/services/scannerTextOrientation.ts');return o.detectScannerTextOrientation((await s.listScans()).find(x=>x.name==='photograph').processed)}""")
    assert upright['reliable'] and upright['turn']==0,upright
    page.screenshot(path=str(OUT/'orientation-automatic-ui.png'))
    # User can turn off and retain preference across reload.
    page.get_by_role('checkbox',name='Tự xoay theo chữ',exact=True).uncheck()
    assert page.evaluate("localStorage.getItem('hnlmark.scan.auto-text-orientation')")=='off'
    assert not external,external
    print('PASS import automatic orientation, immutable original, toggle preference, all external requests blocked',flush=True)
    browser.close()
