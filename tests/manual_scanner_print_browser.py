"""Optional real Canvas/JPEG/PDF test. Requires Chromium, Playwright, Pillow,
ReportLab, PyMuPDF and libzbar. Uses synthetic content only; no user documents.
Start Vite on localhost:4173, then run this script with an evidence directory."""
import base64
import ctypes as C
import ctypes.util
import io
import os
import sys
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
from scanner_typography_assertions import assert_scan_typography
from disclosure_ui_assertions import assert_disclosure,toggle_disclosure
from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel
import fitz

OUT=Path(sys.argv[1]);OUT.mkdir(parents=True,exist_ok=True)
PAYLOAD="HNL-SYNTHETIC-PRINT-TEST"
W,H=3000,1892
qr=QRCode(3,QRErrorCorrectLevel.M);qr.addData(PAYLOAD);qr.make()
im=Image.new("RGB",(W,H));d=ImageDraw.Draw(im)
for x in range(W):
    v=round(173+66*x/(W-1))
    d.line((x,0,x,H-1),fill=(v,min(255,v+2),max(0,v-5)))
# Print-like fine strokes, a red/blue patch and a genuine QR with an ample quiet zone.
for y in range(220,1400,84):
    for x in range(140,1600,125):
        d.rectangle((x,y,x+84,y+10),fill=(50,51,49))
        d.rectangle((x,y+24,x+55,y+30),fill=(100,100,100))
d.rectangle((140,1480,670,1640),fill=(158,35,43))
d.rectangle((770,1480,1300,1640),fill=(34,66,156))
x0,y0,step=2170,580,18
side=(len(qr.modules)+8)*step
d.rectangle((x0,y0,x0+side-1,y0+side-1),fill=(238,238,238))
for yi,row in enumerate(qr.modules):
    for xi,black in enumerate(row):
        if black:
            a=x0+(xi+4)*step;b=y0+(yi+4)*step
            d.rectangle((a,b,a+step-1,b+step-1),fill=(25,25,25))
buf=io.BytesIO();im.save(buf,"PNG");source=buf.getvalue()
(OUT/"synthetic-original.png").write_bytes(source)

# Real independent QR decoder, not a visual-only assertion.
lib=C.CDLL(ctypes.util.find_library("zbar") or "libzbar.so.0")
def api(name,args,ret):
    fn=getattr(lib,name);fn.argtypes=args;fn.restype=ret;return fn
P=C.c_void_p;I=C.c_int;U=C.c_uint
new_scanner=api("zbar_image_scanner_create",[],P)
destroy_scanner=api("zbar_image_scanner_destroy",[P],None)
set_config=api("zbar_image_scanner_set_config",[P,I,I,I],I)
new_image=api("zbar_image_create",[],P)
destroy_image=api("zbar_image_destroy",[P],None)
set_format=api("zbar_image_set_format",[P,C.c_ulong],None)
set_size=api("zbar_image_set_size",[P,U,U],None)
set_data=api("zbar_image_set_data",[P,P,C.c_ulong,P],None)
scan_image=api("zbar_scan_image",[P,P],I)
first_symbol=api("zbar_image_first_symbol",[P],P)
next_symbol=api("zbar_symbol_next",[P],P)
symbol_data=api("zbar_symbol_get_data",[P],C.c_char_p)
def decode(image):
    gray=image.convert("L");raw=gray.tobytes();data=C.create_string_buffer(raw)
    s=new_scanner();z=new_image()
    try:
        set_config(s,0,0,1)
        set_format(z,int.from_bytes(b"Y800","little"));set_size(z,*gray.size)
        set_data(z,C.cast(data,P),len(raw),None)
        scan_image(s,z);q=first_symbol(z);results=[]
        while q:
            results.append(symbol_data(q).decode());q=next_symbol(q)
        return results
    finally:
        destroy_image(z);destroy_scanner(s)
