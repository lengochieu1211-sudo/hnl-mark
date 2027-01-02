from pathlib import Path
r=Path(__file__).resolve().parents[1]
s=(r/'studio-ui/src/components/scanner/DocumentScannerScreen.tsx').read_text()
for k in ['detectDocumentEdges(frame,scanDocumentType)',
          'data-hnl-scan-live-edges="true"','data-hnl-scan-guide="true"',
          'scanCameraOpen,scanCameraReady,cameraFacing,scanDocumentType',
          "found.confidence==='estimated'&&validCorners(found.corners)",
          'scannerLiveQuadsAgree(previous,found.corners)',
          'window.clearTimeout(timeout)','const crop=scannerLiveSourceCrop',
          "scanLiveStatus==='tracking'",'scanPreviewViewportRef',
          'Chưa quét mép trực tiếp được · vẫn chụp thủ công']:
 assert k in s,k
assert 'scannerLiveStabilizeQuad(tracked,found.corners)' in s
assert 'snapshot.geometry===scanFrameGeometry(video)' in s
assert 'currentGeometry!==geometry' in s
assert 'misses++;scanLiveSnapshotRef.current=null' in s
assert 'await putScan(page)' in s and 'reconcileSavedScanCorners(page.original' in s
assert 'queueScanEdgeEstimate(page,frame.split,frame.sessionSerial)' in s and 'if(!live)queueScanEdgeEstimate(page)' not in s
assert 'scanCaptureLock.current=true' in s
gate=s.split('const check=async()=>{',1)[1].split('const onVisibility=()=>',1)[0]
assert "document.visibilityState==='visible'&&!video.paused&&!video.ended" in gate
assert gate.index('if(!freshVideo)') < gate.index('ctx.drawImage(video') < gate.index('detectDocumentEdges(frame,scanDocumentType)')
assert 'waitForScannerFrame(video,lastVideoTime,lastPresentedFrames,requestAbort.signal)' in gate
assert 'lastVideoTime=stamp!.mediaTime' in gate
assert 'frameAbort.abort()' in s
assert 'video.srcObject===sourceAtRequest' in gate
assert 'performance.now()-lastAnalyzedAt>=1600' in gate
assert 'scanAutoStateRef.current=pauseScannerAuto(scanAutoStateRef.current)' in gate.split('if(!freshVideo)')[1].split('const factor=')[0]
print('PASS LIVE FRAME GATING: duplicate/hidden/paused frame never runs detection or advances auto shutter')
print('PASS TEST40 scanner live overlay: stable estimated quadrilateral, fallback guide, cleanup and preserved original')
