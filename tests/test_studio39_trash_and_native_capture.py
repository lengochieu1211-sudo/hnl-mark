#!/usr/bin/env python3
"""Regression of TEST39 media preservation, native capture and safe delete behavior.
Source contract only: file bytes and Android Camera app require runtime testing."""
from pathlib import Path
r=Path(__file__).resolve().parents[1]
read=lambda p:(r/p).read_text(encoding='utf8')
storage=read('studio-ui/src/services/mediaStorage.ts')
app=read('studio-ui/src/App.tsx')
lib=read('studio-ui/src/components/library/LibraryScreen.tsx')
cam=read('studio-ui/src/components/camera/CameraApkScreen.tsx')
scan=read('studio-ui/src/components/scanner/DocumentScannerScreen.tsx')
native=read('android/app/src/main/java/vn/hnl/xaydung/hnlmark/MainActivity.java')
xml=read('android/app/src/main/res/xml/share_paths.xml')
assert "indexedDB.open(NAME,2)" in storage
assert "db.createObjectStore(TRASH,{keyPath:'id'})" in storage
for mark in ("db.transaction([STORE,TRASH],'readwrite')",'trash.put({...row,deletedAt}',
             'active.delete(id);','active.add(original);','trash.delete(id);',
             'row.deletedAt>=RETENTION_MS','export async function restoreTrashedMedia'):
 assert mark in storage,mark
assert 'listTrashedMedia' in app and 'restoreTrashedMedia' in app
assert 'onRestoreTrash={handleRestoreTrash}' in app and 'onPurgeExpiredTrash={handlePurgeExpiredTrash}' in app
assert 'Thùng rác / Khôi phục' in lib and 'Dọn các tệp quá 7 ngày' in lib
assert 'window.confirm' in lib and 'onRestoreTrash([it.id])' in lib
assert 'captureStampCode(' in cam
assert 'captureStampCode(' in app
assert 'photoCodeSeq:nextPhotoSerialSequence' in app
assert 'idCardLayout:idCardPrintSize?idCardLayout:undefined' in scan
assert 'idCardPrintSize&&<IdCardPrintSettings' in scan
assert 'createScannerPdf(imgs,pdfOptions)' in scan
assert '85,60 × 53,98 mm' in read('studio-ui/src/components/scanner/IdCardPrintSettings.tsx')
assert 'MediaStore.ACTION_IMAGE_CAPTURE' in native and 'params.isCaptureEnabled()' in native
assert 'pendingScanCaptureUri' in native and 'FileProvider.getUriForFile' in native
assert 'pendingScanCaptureFile.length()>0' in native
assert 'hnlmark_scan_capture' in xml
print('PASS TEST39 source: reversible 7-day trash, serial code, real native camera fallback, physical CCCD size')

# A failed stamped write must never publish the uncommitted derivative.
capture=app.split('const handleCapturePhoto = async')[1].split('const handleSaveVideo')[0]
assert capture.index('await storeMedia(newPhoto)')<capture.index('await storeMedia(derived)')<capture.index('item=derived;')<capture.index('setMediaItems(')
assert 'URL.revokeObjectURL(derived.url);throw error' in capture
single=storage.split('export async function storeMedia(')[1].split('export async function storeMediaBatchNew')[0]
assert 'if(!blob.size)throw' in single and 'if(item.stampedBlob&&!item.stampedBlob.size)throw' in single
writer=storage.split('async function writeRows(')[1].split('type TrashRow=')[0]
assert 'await writeRows(db,[{id:item.id,meta,blob,stampedBlob:item.stampedBlob}],false)' in single
assert 'tx.onabort=()=>reject' in writer and 'tx.oncomplete=()=>resolve()' in writer
assert 'await write(await byteRows(rows))' in writer and 'if(!blobSerializationFailure(error))throw error' in writer
bridge=read('studio-ui/src/services/deviceBridge.ts')
assert bridge.count('if(!blob.size)throw')==2
print('PASS single-media commit gate, abort handling, and empty save/share guards (source contract)')

# First-write failure: retain original outside persisted library, block exit and allow retry.
assert 'retainFailedCapture(newPhoto,error);throw error' in app
assert 'retainFailedCapture(newVideo,error);throw error' in app
assert 'recoveryRef.current=item;setRecoveryItem(item)' in app
assert 'if(recoveryRef.current){e.preventDefault();e.returnValue=' in app
assert 'if(recoveryRef.current)throw Error' in app
recovery=app.split('const recoverCapture=async')[1].split('// Never show a captured original')[0]
assert recovery.index('await storeMedia(item)')<recovery.index('setMediaItems(')<recovery.index('clearRecovery(item,true)')
assert 'await saveToDevice(item.rawBlob' in recovery and 'if(android){clearRecovery(item,false)' in recovery
assert 'else{setRecoveryDownloaded(true)' in recovery
assert 'recoveryBusyRef.current=true' in recovery and 'finally{recoveryBusyRef.current=false' in recovery
assert 'Chụp hoặc lưu ảnh chưa hoàn tất' in cam
print('PASS first-write capture recovery wiring: retain, retry, exit guard, explicit browser download confirmation (source contract)')
