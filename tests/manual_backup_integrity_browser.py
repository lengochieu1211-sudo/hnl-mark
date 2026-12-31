"""Actual UI restore/duplicate-click guard using anonymous synthetic archives."""
import io,json,hashlib,os,sys,struct,zipfile
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
OUT=Path(sys.argv[1]);OUT.mkdir(parents=True,exist_ok=True)
URL=os.environ.get('HNL_TEST_URL','http://127.0.0.1:4173/')
im=Image.new('RGB',(160,210),(220,209,169));b=io.BytesIO();im.save(b,'PNG');png=b.getvalue();b=io.BytesIO();im.save(b,'JPEG');jpeg=b.getvalue()
date='2026-12-31T05:00:00Z'
meta=dict(id='demo',title='Giấy sao lưu',kind='photo',origin='saved-project',createdAt=date,resolutionLabel='160 × 210',sizeLabel='demo',location='',coordinates='',photoCode='001',customNote='',templateId='timemark',
 edits=dict(cropRatio='free',centeredFrame=False,rotationDeg=0,flipHorizontal=False,brightness=100,contrast=100,saturation=100))
project=dict(app='HNLMark',format=1,items=[dict(name='media/0000.png',mime='image/png',size=len(png),meta=meta)])
scan=dict(format='hnlmark-scan-backup-v1',folders=[dict(id='a',name='Giấy kiểm thử',createdAt=1)],pages=[dict(id='one',folderId='a',name='Mẫu scan',originalPath='original/one.bin',processedPath='processed/one.jpg',originalType='image/png',corners=[dict(x=.015,y=.015),dict(x=.985,y=.015),dict(x=.985,y=.985),dict(x=.015,y=.985)],filter='color',sharpness='off',detectionConfidence='estimated',createdAt=1,order=1)])
def create(name,manifest,files):
 path=OUT/name
 with zipfile.ZipFile(path,'w',compression=zipfile.ZIP_STORED) as z:
  z.writestr('manifest.json',json.dumps(manifest,ensure_ascii=False))
  for k,v in files.items():z.writestr(k,v)
 return path
def corrupt(src,key,name):
 with zipfile.ZipFile(src) as z:offset=z.getinfo(key).header_offset
 data=bytearray(src.read_bytes());n,e=struct.unpack_from('<HH',data,offset+26);data[offset+30+n+e]^=255
 p=OUT/name;p.write_bytes(data);return p
media=create('backup-qa-original.zip',project,{'media/0000.png':png})
media_bad=corrupt(media,'media/0000.png','backup-qa-corrupt-media.zip')
scans=create('backup-qa-scan.zip',scan,{'original/one.bin':png,'processed/one.jpg':jpeg})
scan_bad=corrupt(scans,'processed/one.jpg','backup-qa-corrupt-scan.zip')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('HNL_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
 ctx=browser.new_context(viewport={'width':393,'height':852},service_workers='block',permissions=['camera'],accept_downloads=True)
 page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(URL,wait_until='domcontentloaded')
 page.get_by_role('button',name='Đóng camera về trang chính').click()
 page.get_by_role('navigation',name='Điều hướng chính').get_by_role('button',name='Thư viện',exact=True).click()
 lib=page.locator('[data-hnl-screen="library"]')
 inp=lib.locator('input[accept=".zip,application/zip"]')
 inp.set_input_files(str(media))
 page.get_by_text('Đã khôi phục ZIP vào thư viện, giữ nguyên dữ liệu cũ.',exact=True).wait_for()
 def media_rows():
  return page.evaluate("""async()=>{const s=await import('/src/services/mediaStorage.ts');return Promise.all((await s.loadMedia()).map(async p=>({id:p.id,title:p.title,sha:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await p.rawBlob.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('')})))}""")
 first=media_rows();assert len(first)==1 and first[0]['sha']==hashlib.sha256(png).hexdigest()
 inp.set_input_files(str(media_bad))
 page.get_by_text('Không thể khôi phục ZIP:',exact=False).wait_for()
 assert media_rows()==first
 page.screenshot(path=str(OUT/'backup-qa-media-crc-rejected.png'))
 # Same-frame double export clicks must create exactly one download.
 page.get_by_role('button',name='Menu lưu, chia sẻ và sao lưu',exact=True).click()
 page.get_by_text('Sao lưu dự án ZIP (bao gồm ảnh/video gốc)',exact=True).click()
 sheet=page.get_by_role('dialog',name='Lưu và chia sẻ',exact=True)
 sheet.get_by_role('button',name='Tệp gốc và sao lưu · Tùy chọn nâng cao',exact=True).click()
 backup=sheet.get_by_role('button',name='Sao lưu dự án ZIP (1)',exact=True)
 downloads=[];page.on('download',lambda d:downloads.append(d))
 with page.expect_download(timeout=30000):
  backup.evaluate('(b)=>{b.click();b.click();}')
 page.get_by_text('Đã tạo ZIP bao gồm ảnh/video GỐC và dữ liệu chỉnh sửa.',exact=True).wait_for()
 page.wait_for_timeout(250);assert len(downloads)==1,len(downloads)
 sheet.get_by_role('button',name='Đóng',exact=True).click()
 page.get_by_role('button',name='Quét tài liệu / CCCD').click()
 scanner=page.locator('[data-hnl-document-scanner]')
 scan_input=scanner.locator('input[accept=".zip,application/zip"]')
 scan_input.set_input_files(str(scans))
 page.get_by_text('Đã khôi phục 1 ảnh quét; giữ nguyên dữ liệu trước đó.',exact=True).wait_for()
 def scan_rows():
  return page.evaluate("""async()=>{const s=await import('/src/services/documentScanner.ts');const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('');return Promise.all((await s.listScans()).map(async p=>({id:p.id,original:await sha(p.original),processed:await sha(p.processed),mime:p.processed.type})));}""")
 good=scan_rows();assert len(good)==1 and good[0]['original']==hashlib.sha256(png).hexdigest() and good[0]['processed']==hashlib.sha256(jpeg).hexdigest() and good[0]['mime']=='image/jpeg'
 scan_input.set_input_files(str(scan_bad))
 page.get_by_text('ZIP không hợp lệ: CRC hoặc kích thước không khớp:',exact=False).wait_for()
 assert scan_rows()==good
 scanner.get_by_role('button',name='Khôi phục ZIP',exact=True).scroll_into_view_if_needed()
 page.screenshot(path=str(OUT/'backup-qa-scan-crc-rejected.png'))
 assert not errors,errors
 print('PASS UI media/scan backup restore exact SHA, CRC rejection leaves old DB unchanged, double-click yields one ZIP')
 browser.close()
