"""Real browser UI + simulated Android Camera2 bridge, no claim of physical wide."""
import base64,io,json,os,sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
OUT=Path(sys.argv[1]); OUT.mkdir(parents=True,exist_ok=True)
URL=os.environ.get('HNL_TEST_URL','http://127.0.0.1:4173/')
def jpeg(w,h,color):
    b=io.BytesIO(); Image.new('RGB',(w,h),color).save(b,'JPEG');return base64.b64encode(b.getvalue()).decode()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('HNL_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    context=browser.new_context(viewport={'width':393,'height':852},permissions=['camera'],has_touch=True,service_workers='block')
    page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(URL,wait_until='domcontentloaded')
    lens=page.get_by_role('combobox',name='Ống kính camera sau')
    page.wait_for_function("document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]').readyState>=2")
    assert not lens.is_visible()
    view=page.get_by_label('Khung ngắm camera trực tiếp')
    def pinch(start,end):
        view.evaluate('''async (v,p)=>{const el=v.parentElement;const r=el.getBoundingClientRect();const touch=(id,x)=>new Touch({identifier:id,target:el,clientX:r.x+x,clientY:r.y+170});const fire=(kind,span)=>el.dispatchEvent(new TouchEvent(kind,{bubbles:true,cancelable:true,touches:span?[touch(1,170-span/2),touch(2,170+span/2)]:[]}));fire('touchstart',p[0]);await new Promise(r=>setTimeout(r,75));fire('touchmove',p[1]);await new Promise(r=>setTimeout(r,75));fire('touchend',0);}''',[start,end])
    pinch(140,85);page.get_by_text('Góc rộng chưa khả dụng.',exact=False).last.wait_for()
    assert not lens.is_visible()
    assert view.evaluate("v=>getComputedStyle(v).transform==='none'")
    page.screenshot(path=str(OUT/'all-34-pinch-unavailable.png'))
    page.get_by_role('button',name='Đóng camera về trang chính').click()
    # APK-like fixture with no public wide route: no useless 1× dropdown.
    page.evaluate('''()=>{window.HNLAndroidBridge={
      hasNativeWide:()=>false,getRearCameraInfo:()=> '[]',getNativeWideDiagnostic:()=>JSON.stringify({permission:true,camera2Ids:2,routes:0}),cameraState:()=>{},
      beginSave:()=> 'test',appendSave:()=>true,finishSave:()=>true,abortSave:()=>{},getSaveDestination:()=> 'fixture'
    };}''')
    page.get_by_role('navigation',name='Điều hướng chính').get_by_role('button',name='Camera',exact=True).click()
    oem=page.get_by_role('button',name='Camera gốc',exact=True)
    view=page.get_by_label('Khung ngắm camera trực tiếp')
    page.wait_for_function("document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]').readyState>=2")
    assert not lens.is_visible()
    assert not oem.is_visible(), 'Camera gốc must not occupy viewfinder'
    assert not page.get_by_text('Android cấp 2 camera',exact=False).is_visible()
    assert not page.get_by_text('Góc rộng chưa khả dụng',exact=False).is_visible()
    page.screenshot(path=str(OUT/'all-36-clean-camera.png'))
    quality=page.get_by_role('button',name='Tùy chỉnh chất lượng ảnh',exact=True)
    quality.click()
    oem.wait_for()
    assert oem.is_enabled()
    page.screenshot(path=str(OUT/'all-37-camera-optional-settings.png'))
    input=page.locator('input[type=file][capture=environment]')
    with page.expect_file_chooser() as chooser:
        oem.click()
    assert not page.get_by_role('button',name='VIDEO',exact=True).is_enabled()
    # Cancel returns to the built-in viewfinder; no phantom image.
    input.evaluate("(el)=>el.dispatchEvent(new Event('cancel'))")
    page.wait_for_function("document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]').readyState>=2")
    assert not oem.is_visible()
    quality.click()
    with page.expect_file_chooser() as chooser:
        oem.click()
    chooser.value.set_files({'name':'oem-wide-fixture.jpg','mimeType':'image/jpeg','buffer':base64.b64decode(jpeg(1200,900,'green'))})
    page.wait_for_function("""async()=>{const storage=await import('/src/services/mediaStorage.ts');return (await storage.loadMedia()).some(x=>x.id.startsWith('cam-oem-')&&x.resolutionLabel==='1200 × 900');}""",timeout=20000)
    page.wait_for_function("document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]').readyState>=2")
    assert not oem.is_visible()
    page.get_by_role('button',name='Đóng camera về trang chính').click()
    page.evaluate('''([preview,still])=>{let session=false,seq=0,shot=false;window.__wideMock={started:0,stopped:0,shots:0};window.HNLAndroidBridge={
      hasNativeWide:()=>true,getRearCameraInfo:()=> '[]',getNativeWideDiagnostic:()=>JSON.stringify({permission:true,camera2Ids:3,routes:1}),cameraState:()=>{},
      startNativeWide:()=>{session=true;window.__wideMock.started++;return 'fixture';},
      nativeWideStatus:()=>JSON.stringify({state:session?'ready':'closed',sequence:++seq,rotation:0,captureRotation:0,capturing:shot,zoom:.5}),
      nativeWidePreview:()=>session?preview:'',nativeWideCapture:()=>{shot=true;window.__wideMock.shots++;return true;},
      nativeWideStill:()=>{if(!shot)return '';shot=false;return still;},stopNativeWide:()=>{session=false;window.__wideMock.stopped++;},
      beginSave:()=> 'test',appendSave:()=>true,finishSave:()=>true,abortSave:()=>{},getSaveDestination:()=> 'fixture'
    };}''',[jpeg(640,480,'red'),jpeg(1600,1200,'blue')])
    page.get_by_role('navigation',name='Điều hướng chính').get_by_role('button',name='Camera',exact=True).click()
    lens.locator('option[value="android-wide"]').wait_for(state='attached')
    page.wait_for_function("!document.querySelector('select[aria-label=\"Ống kính camera sau\"]').disabled && document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]').readyState>=2",timeout=15000)
    pinch(140,85)
    try:
        page.wait_for_function("document.querySelector('option[value=\\\"android-wide\\\"]')?.textContent==='Góc rộng 0.5× (Camera2)'",timeout=20000)
    except Exception:
        page.screenshot(path=str(OUT/'all-35-camera2-failure.png'))
        print('Camera2 diagnostic:', page.evaluate("""()=>({mock:window.__wideMock,lens:document.querySelector('select[aria-label=\\"Ống kính camera sau\\"]')?.value,body:document.body.innerText.slice(0,1500)})"""),flush=True)
        raise
    assert lens.input_value()=='android-wide'
    page.wait_for_function("document.querySelector('video[aria-label=\"Khung ngắm camera trực tiếp\"]').readyState>=2")
    page.screenshot(path=str(OUT/'all-35-pinch-camera2-fixture.png'))
    page.get_by_role('button',name='Chụp ảnh',exact=True).click()
    page.wait_for_function("""async()=>{const storage=await import('/src/services/mediaStorage.ts');return (await storage.loadMedia()).some(x=>['1600 × 1200','1200 × 1600'].includes(x.resolutionLabel));}""",timeout=20000)
    page.wait_for_function("!document.querySelector('select[aria-label=\"Ống kính camera sau\"]').disabled",timeout=20000)
    assert page.evaluate('window.__wideMock.shots')==1
    pixel=page.evaluate("""async()=>{const storage=await import('/src/services/mediaStorage.ts');const m=(await storage.loadMedia())[0];const b=await createImageBitmap(m.rawBlob);const c=document.createElement('canvas');c.width=c.height=1;const g=c.getContext('2d');g.drawImage(b,0,0,1,1);return [...g.getImageData(0,0,1,1).data];}""")
    assert pixel[2]>180 and pixel[0]<50,pixel # full-resolution BLUE still, not RED preview
    pinch(85,140)
    page.wait_for_function("document.querySelector('select[aria-label=\"Ống kính camera sau\"]').value==='normal' && !document.querySelector('select[aria-label=\"Ống kính camera sau\"]').disabled",timeout=15000)
    assert page.evaluate('window.__wideMock.stopped')==1
    assert not errors,errors
    print('PASS clean default viewfinder, pinch unsupported, optional OEM settings/cancel/import, Camera2 fixture preview, full-resolution still, switch back and stop. NOT physical hardware.')
    browser.close()