assert PAYLOAD in decode(im),"synthetic input QR must be valid"

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get("HNL_CHROMIUM") or None,args=["--no-sandbox","--disable-dev-shm-usage"])
    page=browser.new_page(viewport={"width":390,"height":844})
    page.goto("http://127.0.0.1:4173/",wait_until="domcontentloaded")
    result=page.evaluate("""async (b64)=>{
      const scan=await import('/src/services/documentScanner.ts');
      const layout=await import('/src/services/scannerPrintLayout.ts');
      const original=new Blob([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))],{type:'image/png'});
      const corners=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
      const page={id:'synthetic-print',name:'TEST - synthetic only',folderId:'',order:1,createdAt:1,
         original,processed:new Blob(['unchanged']),corners,filter:'color',sharpness:'off',detectionConfidence:'estimated'};
      const encode=async b=>await new Promise((res,rej)=>{const reader=new FileReader();reader.onload=()=>res(reader.result.split(',')[1]);reader.onerror=rej;reader.readAsDataURL(b)});
      const t0=performance.now();
      const color=await scan.renderScanPrintCopy(page,'print-color');
      const gray=await scan.renderScanPrintCopy(page,'print-gray');
      const preview=await scan.renderScanPrintCopy(page,'print-gray',undefined,760);
      const saved=await scan.flattenDocument(original,corners,'color',undefined,{renderQuality:'high',sharpness:'off'});
      const config={strength:55,brightness:96,contrast:108,sharpness:42,quality:'standard'};
      const custom=await scan.renderScanPrintCopy(page,'print-gray',undefined,undefined,config);
      const dimensions=async b=>{const bmp=await createImageBitmap(b);const result=[bmp.width,bmp.height];bmp.close();return result};
      const opts={paper:'A4',landscape:false,marginMm:10,customWidthMm:210,customHeightMm:297,twoPerPage:false,
        idCardPrintSize:true,idCardLayout:{...layout.DEFAULT_ID_CARD_LAYOUT,peoplePerPage:2,peopleColumns:1,alignY:'top'}};
      const pdf=await scan.createScannerPdf([color,gray,color,gray,color,gray],opts);
      if(await page.processed.text()!=='unchanged'||page.filter!=='color')throw Error('mutated saved record');
      // Seed only this disposable browser's local database with the actual JPEG.
      await scan.putScan({...page,processed:saved,renderQuality:'high'});
      await scan.putScan({...page,id:'synthetic-print-2',name:'TEST - synthetic second',order:2,processed:saved,renderQuality:'high'});
      return {color:await encode(color),gray:await encode(gray),saved:await encode(saved),preview:await encode(preview),
        custom:await encode(custom),customDims:await dimensions(custom),pdf:await encode(pdf),dims:await dimensions(color),grayDims:await dimensions(gray),previewDims:await dimensions(preview),elapsedMs:Math.round(performance.now()-t0)};
    }""",base64.b64encode(source).decode())
    # Exercise the actual screen via its documented accessible controls.
    page.get_by_role("button",name="Đóng camera về trang chính").click()
    page.get_by_role("button",name="Thư viện",exact=True).click()
    page.get_by_role("button",name="Quét tài liệu / CCCD").click()
    page.get_by_alt_text("TEST - synthetic only",exact=True).wait_for(timeout=15000)
    page.get_by_role("button",name="Chọn tất cả",exact=True).click(timeout=15000)
    select=page.get_by_role("combobox",name="Chất lượng bản in PDF")
    assert select.input_value()=="saved"
    select.select_option("print-gray")
    preview=page.get_by_alt_text("Xem thử bản in trang chọn")
    preview.wait_for(timeout=30000)
    preview.scroll_into_view_if_needed()
    assert preview.evaluate("async(e)=>{await e.decode();return e.naturalWidth>0}")
    page.screenshot(path=str(OUT/"mobile-print-preview.png"))
    # Exercise actual controls and export, not merely a direct service invocation.
    page.get_by_role("button",name="Bản đã lưu",exact=True).click()
    page.get_by_alt_text("Xem thử bản scan đã lưu").wait_for()
    page.get_by_role("button",name="Bản in",exact=True).click()
    page.get_by_role("combobox",name="Trang xem thử").select_option("synthetic-print-2")
    tuning=page.locator("summary").filter(has_text="Tinh chỉnh bản in")
    toggle_disclosure(tuning)
    tuning.click();assert_disclosure(tuning,True)
    def set_range(label,value):
        control=page.get_by_role("slider",name=label,exact=True)
        current=int(control.input_value())
        for _ in range(abs(current-value)):
            control.press("ArrowRight" if value>current else "ArrowLeft")
        assert int(control.input_value())==value
    set_range("Làm sạch nền / rõ chữ",55)
    set_range("Độ sáng",96)
    set_range("Tương phản",108)
    page.get_by_role("checkbox",name="Độ nét tự động",exact=True).uncheck()
    set_range("Độ nét thủ công",42)
    page.get_by_role("combobox",name="Độ phân giải PDF").select_option("standard")
    page.get_by_role("button",name="Lưu cấu hình in",exact=True).click()
    page.get_by_text("Đã lưu cấu hình trên thiết bị.",exact=True).wait_for()
    preview.wait_for(timeout=30000)
    preview.scroll_into_view_if_needed()
    assert preview.evaluate("async(e)=>{await e.decode();return e.naturalWidth>0}")
    page.screenshot(path=str(OUT/"mobile-custom-preview.png"))
    page.get_by_text("Tinh chỉnh bản in",exact=True).scroll_into_view_if_needed()
    page.screenshot(path=str(OUT/"mobile-custom-controls.png"))
    page.get_by_text("In CCCD đúng kích thước (một hoặc nhiều người)",exact=True).click()
    cccd=page.locator('[data-hnl-id-print-layout="true"]')
    cccd.wait_for()
    margins=cccd.locator('summary').filter(has_text='Khoảng cách và lề riêng')
    toggle_disclosure(margins)
    margins.click();assert_disclosure(margins,True)
    cccd.get_by_text("Tùy chỉnh 4 lề riêng",exact=True).click()
    assert_scan_typography(page,'[data-hnl-document-scanner]','CCCD print expanded')
    cccd.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT/'typography-cccd.png'))
    cccd.get_by_text("Tùy chỉnh 4 lề riêng",exact=True).click()
    with page.expect_download(timeout=60000) as event:
        page.get_by_role("button",name="Xuất PDF",exact=True).click()
    event.value.save_as(OUT/"synthetic-ui-custom.pdf")
    preview.wait_for(timeout=30000)
    saved_unchanged=page.evaluate("""async (expected)=>{
      const scan=await import('/src/services/documentScanner.ts');
      const encode=async b=>await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result.split(',')[1]);r.onerror=rej;r.readAsDataURL(b);});
      for(const id of ['synthetic-print','synthetic-print-2']){
       const p=await scan.getScan(id);
       if(!p||p.filter!=='color'||await encode(p.original)!==expected.original||await encode(p.processed)!==expected.saved)return false;
      }
      return true;
    }""",{"saved":result["saved"],"original":base64.b64encode(source).decode()})
    assert saved_unchanged
    # Verify landscape screen is still usable, with the same real preview.
    page.set_viewport_size({"width":844,"height":390})
    preview.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT/"landscape-print-preview.png"))
    page.reload(wait_until="domcontentloaded")
    page.get_by_role("button",name="Đóng camera về trang chính").click()
    page.get_by_role("button",name="Thư viện",exact=True).click()
    page.get_by_role("button",name="Quét tài liệu / CCCD").click()
    page.get_by_alt_text("TEST - synthetic only",exact=True).wait_for(timeout=15000)
    page.get_by_role("button",name="Chọn tất cả",exact=True).click()
    select=page.get_by_role("combobox",name="Chất lượng bản in PDF")
    assert select.input_value()=="saved"
    select.select_option("print-gray")
    page.get_by_text("Tinh chỉnh bản in",exact=True).click()
    assert page.get_by_role("slider",name="Làm sạch nền / rõ chữ").input_value()=="55"
    assert page.get_by_role("slider",name="Độ nét thủ công").input_value()=="42"
    assert page.get_by_role("combobox",name="Độ phân giải PDF").input_value()=="standard"
    page.get_by_role("button",name="Mặc định",exact=True).click()
    assert page.get_by_role("slider",name="Làm sạch nền / rõ chữ").input_value()=="100"
    assert page.get_by_role("checkbox",name="Độ nét tự động",exact=True).is_checked()
    browser.close()
