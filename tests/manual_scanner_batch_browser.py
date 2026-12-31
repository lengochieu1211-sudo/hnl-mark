"""Actual UI + local OCR + IndexedDB batch safety (synthetic docs only)."""
import base64, hashlib, os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from scanner_orientation_fixtures import make_fixtures
from scanner_typography_assertions import assert_scan_typography
from disclosure_ui_assertions import assert_disclosure,toggle_disclosure

OUT=Path(sys.argv[1]);OUT.mkdir(parents=True,exist_ok=True)
FIX=OUT/'batch-fixtures';make_fixtures(FIX)
URL=os.environ.get('HNL_TEST_URL','http://127.0.0.1:4173/')
fixtures=[('side','id-90.png','A'),('upside','licence-180.png','A'),
          ('blank','blank.png','A'),('outside','id-270.png','B')]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('HNL_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    context=browser.new_context(viewport={'width':390,'height':844},service_workers='block',permissions=['camera'])
    external=[]
    def route(r):
        if r.request.url.startswith((URL,'blob:','data:')):r.continue_()
        else:external.append(r.request.url);r.abort()
    context.route('**/*',route)
    page=context.new_page()
    page.goto(URL,wait_until='domcontentloaded')
    page.evaluate("""async input=>{
      const s=await import('/src/services/documentScanner.ts');
      await s.putScanFolder({id:'A',name:'Batch A',createdAt:1});
      await s.putScanFolder({id:'B',name:'Batch B',createdAt:2});
      for(const [i,f] of input.entries()){
       const original=new Blob([Uint8Array.from(atob(f.data),x=>x.charCodeAt(0))],{type:'image/png'});
       const corners=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
       const colorAdjust={brightness:100+i,contrast:100,saturation:100};
       const processed=await s.flattenDocument(original,corners,'color',undefined,{sharpness:'off',adjustments:colorAdjust});
       await s.putScan({id:f.id,name:f.id,folderId:f.folder,order:i,createdAt:i+1,original,processed,
        corners,filter:'color',sharpness:'off',colorAdjust,detectionConfidence:'estimated',
        ...(i===0?{splitRegionCount:2}:i===1?{splitParentId:'side'}:{})});
      }
    }""",[dict(id=i,folder=folder,data=base64.b64encode((FIX/name).read_bytes()).decode()) for i,name,folder in fixtures])
    def records():
        return page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');
          const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('');
          return Object.fromEntries(await Promise.all((await s.listScans()).map(async p=>[p.id,{
            original:await hash(p.original),processed:await hash(p.processed),corners:p.corners,
            ops:p.transformOps||[],filter:p.filter,sharp:p.sharpnessLevel,quality:p.renderQuality,
            color:p.colorAdjust,folder:p.folderId,order:p.order,split:p.splitRegionCount||null,parent:p.splitParentId||null}])));
        }""")
    before=records()
    page.get_by_role('button',name='Đóng camera về trang chính').click()
    page.get_by_role('button',name='Thư viện',exact=True).click()
    page.get_by_role('button',name='Quét tài liệu / CCCD').click()
    page.get_by_role('button',name='Batch A',exact=True).click()
    assert_scan_typography(page,'[data-hnl-document-scanner]','gallery initial')
    page.get_by_role('button',name='Chụp quét',exact=True).scroll_into_view_if_needed()
    page.screenshot(path=str(OUT/'typography-gallery.png'))
    batch_header=page.locator('[data-hnl-scan-batch="true"]').get_by_role('button',name='Xử lý ảnh hàng loạt',exact=False)
    toggle_disclosure(batch_header)
    batch_header.click();assert_disclosure(batch_header,True)
    panel=page.locator('[data-hnl-scan-batch="true"]')
    scope=panel.get_by_label('Phạm vi xử lý ảnh')
    # Real responsive UI: no hidden fields, scope counts and minimum touch height.
    assert panel.get_by_role('button',name='Tự xoay 0 ảnh theo chữ').is_disabled()
    for width,height in ((320,640),(393,852),(844,390),(1280,800)):
        page.set_viewport_size({'width':width,'height':height})
        panel.scroll_into_view_if_needed()
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 2'), width
        for label in ('Phạm vi xử lý ảnh','Bộ lọc chất lượng hàng loạt','Chất lượng ảnh hàng loạt'):
            rect=panel.get_by_label(label,exact=True).bounding_box()
            assert rect and rect['height']>=44 and rect['x']>=0 and rect['x']+rect['width']<=width+1, (width,label,rect)
        assert panel.get_by_label('Áp dụng cả chỉnh màu',exact=False).is_visible()
        assert_scan_typography(page,'[data-hnl-document-scanner]',f'batch {width}px')
        page.screenshot(path=str(OUT/f'batch-layout-{width}.png'))
    page.set_viewport_size({'width':390,'height':844})
    panel.get_by_role('button',name='Xử lý ảnh hàng loạt',exact=False).click()
    assert not scope.is_visible()
    page.get_by_role('button',name='Mở xử lý ảnh hàng loạt').click()
    assert scope.is_visible()
    header=panel.get_by_role('button',name='Xử lý ảnh hàng loạt',exact=False)
    assert header.get_attribute('aria-expanded')=='true'
    assert header.bounding_box()['height']>=48
    print('PASS batch layout 320/393/844/1280, touch targets, jump and collapse',flush=True)
    # Current scope: one page, only one JPEG/setting changes, drawing settings remain.
    page.get_by_alt_text('side',exact=True).click()
    editor=page.locator('[data-hnl-scan-corners="true"]')
    editor.wait_for()
    for label in ('Nắn giấy bị gấp','Tách nhiều giấy tờ','Xoay / lật ảnh'):
        summary=editor.locator('summary').filter(has_text=label)
        toggle_disclosure(summary)
    # Nested help must remain closed while parent opens.
    fold=editor.locator('[data-hnl-scan-fold-section] > summary')
    fold.click();assert_disclosure(fold,True)
    nested=editor.locator('[data-hnl-scan-fold-section] details > summary')
    toggle_disclosure(nested)
    assert_disclosure(fold,True)
    page.screenshot(path=str(OUT/'disclosure-scan-nested.png'))
    editor.locator('details').evaluate_all("(nodes)=>nodes.forEach(n=>n.open=true)")
    assert_scan_typography(page,'[data-hnl-document-scanner]','full edit panels')
    editor.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT/'typography-editor.png'))
    scope.select_option('current')
    panel.get_by_label('Bộ lọc chất lượng hàng loạt').select_option('detail')
    panel.get_by_role('button',name='Áp dụng chất lượng 1 ảnh').click()
    panel.get_by_role('status').filter(has_text='1/1 ảnh đã lưu').wait_for(timeout=60000)
    current=records()
    assert current['side']['filter']=='detail' and current['side']['sharp']==65 and current['side']['quality']=='high'
    assert all(current[k]==before[k] for k in ('upside','blank','outside'))
    assert current['side']['corners']==before['side']['corners'] and current['side']['color']==before['side']['color']
    print('PASS current scope: only opened scan changed',flush=True)
    # Existing unsaved draft protects target from overwriting.
    page.get_by_role('button',name='Màu gốc',exact=True).click()
    panel.get_by_role('button',name='Áp dụng chất lượng 1 ảnh').click()
    panel.get_by_role('status').filter(has_text='chưa lưu').wait_for()
    assert records()==current
    page.get_by_role('button',name='Đóng chỉnh góc').click()
    print('PASS unsaved draft guard',flush=True)
    # Selected pages independently rotate by different angles; others byte-identical.
    page.get_by_role('checkbox',name='Chọn side',exact=True).check()
    page.get_by_role('checkbox',name='Chọn upside',exact=True).check()
    scope.select_option('selected')
    panel.get_by_role('button',name='Tự xoay 2 ảnh theo chữ').click()
    panel.get_by_role('status').filter(has_text='2/2 ảnh đã lưu').wait_for(timeout=120000)
    rotated=records()
    assert rotated['side']['ops']==['ccw'] and rotated['upside']['ops']==['cw','cw'],rotated
    assert rotated['side']['filter']=='detail' and rotated['upside']['filter']=='color'
    assert rotated['blank']==before['blank'] and rotated['outside']==before['outside']
    for id in ('side','upside'):
        result=page.evaluate("""async id=>{const s=await import('/src/services/documentScanner.ts');const o=await import('/src/services/scannerTextOrientation.ts');return o.detectScannerTextOrientation((await s.getScan(id)).processed)}""",id)
        assert result['reliable'] and result['turn']==0,result
    print('PASS selected scope: independent OCR 90°/180°, both output upright',flush=True)
    # All within selected folder: preserve blank when uncertain and skip other folder.
    scope.select_option('all')
    page.once('dialog',lambda d:d.accept())
    panel.get_by_role('button',name='Tự xoay 3 ảnh theo chữ').click()
    panel.get_by_role('status').filter(has_text='2 đúng chiều').wait_for(timeout=120000)
    assert '1 chưa rõ chiều chữ' in panel.get_by_role('status').filter(has_text='2 đúng chiều').inner_text()
    assert records()==rotated
    print('PASS all in folder: upright/blank unchanged, outside unchanged',flush=True)
    # All in folder: quality applies settings but not crop or stored source.
    panel.get_by_label('Bộ lọc chất lượng hàng loạt').select_option('print-gray')
    panel.get_by_label('Chất lượng ảnh hàng loạt').select_option('standard')
    panel.get_by_label('Áp dụng cả chỉnh màu',exact=False).check()
    page.once('dialog',lambda d:d.accept())
    panel.get_by_role('button',name='Áp dụng chất lượng 3 ảnh').click()
    panel.get_by_role('status').filter(has_text='3/3 ảnh đã lưu').wait_for(timeout=60000)
    after=records()
    assert after['outside']==before['outside']
    for key in ('side','upside','blank'):
        assert after[key]['filter']=='print-gray' and after[key]['sharp']==65 and after[key]['quality']=='standard'
        assert after[key]['ops']==rotated[key]['ops'] and after[key]['corners']==rotated[key]['corners']
        assert after[key]['color']==dict(brightness=100,contrast=100,saturation=100)
    for id,name,folder in fixtures:
        assert after[id]['original']==hashlib.sha256((FIX/name).read_bytes()).hexdigest()
        assert after[id]['folder']==folder and after[id]['order']==before[id]['order']
        assert after[id]['split']==before[id]['split'] and after[id]['parent']==before[id]['parent']
    print('PASS folder-wide quality: all in scope; original SHA/geometry/folder/order unchanged',flush=True)
    page.screenshot(path=str(OUT/'batch-quality-mobile.png'),full_page=True)
    # Actual IndexedDB conflict and canceled commit rejection.
    assert page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');
       const p=await s.getScan('outside');const changed={...p,filter:'gray'};await s.putScan(changed);
       const stale=await s.saveScanBatchEditIfCurrent(p,{...p,filter:'bw'},p.processed,()=>true);
       const cancel=await s.saveScanBatchEditIfCurrent(changed,{...changed,filter:'bw'},p.processed,()=>false);
       const current=await s.getScan('outside');
       await s.putScan(p);
       return stale===null&&cancel===null&&current.filter==='gray';
    }""")
    assert not external,external
    print('PASS transaction stale/canceled commit rejected; zero external requests',flush=True)
    # Root all: cancel confirmation, then apply to all incl other folder.
    page.get_by_role('button',name='Tất cả',exact=True).click()
    page.once('dialog',lambda d:d.dismiss())
    panel.get_by_role('button',name='Áp dụng chất lượng 4 ảnh').click()
    assert records()==after
    page.once('dialog',lambda d:d.accept())
    panel.get_by_role('button',name='Áp dụng chất lượng 4 ảnh').click()
    panel.get_by_role('status').filter(has_text='4/4 ảnh đã lưu').wait_for(timeout=60000)
    all_records=records()
    assert all(p['filter']=='print-gray' for p in all_records.values())
    assert all(all_records[k]['original']==before[k]['original'] for k in before)
    print('PASS all library scope and dismissal, all 4 source hashes intact',flush=True)
    # Abort an actual batch OCR job before its derived JPEG can commit.
    scope.select_option('selected')
    page.get_by_role('checkbox',name='Chọn outside',exact=True).check()
    panel.get_by_role('button',name='Tự xoay 1 ảnh theo chữ').click()
    page.get_by_role('button',name='Hủy xử lý',exact=True).click()
    panel.get_by_role('status').filter(has_text='Đã hủy').wait_for(timeout=60000)
    assert records()==all_records
    print('PASS UI cancel: pending OCR does not commit',flush=True)
    page.set_viewport_size({'width':844,'height':390})
    panel.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT/'batch-quality-landscape.png'))
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 2')
    print('PASS landscape no horizontal overflow',flush=True)
    # Use a synthetic browser MediaStream, not a physical camera or private photos.
    page.get_by_role('button',name='Chụp quét',exact=True).click()
    camera=page.get_by_role('dialog',name='Camera quét tài liệu')
    camera.wait_for()
    camera.get_by_role('button',name='Chụp trang tài liệu').wait_for()
    for width,height in ((844,390),(320,640)):
        page.set_viewport_size({'width':width,'height':height})
        page.wait_for_timeout(300)
        preview=camera.locator('.hnl-scan-cam-preview').bounding_box()
        shutter=camera.get_by_role('button',name='Chụp trang tài liệu').bounding_box()
        assert_scan_typography(page,'[data-hnl-scan-camera]',f'camera {width}px')
        assert preview and preview['height']>=140 and preview['width']>=150,(width,preview)
        assert shutter and shutter['y']>=0 and shutter['y']+shutter['height']<=height+1,(width,shutter)
        page.screenshot(path=str(OUT/f'scanner-camera-layout-{width}.png'))
    camera.get_by_role('button',name='Đóng camera quét').click()
    print('PASS synthetic camera portrait/landscape: usable preview and shutter',flush=True)
    assert not external,external
    browser.close()
