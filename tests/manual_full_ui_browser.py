"""Exercise the actual HNL Mark screens on disposable local media; save unedited screenshots."""
import hashlib,json,os,re,sys,zipfile
from pathlib import Path
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
from disclosure_ui_assertions import assert_disclosure,toggle_disclosure

OUT=Path(sys.argv[1]);OUT.mkdir(parents=True,exist_ok=True)
URL=os.environ.get('HNL_TEST_URL','http://127.0.0.1:4173/')
inputs=[]
for n in (1,2):
    path=OUT/f'QA photo {n}.png'
    im=Image.new('RGB',(900,650),(43+16*n,72,105))
    d=ImageDraw.Draw(im)
    d.rectangle((75,70,825,570),fill=(220,225,230),outline=(226,183,75),width=10)
    d.rectangle((110,110,790,165),fill=(15,35,60))
    d.text((140,130),f'HNL MARK - SYNTHETIC PHOTO {n}',fill='white')
    d.line((135,230,760,230),fill=(20,50,70),width=8)
    d.ellipse((350,270,550,470),fill=(226,183,75))
    im.save(path);inputs.append(path)
orig={p.stem:hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('HNL_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    context=browser.new_context(viewport={'width':393,'height':852},permissions=['camera','microphone'],accept_downloads=True,service_workers='block')
    external=[]
    def route(r):
        if r.request.url.startswith((URL,'blob:','data:')):r.continue_()
        else:external.append(r.request.url);r.abort()
    context.route('**/*',route)
    page=context.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(URL,wait_until='domcontentloaded')
    nav=lambda name: page.get_by_role('navigation',name='Điều hướng chính').get_by_role('button',name=name,exact=True)
    def snap(name,loc=None):
        if loc is not None:loc.scroll_into_view_if_needed(timeout=15000)
        page.wait_for_timeout(150)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 2'),name
        page.screenshot(path=str(OUT/(name+'.png')))
    def controls(root,stage):
        result=page.locator(root).evaluate("""root=>[...root.querySelectorAll('button,select,textarea,input,summary')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').filter(e=>Math.abs(parseFloat(getComputedStyle(e).fontSize)-12)>.01).map(e=>[e.tagName,e.getAttribute('aria-label')||e.textContent.trim().slice(0,50),getComputedStyle(e).fontSize])""")
        assert not result,(stage,result)
    page.get_by_role('button',name='Đóng camera về trang chính').click()
    nav('Xuất').click()
    page.get_by_text('Chưa có ảnh hoặc video để xuất',exact=True).wait_for()
    snap('all-01-export-empty')
    page.get_by_role('button',name='Mở thư viện',exact=True).click()
    page.get_by_text('Chưa có ảnh hoặc video trong thư viện',exact=True).wait_for()
    snap('all-02-library-empty')
    nav('Cài dấu').click()
    page.get_by_role('button',name='Chỉnh ảnh',exact=True).click()
    page.get_by_text('Chưa có ảnh để chỉnh sửa',exact=True).wait_for()
    snap('all-03-editor-empty')
    page.get_by_role('button',name='Mở thư viện',exact=True).click()
    page.locator('#hnl-studio-picker').set_input_files([str(p) for p in inputs])
    page.get_by_role('button',name='Mở QA photo 1',exact=True).wait_for()
    page.get_by_role('button',name='Mở QA photo 2',exact=True).wait_for()
    snap('all-04-library-grid',page.get_by_role('heading',name='Thư viện HNL Mark'))
    controls('[data-hnl-screen="library"]','library')
    page.get_by_role('button',name='Hiển thị dạng danh sách',exact=True).click()
    snap('all-05-library-list',page.get_by_role('heading',name='Thư viện HNL Mark'))
    search=page.get_by_placeholder('Tìm theo tên, mã ảnh, địa điểm...')
    search.fill('no-match-fixture')
    page.get_by_text('Không có ảnh/video phù hợp bộ lọc.',exact=True).wait_for()
    snap('all-06-library-no-result')
    page.get_by_role('button',name='Xóa bộ lọc',exact=True).click()
    page.get_by_role('button',name='Chọn nhiều',exact=True).click()
    page.get_by_role('button',name='Menu lưu, chia sẻ và sao lưu',exact=True).click()
    assert page.get_by_role('button',name='Lưu & Chia sẻ (0)',exact=True).is_disabled()
    snap('all-07-library-selection-empty')
    page.get_by_role('button',name='Menu lưu, chia sẻ và sao lưu',exact=True).click()
    page.get_by_role('button',name='Chọn QA photo 1',exact=True).click()
    page.get_by_role('button',name='Chọn QA photo 2',exact=True).click()
    snap('all-08-library-multi')
    page.get_by_role('button',name='Xuất (2)',exact=True).click()
    sheet=page.get_by_role('dialog',name='Lưu và chia sẻ',exact=True)
    sheet.wait_for()
    zip_btn=sheet.get_by_role('button',name='Sao lưu dự án ZIP (2)',exact=True)
    assert zip_btn.is_enabled()
    snap('all-09-export-multi')
    with page.expect_download(timeout=60000) as event:
        zip_btn.click()
    path=OUT/'synthetic-project.zip';event.value.save_as(path)
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
        manifest=json.loads(z.read('manifest.json'))
        assert len(manifest['items'])==2
        assert {x['meta']['title']:hashlib.sha256(z.read(x['name'])).hexdigest() for x in manifest['items']}==orig
    sheet.get_by_role('button',name='Đóng',exact=True).click()
    search.fill('QA photo 1')
    assert page.get_by_role('button',name='Chọn QA photo 1',exact=True).get_attribute('aria-pressed')=='false'
    search.fill('')
    page.get_by_role('button',name='Đã chọn (0)',exact=True).click()
    page.get_by_role('button',name='Mở QA photo 1',exact=True).click()
    viewer=page.get_by_role('dialog',name='Xem ảnh/video',exact=True)
    viewer.wait_for();snap('all-10-viewer')
    viewer.get_by_role('button',name='Sửa dấu',exact=True).click()
    snap('all-11-metadata',viewer.get_by_text('Sửa lại dấu ngày giờ & thông tin ảnh',exact=True))
    viewer.get_by_label('Ghi chú tùy chỉnh').fill('Synthetic QA note')
    viewer.get_by_role('button',name='Áp dụng thay đổi',exact=True).click()
    viewer.get_by_role('button',name='Chỉnh sửa dấu',exact=True).click()
    page.get_by_role('heading',name='Chỉnh sửa ảnh').wait_for()
    editor=page.locator('[data-hnl-screen="editor"]')
    controls('[data-hnl-screen="editor"]','editor')
    # Rapid taps in one JS frame: every orientation is accumulated, no
    # source decode/JPEG encoding is required for the displayed canvas.
    canvas=editor.locator('[data-hnl-editor-preview="true"]')
    canvas.wait_for()
    page.wait_for_function("document.querySelector('[data-hnl-editor-preview]')?.width===900")
    page.evaluate("""()=>{window.__editorDecodeCount=0;window.__realCreateImageBitmap=window.createImageBitmap;
      window.createImageBitmap=(...a)=>{window.__editorDecodeCount++;return window.__realCreateImageBitmap(...a);};
      const root=document.querySelector('[data-hnl-screen=editor]');
      const button=t=>Array.from(root.querySelectorAll('button')).find(b=>b.innerText.trim()===t);
      for(let i=0;i<5;i++)button('Xoay 90°').click();
      for(let i=0;i<3;i++)button('Lật ngang').click();
    }""")
    page.wait_for_function("""()=>{const c=document.querySelector('[data-hnl-editor-preview]');return c?.dataset.rotation==='90'&&c?.dataset.flip==='1'&&c.width===650&&c.height===900;}""")
    assert page.evaluate('window.__editorDecodeCount')==0,'Rotation/flip must reuse the decoded source'
    page.evaluate("()=>{window.createImageBitmap=window.__realCreateImageBitmap;}")
    match=page.evaluate("""async()=>{
      const storage=await import('/src/services/mediaStorage.ts'),svc=await import('/src/services/smartErase.ts');
      let m;for(let i=0;i<100;i++){
        m=(await storage.loadMedia()).find(x=>x.title==='QA photo 1');
        if(m?.edits.rotationDeg===90&&m?.edits.flipHorizontal===true)break;
        await new Promise(r=>setTimeout(r,40));
      }
      if(m?.edits.rotationDeg!==90||m?.edits.flipHorizontal!==true)return false;
      const bmp=await createImageBitmap(m.rawBlob);try{
       const expected=svc.createEditedCanvas(bmp,m.edits,1440),actual=document.querySelector('[data-hnl-editor-preview]');
       if(actual.width!==expected.width||actual.height!==expected.height)return false;
       const a=actual.getContext('2d').getImageData(0,0,actual.width,actual.height).data;
       const b=expected.getContext('2d').getImageData(0,0,expected.width,expected.height).data;
       return a.every((v,i)=>v===b[i]);
      }finally{bmp.close();}
    }""")
    assert match,'Editor rapid rotation/flip pixels must match export and saved edits'
    snap('all-38-editor-rapid-rotate-flip',canvas)
    editor.get_by_role('button',name='Hoàn tác',exact=True).click()
    page.wait_for_function("document.querySelector('[data-hnl-editor-preview]')?.dataset.flip==='0'")
    editor.get_by_role('button',name='Khôi phục gốc',exact=True).click()
    page.wait_for_function("document.querySelector('[data-hnl-editor-preview]')?.dataset.rotation==='0'")
    print('PASS eight rapid same-frame editor operations, zero redundant decodes, exact pixel parity, undo/reset')
    slider=editor.get_by_role('slider',name='Chiều cao khung chỉnh ảnh',exact=True)
    old=int(slider.get_attribute('aria-valuenow'))
    slider.press('ArrowUp')
    assert int(slider.get_attribute('aria-valuenow'))==min(500,old+20)
    snap('all-12-editor-crop',page.get_by_role('button',name='Cắt & Xoay khung',exact=True))
    ratio=editor.get_by_role('button',name='Tỷ lệ khung cắt',exact=True)
    toggle_disclosure(ratio)
    page.get_by_role('button',name='Ánh sáng & Màu sắc',exact=True).click()
    snap('all-13-editor-color',page.get_by_role('button',name='Ánh sáng & Màu sắc',exact=True))
    hd=editor.locator('summary').filter(has_text='Làm đẹp & HD')
    toggle_disclosure(hd)
    hd.click();assert_disclosure(hd,True)
    snap('all-34-editor-hd',hd)
    hd.click();assert_disclosure(hd,False)
    page.get_by_role('button',name='Xóa thông minh',exact=True).click()
    snap('all-14-editor-erase',page.get_by_role('button',name='Xóa thông minh',exact=True))
    page.get_by_role('button',name=re.compile(r'^\d+ Kiểu dấu')).click()
    snap('all-15-stamp-catalog')
    controls('[data-hnl-screen="stamps"]','stamp catalog')
    page.get_by_role('button',name='Tùy chỉnh dấu',exact=True).click()
    for n in range(1,12):
        part=page.get_by_role('button',name=re.compile(rf'^{n}\. '))
        if part.count()==1:
            if part.get_attribute('aria-expanded')!='true':part.click()
            assert_disclosure(part,True)
            snap(f'all-16-stamp-{n:02}',part)
            controls('[data-hnl-screen="stamps"]',f'stamp {n}')
    info=page.locator('summary').filter(has_text='Thông tin ứng dụng')
    toggle_disclosure(info)
    info.click();assert_disclosure(info,True)
    snap('all-35-app-info',info)
    info.click()
    page.get_by_role('button',name='Trang chính HNL Mark',exact=True).click()
    home=page.locator('[data-hnl-screen="home"]')
    home.wait_for();controls('[data-hnl-screen="home"]','home')
    slider=home.get_by_role('slider',name='Kéo để tăng giảm chiều cao khung xem trước')
    old=int(slider.get_attribute('aria-valuenow'));slider.press('ArrowUp')
    assert int(slider.get_attribute('aria-valuenow'))==min(480,old+20)
    snap('all-17-home')
    for w,h in ((320,640),(393,852)):
        page.set_viewport_size({'width':w,'height':h})
        cards=home.get_by_role('region',name='Thao tác chính').get_by_role('button')
        assert cards.count()==4
        metrics=cards.evaluate_all("""buttons=>buttons.map(b=>{const r=b.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,clipped:[...b.querySelectorAll('span.block')].some(x=>x.scrollWidth>x.clientWidth+1)}})""")
        assert all(not m['clipped'] for m in metrics),(w,metrics)
        assert abs(metrics[0]['h']-metrics[2]['h'])<1 and abs(metrics[1]['h']-metrics[3]['h'])<1,metrics
        if w==320:snap('all-36-home-320',home.get_by_role('region',name='Thao tác chính'))
    quick=page.get_by_role('button',name=re.compile('Chọn nhanh mẫu dấu thời gian'))
    toggle_disclosure(quick)
    quick.click();assert_disclosure(quick,True)
    snap('all-18-home-quick-stamps',page.get_by_role('button',name=re.compile('Chọn nhanh mẫu dấu thời gian')))
    nav('Xuất').click()
    page.get_by_role('heading',name='Xuất & Bàn giao').wait_for()
    snap('all-19-export')
    page.get_by_role('button',name='Lưu / Chia sẻ',exact=True).click()
    sheet.wait_for();controls('[data-hnl-screen="export-sheet"]','single export')
    snap('all-20-export-single')
    advanced=sheet.get_by_role('button',name='Tệp gốc và sao lưu · Tùy chọn nâng cao',exact=True)
    toggle_disclosure(advanced)
    advanced.click();assert_disclosure(advanced,True)
    page.set_viewport_size({'width':320,'height':640})
    snap('all-21-export-advanced-320')
    page.set_viewport_size({'width':844,'height':390})
    snap('all-22-export-advanced-landscape',sheet.get_by_role('button',name='Khôi phục dự án ZIP',exact=True))
    assert sheet.get_by_role('button',name='Đóng',exact=True).is_enabled()
    sheet.get_by_role('button',name='Đóng',exact=True).click()
    page.set_viewport_size({'width':393,'height':852})
    nav('Camera').click()
    camera=page.locator('[data-hnl-screen="camera"]');camera.wait_for()
    lens=page.get_by_role('combobox',name='Ống kính camera sau',exact=True)
    page.wait_for_function("document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]').readyState>=2")
    assert not lens.is_visible(), 'unsupported camera must have no permanent lens control'
    snap('all-33-camera-lens-selector')
    page.get_by_role('button',name='Bộ lọc camera',exact=True).click()
    snap('all-23-camera-filter')
    page.get_by_role('button',name='Làm đẹp',exact=True).click()
    snap('all-24-camera-beauty')
    page.get_by_role('button',name='Chất lượng HD',exact=True).click()
    snap('all-25-camera-hd')
    page.get_by_role('button',name='Xong',exact=True).click()
    page.get_by_role('button',name='Tùy chỉnh chất lượng ảnh',exact=True).click()
    snap('all-26-camera-photo-quality')
    page.get_by_role('button',name='Tùy chỉnh chất lượng ảnh',exact=True).click()
    snap('all-27-camera-photo')
    page.get_by_role('button',name='VIDEO',exact=True).click()
    assert not lens.is_visible(), 'video unchanged by photo-only lens selector'
    page.get_by_role('button',name='Tùy chỉnh chất lượng video',exact=True).click()
    snap('all-28-camera-video-quality')
    page.get_by_role('button',name='Tùy chỉnh chất lượng video',exact=True).click()
    snap('all-29-camera-video')
    page.set_viewport_size({'width':320,'height':640})
    page.wait_for_timeout(350)
    assert page.locator('[data-hnl-camera-toolbar]').evaluate("""el=>[...el.querySelectorAll('button')].every(b=>{let r=b.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1})""")
    snap('all-30-camera-320')
    page.set_viewport_size({'width':844,'height':390})
    snap('all-31-camera-landscape')
    page.set_viewport_size({'width':393,'height':852})
    page.get_by_role('button',name='Xem ảnh, video đã chụp',exact=True).click()
    page.get_by_role('button',name='Mở thư viện đầy đủ',exact=True).wait_for()
    snap('all-32-camera-roll')
    page.get_by_role('button',name='Mở thư viện đầy đủ',exact=True).click()
    # Check persisted original hashes and metadata, not just screenshots.
    page.wait_for_timeout(350)
    data=page.evaluate("""async()=>{const storage=await import('/src/services/mediaStorage.ts');const items=await storage.loadMedia();const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('');return Object.fromEntries(await Promise.all(items.map(async it=>[it.title,{sha:await hash(it.rawBlob),note:it.customNote}])))}""")
    assert {k:v['sha'] for k,v in data.items()}==orig,data
    assert data['QA photo 1']['note']=='Synthetic QA note',data
    assert not errors,errors
    assert not external,external
    print('PASS full UI: empty states, grid/list, filter and selection, multi ZIP original hashes, metadata, editor modes/keyboard, stamp settings, export dialog portrait/landscape, camera controls and roll, offline requests',flush=True)
    print('Actual UI screenshot count',len(list(OUT.glob('all-*.png'))),flush=True)
    browser.close()