assert result["dims"]==[W,H] and result["grayDims"]==[W,H],result["dims"]
assert max(result["previewDims"])<=760
assert result["customDims"]==[2200,1388],result["customDims"]
for mode in ["saved","color","gray","preview","custom"]:
    data=base64.b64decode(result[mode]);(OUT/(mode+".jpg")).write_bytes(data)
    image=Image.open(io.BytesIO(data));assert PAYLOAD in decode(image),mode
    print("PASS real JPEG QR",mode,image.size,len(data))
pdf=base64.b64decode(result["pdf"]);(OUT/"synthetic-print-A4.pdf").write_bytes(pdf)
doc=fitz.open(stream=pdf,filetype="pdf")
assert len(doc)==2
count=0
for p in doc:
    images=p.get_image_info(xrefs=True)
    for img in images:
        rect=fitz.Rect(img["bbox"])
        assert abs(rect.width*25.4/72-85.60)<.02 and abs(rect.height*25.4/72-53.98)<.02
        pix=p.get_pixmap(matrix=fitz.Matrix(300/72,300/72),clip=rect,alpha=False)
        raster=Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
        assert PAYLOAD in decode(raster),f"QR print raster card {count+1}"
        count+=1
    p.get_pixmap(matrix=fitz.Matrix(1,1),alpha=False).save(str(OUT/f"A4-page-{p.number+1}.png"))
assert count==6
print("PASS real PDF 2 A4 pages, six cards 85.60×53.98 mm, all six QR decode at 300 dpi")
ui_doc=fitz.open(OUT/"synthetic-ui-custom.pdf")
ui_count=0
custom_bytes=base64.b64decode(result["custom"])
for p in ui_doc:
    for img in p.get_image_info(xrefs=True):
        assert (img["width"],img["height"])==(2200,1388)
        assert ui_doc.xref_stream_raw(img["xref"])==custom_bytes
        rect=fitz.Rect(img["bbox"])
        assert abs(rect.width*25.4/72-85.60)<.02 and abs(rect.height*25.4/72-53.98)<.02
        raster=p.get_pixmap(matrix=fitz.Matrix(300/72,300/72),clip=rect,alpha=False)
        assert PAYLOAD in decode(Image.frombytes("RGB",(raster.width,raster.height),raster.samples))
        ui_count+=1
assert ui_count==2,ui_count
print("PASS actual UI PDF export with custom settings, two exact JPEGs and QR decode 2/2 at 300 dpi; source and saved JPEG unchanged")
print("PASS actual scanner UI at 390×844 and 844×390, page chooser, saved/print comparison, stored profile reload, opt-in only, reset")
print("Elapsed real Canvas + PDF (desktop headless):",result["elapsedMs"],"ms")
