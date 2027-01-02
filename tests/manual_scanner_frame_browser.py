"""Exercise the same production frame gate against a real, deliberately frozen MediaStream."""
from pathlib import Path
import json, os, sys
from playwright.sync_api import sync_playwright

out=Path(sys.argv[1] if len(sys.argv)>1 else "scanner-print-evidence")
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    options={"headless":True,"args":["--autoplay-policy=no-user-gesture-required"]}
    if os.getenv("HNL_CHROMIUM"): options["executable_path"]=os.environ["HNL_CHROMIUM"]
    browser=p.chromium.launch(**options)
    page=browser.new_page()
    page.goto("http://127.0.0.1:4173/",wait_until="domcontentloaded")
    result=page.evaluate("""async()=>{
      const {waitForScannerFrame}=await import('/src/services/scannerLiveEdges.ts');
      const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
      const ctx=canvas.getContext('2d');
      const video=document.createElement('video');video.muted=true;video.playsInline=true;
      Object.assign(video.style,{position:'fixed',top:'0',left:'0',width:'320px',height:'240px',zIndex:'999999'});
      document.body.append(video);
      if(!canvas.captureStream||!video.requestVideoFrameCallback)throw Error('Chromium fixture frame API required');
      const stream=canvas.captureStream(0),track=stream.getVideoTracks()[0];video.srcObject=stream;
      const controller=new AbortController();
      const emit=(color)=>{ctx.fillStyle=color;ctx.fillRect(0,0,320,240);track.requestFrame();};
      const delay=ms=>new Promise(r=>setTimeout(r,ms));
      try{
        emit('#eeeeee');const playing=video.play();
        // Bootstrap playback; then only emit exactly one frame for each test.
        await delay(100);emit('#dddddd');
        await Promise.race([playing,delay(3000).then(()=>{throw Error('Synthetic video did not start');})]);
        let pending=waitForScannerFrame(video,-1,-1,controller.signal,1500);
        await delay(50);emit('#ffffff');const first=await pending;
        if(!first||first.kind!=='presented')throw Error('First emitted frame not presented');
        // No requestFrame() here. Playback need not stop for the gate to expire.
        await delay(120);
        const frozen=await waitForScannerFrame(video,first.mediaTime,first.presentedFrames,controller.signal,400);
        if(video.paused||!track||track.readyState!=='live'||frozen!==null)throw Error('Frozen live stream advanced frame evidence');
        pending=waitForScannerFrame(video,first.mediaTime,first.presentedFrames,controller.signal,1500);
        await delay(50);emit('#aaffaa');const resumed=await pending;
        if(!resumed||resumed.presentedFrames<=first.presentedFrames)throw Error('New frame did not resume analysis');
        const aborted=new AbortController();pending=waitForScannerFrame(video,resumed.mediaTime,resumed.presentedFrames,aborted.signal,1000);
        aborted.abort();if(await pending!==null)throw Error('Frame wait failed to cancel');
        return {first:first.presentedFrames,resumed:resumed.presentedFrames,frozenResult:frozen,streamWasUnpaused:true};
      }finally{controller.abort();stream.getTracks().forEach(t=>t.stop());video.remove();}
    }""")
    print("PASS actual Chromium freeze/resume/cancel: "+json.dumps(result),flush=True)
    (out/"frame-gate-observation.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
    browser.close()
