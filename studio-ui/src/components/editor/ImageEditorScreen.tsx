import {mediaStampCode} from '../../services/timemarkSerial';
import {DisclosureChevron,DisclosureSummary} from '../common/DisclosureHeader';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  Crop,
  FlipHorizontal2,
  Move,
  RotateCcw,
  RotateCw,
  Undo2,
  Eraser,
  Check,
  X,
} from 'lucide-react';
import { CropRatio, ImageEdits, MediaItem, WatermarkConfig, SmartEraseDirection } from '../../types/hnl';
import {createEditorBaseCanvas,createEditorErasedCanvas,createEditorGeometryCanvas,hasPhotoEnhance,clampSmartRect,PHOTO_FILTERS,photoFilterCss,HD_CONTROLS,resolvePhotoEnhance,photoEnhanceKey} from '../../services/smartErase';
import { DEFAULT_IMAGE_EDITS } from '../../data/mockMedia';
import { WatermarkOverlay } from '../watermark/WatermarkOverlay';
import {editedRasterSize} from '../../services/stampPreviewGeometry';

interface ImageEditorScreenProps {
  media: MediaItem;
  watermarkConfig: WatermarkConfig;
  onUpdateEdits: (mediaId: string, nextEdits: ImageEdits) => void;
  onUpdateWatermarkPos: (pos: { xPct: number; yPct: number }) => void;
}

const CROP_OPTIONS: { id: CropRatio; label: string }[] = [
  { id: 'free', label: 'Tự do' },
  { id: '1:1', label: '1:1' },
  { id: '4:3', label: '4:3' },
  { id: '3:4', label: '3:4' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
];

export const ImageEditorScreen: React.FC<ImageEditorScreenProps> = ({
  media,
  watermarkConfig,
  onUpdateEdits,
  onUpdateWatermarkPos,
}) => {
  const [history, setHistory] = useState<ImageEdits[]>([]);
  const [previewHeightPx, setPreviewHeightPx] = useState<number>(300);
  const [zoom, setZoom] = useState<number>(1);
  const [showCropMenu, setShowCropMenu] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'crop' | 'color' | 'erase'>('crop');
  const [eraseDirection,setEraseDirection]=useState<SmartEraseDirection>('auto');
  const [eraseRect,setEraseRect]=useState<{x:number;y:number;w:number;h:number}|null>(null);
  const eraseStart=useRef<{x:number;y:number}|null>(null);
  const [erasePreviewUrl,setErasePreviewUrl]=useState<string>('');
  const [basePreview,setBasePreview]=useState<{mediaId:string;original:Blob|undefined;url:string;canvas:HTMLCanvasElement}|null>(null);
  const photoCanvasRef=useRef<HTMLCanvasElement|null>(null);
  const [imageSize,setImageSize]=useState<{w:number;h:number}>({w:4,h:3});
  const [sourceSize,setSourceSize]=useState<{mediaId:string;width:number;height:number}|null>(null);
  const [eraseError,setEraseError]=useState('');
  const [previewBox,setPreviewBox]=useState({left:0,top:0,width:0,height:0});


  const canvasRef = useRef<HTMLDivElement | null>(null);
  const imageRectRef=useRef<HTMLDivElement|null>(null);
  const [stageSize,setStageSize]=useState({w:0,h:0});
  useEffect(()=>{
    const el=canvasRef.current;if(!el)return;
    const sync=()=>setStageSize({w:el.clientWidth,h:el.clientHeight});sync();
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(sync):null;
    observer?.observe(el);return()=>observer?.disconnect();
  },[]);
  const pinchStartRef = useRef<number | null>(null);
  const pinchZoomRef = useRef<number>(1);

  const edits = media.edits;
  // One bounded source decode per original; rotations and flips reuse its
  // pixels, instead of revoking and JPEG-encoding both previews per click.
  const sourceKey=media.rawBlob||media.url;
  const usableBase=basePreview?.mediaId===media.id&&
    (media.rawBlob?basePreview.original===media.rawBlob:basePreview.url===media.url)?basePreview.canvas:null;
  useEffect(()=>{
    let cancelled=false;
    setSourceSize(null);setBasePreview(null);
    if(media.kind!=='photo')return;
    const load=async()=>{
      const source=media.rawBlob||await(await fetch(media.url)).blob();
      const bitmap=await createImageBitmap(source);
      try{if(!cancelled){
        const canvas=createEditorBaseCanvas(bitmap);
        setSourceSize({mediaId:media.id,width:bitmap.width,height:bitmap.height});
        setBasePreview({mediaId:media.id,original:media.rawBlob,url:media.url,canvas});
      }}finally{bitmap.close();}
    };
    void load().catch(e=>{if(!cancelled)setEraseError('Không mở được ảnh xem trước: '+String(e));});
    return()=>{cancelled=true;};
  },[media.id,media.kind,sourceKey]);
  const eraseKey=JSON.stringify(edits.smartErase||[]);
  const eraseResult=useMemo(()=>{
    if(!usableBase)return {canvas:null,error:''};
    try{return {canvas:createEditorErasedCanvas(usableBase,edits),error:''};}
    catch(e){return {canvas:null,error:'Không tạo được ảnh xem trước: '+String(e)};}
  },[usableBase,eraseKey]);
  const erased=eraseResult.canvas;
  useEffect(()=>{if(eraseResult.error)setEraseError(eraseResult.error);},[eraseResult.error]);
  // Swatches retain their unrotated source thumbnail. Encoding is only
  // repeated when the selected source or actual erase operations change.
  useEffect(()=>{
    let disposed=false,url='';
    if(!erased){setErasePreviewUrl('');return;}
    erased.toBlob(blob=>{if(disposed||!blob)return;url=URL.createObjectURL(blob);setErasePreviewUrl(url);},'image/jpeg',.88);
    return()=>{disposed=true;if(url)URL.revokeObjectURL(url);};
  },[erased]);
  const geometryKey=JSON.stringify([edits.cropRatio,edits.rotationDeg,edits.flipHorizontal]);
  const hdKey=photoEnhanceKey(edits);
  const geometryEdits={...edits,brightness:100,contrast:100,saturation:100,photoFilter:'original',filterStrength:0,enhance:{skinBright:0,skinSmooth:0,sharpness:0,denoise:0,clarity:0,shadows:0}};
  const enhancedEdits={...geometryEdits,enhance:resolvePhotoEnhance(edits)};
  const paint=(source:HTMLCanvasElement)=>{
    const canvas=photoCanvasRef.current;if(!canvas)return;
    if(canvas.width!==source.width)canvas.width=source.width;
    if(canvas.height!==source.height)canvas.height=source.height;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,0,0);
    setImageSize(old=>old.w===source.width&&old.h===source.height?old:{w:source.width,h:source.height});
  };
  // Draw geometry synchronously before the next paint; expensive HD is
  // delayed and cancelled on rapid geometry/slider changes.
  useLayoutEffect(()=>{
    if(!erased)return;
    try{paint(activeTab==='erase'?erased:createEditorGeometryCanvas(erased,geometryEdits));setEraseError('');}
    catch(e){setEraseError('Không tạo được preview chỉnh ảnh: '+String(e));}
  },[erased,geometryKey,hdKey,activeTab]);
  useEffect(()=>{
    if(!erased||activeTab==='erase'||!hasPhotoEnhance(edits))return;
    const timer=window.setTimeout(()=>{
      try{paint(createEditorGeometryCanvas(erased,enhancedEdits));}
      catch(e){setEraseError('Không áp dụng được làm đẹp ảnh xem trước: '+String(e));}
    },120);
    return()=>window.clearTimeout(timer);
  },[erased,geometryKey,hdKey,activeTab]);

  // Map touch/pen/mouse precisely to the visible object-contain image pixels.
  const pointAt=(event:React.PointerEvent<HTMLDivElement>)=>{
    const stage=event.currentTarget.getBoundingClientRect();
    const scale=Math.min(stage.width/imageSize.w,stage.height/imageSize.h);
    const w=imageSize.w*scale,h=imageSize.h*scale;
    const left=(stage.width-w)/2,top=(stage.height-h)/2;
    const x=Math.max(0,Math.min(1,(event.clientX-stage.left-left)/w));
    const y=Math.max(0,Math.min(1,(event.clientY-stage.top-top)/h));
    setPreviewBox({left,top,width:w,height:h});
    return {x,y};
  };
  const beginErase=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(activeTab!=='erase'||media.kind!=='photo')return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const pt=pointAt(event);eraseStart.current=pt;
    setEraseRect({x:pt.x,y:pt.y,w:0,h:0});
  };
  const moveErase=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(!eraseStart.current)return;
    const pt=pointAt(event),start=eraseStart.current;
    setEraseRect({x:Math.min(pt.x,start.x),y:Math.min(pt.y,start.y),w:Math.abs(pt.x-start.x),h:Math.abs(pt.y-start.y)});
  };
  const endErase=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(!eraseStart.current)return;
    moveErase(event);eraseStart.current=null;
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const applyErase=()=>{
    if(!eraseRect||eraseRect.w<.004||eraseRect.h<.004)return;
    setEraseError('');
    const rect=clampSmartRect(eraseRect);
    commitEdits({smartErase:[...(edits.smartErase||[]),{rect,direction:eraseDirection}]});
    setEraseRect(null);
  };


  // Synchronous draft reference prevents repeated taps in the same React
  // frame from reading a stale rotation/flip or dropping undo steps.
  const latestEditRef=useRef({id:media.id,prop:edits,value:edits});
  const historyRef=useRef<ImageEdits[]>([]);
  if(latestEditRef.current.id!==media.id){
    latestEditRef.current={id:media.id,prop:edits,value:edits};historyRef.current=[];
  }else if(latestEditRef.current.prop!==edits){
    latestEditRef.current.prop=edits;latestEditRef.current.value=edits;
  }
  const remember=(value:ImageEdits)=>{
    historyRef.current=[...historyRef.current.slice(-15),value];setHistory(historyRef.current);
  };
  const publish=(value:ImageEdits)=>{
    latestEditRef.current.value=value;onUpdateEdits(media.id,value);
  };
  const commitEdits=(patch:Partial<ImageEdits>|((current:ImageEdits)=>Partial<ImageEdits>))=>{
    const current=latestEditRef.current.value;remember(current);
    publish({...current,...(typeof patch==='function'?patch(current):patch)});
  };
  const handleUndo=()=>{
    const prev=historyRef.current.at(-1);if(!prev)return;
    historyRef.current=historyRef.current.slice(0,-1);setHistory(historyRef.current);publish(prev);
  };
  const handleResetOriginal=()=>{
    remember(latestEditRef.current.value);setZoom(1);publish({...DEFAULT_IMAGE_EDITS});
  };
  useEffect(()=>{setHistory(historyRef.current);},[media.id]);

  const resizeDrag=useRef<{id:number;startY:number;startH:number}|null>(null);
  const handleResizeDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeDrag.current={id:e.pointerId,startY:e.clientY,startH:previewHeightPx};
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      pinchStartRef.current = dist;
      pinchZoomRef.current = zoom;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      const next = Math.min(3.5, Math.max(1, pinchZoomRef.current * (dist / pinchStartRef.current)));
      setZoom(Number(next.toFixed(2)));
    }
  };

  const cropBoxAspect = () => {
    if (edits.cropRatio === '1:1') return 'aspect-square w-[68%] max-h-[84%]';
    if (edits.cropRatio === '4:3') return 'aspect-[4/3] w-[82%] max-h-[86%]';
    if (edits.cropRatio === '3:4') return 'aspect-[3/4] h-[84%] max-w-[78%]';
    if (edits.cropRatio === '16:9') return 'aspect-video w-[88%] max-h-[82%]';
    if (edits.cropRatio === '9:16') return 'aspect-[9/16] h-[86%] max-w-[65%]';
    return 'w-[90%] h-[86%]';
  };

  const scaleToFit=Math.min(stageSize.w/Math.max(1,imageSize.w),stageSize.h/Math.max(1,imageSize.h));
  const fittedW=Math.max(0,imageSize.w*scaleToFit),fittedH=Math.max(0,imageSize.h*scaleToFit);
  const imageRect={left:(stageSize.w-fittedW)/2,top:(stageSize.h-fittedH)/2,width:fittedW,height:fittedH};
  const stampReferenceSize=sourceSize?.mediaId===media.id
    ?editedRasterSize(sourceSize.width,sourceSize.height,edits)
    :{width:imageSize.w,height:imageSize.h};

  return (
    <div data-hnl-screen="editor" className="px-4 py-3 space-y-3.5 max-w-4xl mx-auto">
      {/* Top Toolbar: Title + Undo / Reset Original */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 basis-[140px]">
          <h1 className="text-[16px] font-semibold text-[#F8FAFC]">Chỉnh sửa ảnh</h1>
          <p className="text-[11px] text-[#94A3B8] break-words">
            Giữ nguyên ảnh gốc · Kéo dấu trực tiếp hoặc chụm 2 ngón để zoom ({zoom.toFixed(1)}×)
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleUndo}
            className="min-h-[40px] px-3 rounded-xl bg-[#111C30] border border-white/[0.08] text-xs font-medium text-[#F8FAFC] disabled:opacity-40 flex items-center gap-1.5"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>Hoàn tác</span>
          </button>
          <button
            type="button"
            onClick={handleResetOriginal}
            className="min-h-[40px] px-3 rounded-xl bg-[#111C30] border border-white/[0.08] text-xs font-medium text-[#E2B74B] flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Khôi phục gốc</span>
          </button>
        </div>
      </div>

      {/* Large Resizable Preview Canvas */}
      <div className="rounded-2xl overflow-hidden bg-[#070E1A] border border-white/[0.09]">
        <div
          ref={canvasRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onPointerDown={beginErase}
          onPointerMove={moveErase}
          onPointerUp={endErase}
          onPointerCancel={e=>{endErase(e);eraseStart.current=null;}}
          onWheel={(e) => {
            const next = Math.min(3.5, Math.max(1, zoom + (e.deltaY < 0 ? 0.12 : -0.12)));
            setZoom(Number(next.toFixed(2)));
          }}
          style={{ height: `${previewHeightPx}px` }}
          className={`relative w-full overflow-hidden bg-[#04070E] flex items-center justify-center ${activeTab==='erase'?'touch-none':media.kind==='video'?'touch-auto':'touch-none'}`}
        >
          {media.kind==='video' ? <video src={media.url} controls playsInline preload="metadata" className="w-full h-full object-contain" /> :
            <div ref={imageRectRef} className="absolute overflow-hidden" style={{
              left:imageRect.left,top:imageRect.top,width:imageRect.width,height:imageRect.height,
              transform:`scale(${activeTab==='erase'?1:zoom})`,transition:'transform 140ms ease-out',transformOrigin:'center center'
            }}>
              {erased?<canvas ref={photoCanvasRef} role="img" aria-label={media.title}
                data-hnl-editor-preview="true" data-rotation={edits.rotationDeg} data-flip={edits.flipHorizontal?'1':'0'}
                style={{filter:activeTab==='erase'?'none':photoFilterCss(edits)}}
                className="w-full h-full pointer-events-none"/>:
                <div className="w-full h-full flex items-center justify-center text-xs text-[#94A3B8]" role="status">{eraseError||'Đang mở ảnh…'}</div>}
              {activeTab!=='erase'&&<WatermarkOverlay
                config={watermarkConfig}
                orientationDeg={media.orientationDeg||0}
                photoCode={mediaStampCode(watermarkConfig.templateId,media)}
                referenceSize={stampReferenceSize}
                draggable
                containerRef={imageRectRef}
                onDragPositionChange={onUpdateWatermarkPos}/>} 
            </div>}
          {activeTab==='erase'&&eraseRect&&(
            <div className="absolute pointer-events-none border-2 border-dashed border-[#FBD35B] bg-[#FBD35B]/15"
              style={{left:previewBox.left+eraseRect.x*previewBox.width,
                top:previewBox.top+eraseRect.y*previewBox.height,
                width:eraseRect.w*previewBox.width,height:eraseRect.h*previewBox.height}} />
          )}

          {/* Visual Crop Ratio Guide Overlay */}
          {activeTab!=='erase' && (edits.cropRatio !== 'free' || showCropMenu) && (
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div
                className={`${cropBoxAspect()} border border-[#E2B74B]/90 shadow-[0_0_0_9999px_rgba(4,7,14,0.45)] transition-all duration-150`}
              />
            </div>
          )}

          {/* Subtle drag hint */}
          <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md bg-black/60 text-[11px] text-[#E2B74B] flex items-center gap-1 pointer-events-none">
            {activeTab==='erase'?<Eraser className="w-3 h-3"/>:<Move className="w-3 h-3"/>}
            <span>{activeTab==='erase'?'Kéo khoanh vùng trên ảnh gốc':'Kéo dấu để đổi vị trí'}</span>
          </div>
        </div>

        {/* Drag handle to resize viewport height */}
        <div
          onPointerDown={handleResizeDrag}
          onPointerMove={e=>{const d=resizeDrag.current;if(d?.id===e.pointerId)setPreviewHeightPx(Math.min(500,Math.max(200,Math.round(d.startH+e.clientY-d.startY))));}}
          onPointerUp={()=>{resizeDrag.current=null;}}
          onPointerCancel={()=>{resizeDrag.current=null;}}
          onLostPointerCapture={()=>{resizeDrag.current=null;}}
          role="slider" aria-label="Chiều cao khung chỉnh ảnh" aria-valuemin={200} aria-valuemax={500} aria-valuenow={previewHeightPx} tabIndex={0}
          onKeyDown={e=>{if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();setPreviewHeightPx(v=>e.key==='Home'?200:e.key==='End'?500:Math.min(500,Math.max(200,v+(e.key==='ArrowUp'?20:-20))));}}
          className="h-7 bg-[#0E182B] hover:bg-[#15233D] flex items-center justify-center cursor-ns-resize touch-none border-t border-white/[0.06]"
          title="Kéo để thay đổi kích thước khung xem"
        >
          <span className="w-10 h-1 rounded-full bg-white/25" />
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="grid grid-cols-3 items-stretch gap-2 border-b border-white/[0.08] pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('crop')}
          className={`min-h-11 min-w-0 px-1.5 rounded-lg text-xs font-semibold transition ${
            activeTab === 'crop'
              ? 'bg-[#E2B74B] text-[#060B14]'
              : 'bg-[#111C30] text-[#94A3B8] hover:text-white'
          }`}
        >
          Cắt &amp; Xoay khung
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('color')}
          className={`min-h-11 min-w-0 px-1.5 rounded-lg text-xs font-semibold transition ${
            activeTab === 'color'
              ? 'bg-[#E2B74B] text-[#060B14]'
              : 'bg-[#111C30] text-[#94A3B8] hover:text-white'
          }`}
        >
          Ánh sáng &amp; Màu sắc
        </button>
        <button type="button" onClick={()=>{setActiveTab('erase');setEraseRect(null);}}
          disabled={media.kind!=='photo'} className={`min-h-11 min-w-0 px-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-40 ${
            activeTab==='erase'?'bg-[#E2B74B] text-[#060B14]':'bg-[#111C30] text-[#94A3B8] hover:text-white'}`}>
          <Eraser className="w-4 h-4 shrink-0"/> Xóa thông minh
        </button>
      </div>

      {activeTab === 'erase' ? (
        <section className="rounded-2xl border border-white/10 bg-[#101A2B] p-3 space-y-3" aria-label="Xóa thông minh bằng vá nền offline">
          <p className="text-[12px] text-[#CBD5E1]">Khoanh vùng ngày giờ hoặc vật thể cần xóa trên ảnh gốc, chọn hướng lấy mẫu nền rồi nhấn <strong>Xử lý vùng</strong>. Phù hợp vùng nhỏ, nền ít chi tiết; không phải AI tạo ảnh.</p>
          <label className="flex items-center gap-2 text-[12px]">Vá từ vùng
            <select aria-label="Phương pháp xóa thông minh" value={eraseDirection}
              onChange={e=>setEraseDirection(e.target.value as SmartEraseDirection)}
              className="min-h-10 flex-1 min-w-0 px-3 rounded-xl bg-[#0B1424] border border-white/15">
              <option value="auto">Lân cận (tự chọn hướng)</option>
              <option value="up">Phía trên</option><option value="down">Phía dưới</option>
              <option value="left">Bên trái</option><option value="right">Bên phải</option>
              <option value="blur">Làm mờ vùng chọn</option>
            </select>
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={!eraseRect||eraseRect.w<.004||eraseRect.h<.004}
              onClick={applyErase} className="flex-1 min-h-11 rounded-xl bg-[#E2B74B] text-[#061121] font-bold text-sm disabled:opacity-40 flex justify-center items-center gap-2"><Check size={17}/> Xử lý vùng</button>
            <button type="button" onClick={()=>setEraseRect(null)}
              className="min-h-11 px-3 rounded-xl bg-[#17253D] text-white text-xs flex items-center gap-1"><X size={15}/> Hủy vùng</button>
          </div>
          {eraseError&&<p className="text-xs text-red-300" role="alert">{eraseError}</p>}
          <p className="text-[11px] text-[#94A3B8]">Đã xử lý {edits.smartErase?.length||0} vùng. Dùng Hoàn tác hoặc Khôi phục gốc ở phía trên. Ảnh gốc vẫn giữ riêng trong thư viện và bản ZIP.</p>
        </section>
      ) : activeTab === 'crop' ? (
        <div className="space-y-3">
          {/* Aligned "Tỷ lệ khung cắt" and "Tạo khung giữa" buttons */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => setShowCropMenu((s) => !s)}
              aria-expanded={showCropMenu}
              data-hnl-disclosure-trigger="true"
              className={`hnl-disclosure-trigger px-2 rounded-xl border text-xs font-semibold transition ${
                showCropMenu || edits.cropRatio !== 'free'
                  ? 'bg-[#E2B74B]/18 border-[#E2B74B] text-[#E2B74B]'
                  : 'bg-[#111C30] border-white/[0.08] text-[#F8FAFC]'
              }`}
            >
              <Crop className="w-4 h-4 shrink-0" />
              <span className="hnl-disclosure-title">Tỷ lệ khung cắt</span>
              <DisclosureChevron />
            </button>

            <button
              type="button"
              onClick={() => commitEdits(current=>({centeredFrame:!current.centeredFrame}))}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition ${
                edits.centeredFrame
                  ? 'bg-[#E2B74B]/18 border-[#E2B74B] text-[#E2B74B]'
                  : 'bg-[#111C30] border-white/[0.08] text-[#F8FAFC]'
              }`}
            >
              <AlignCenter className="w-4 h-4 shrink-0" />
              <span className="truncate">Tạo khung giữa</span>
            </button>

            <button
              type="button"
              onClick={() => commitEdits(current=>({rotationDeg:(current.rotationDeg+90)%360}))}
              className="min-h-[44px] px-3 rounded-xl bg-[#111C30] border border-white/[0.08] text-xs font-medium text-[#F8FAFC] flex items-center justify-center gap-2 hover:bg-[#17253D]"
            >
              <RotateCw className="w-4 h-4 shrink-0" />
              <span className="truncate">Xoay 90°</span>
            </button>

            <button
              type="button"
              onClick={() => commitEdits(current=>({flipHorizontal:!current.flipHorizontal}))}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 ${
                edits.flipHorizontal
                  ? 'bg-[#E2B74B]/18 border-[#E2B74B] text-[#E2B74B]'
                  : 'bg-[#111C30] border-white/[0.08] text-[#F8FAFC]'
              }`}
            >
              <FlipHorizontal2 className="w-4 h-4 shrink-0" />
              <span className="truncate">Lật ngang</span>
            </button>
          </div>

          {/* Crop ratio chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 hnl-scroll">
            {CROP_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => commitEdits({ cropRatio: opt.id })}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-mono-tabular font-medium whitespace-nowrap shrink-0 border transition ${
                  edits.cropRatio === opt.id
                    ? 'bg-[#E2B74B] text-[#060B14] border-[#E2B74B] font-semibold'
                    : 'bg-[#111C30] text-[#94A3B8] border-white/[0.08] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-2xl bg-[#111C30] border border-white/[0.08] p-3.5">
          {media.kind==='photo'&&<section className="space-y-2" aria-label="Bộ lọc màu ảnh">
            <div className="flex items-center justify-between"><span className="text-xs font-semibold text-[#F8FAFC]">Bộ lọc màu</span><span className="text-xs text-[#E2B74B]">{PHOTO_FILTERS.find(p=>p.id===(edits.photoFilter||'original'))?.label||'Gốc'}</span></div>
            <div className="flex gap-2 overflow-x-auto pb-2">
              {PHOTO_FILTERS.map(p=><button key={p.id} type="button" aria-pressed={(edits.photoFilter||'original')===p.id}
                onClick={()=>commitEdits({photoFilter:p.id,filterStrength:p.id==='original'?0:100,enhanceVersion:2})}
                className={`shrink-0 w-[64px] rounded-lg p-1 border text-[11px] ${(edits.photoFilter||'original')===p.id?'border-[#E2B74B] text-[#E2B74B]':'border-white/10 text-[#CBD5E1]'}`}>
                <img src={erasePreviewUrl||media.url} alt="" loading="lazy" draggable={false}
                  className="w-full h-[56px] object-cover rounded-md"
                  style={{filter:photoFilterCss({brightness:100,contrast:100,saturation:100,photoFilter:p.id,filterStrength:100})}}/>
                <span className="block mt-1 whitespace-nowrap">{p.label}</span>
              </button>)}
            </div>
            {(edits.photoFilter||'original')!=='original'&&<label className="block text-xs text-[#CBD5E1]">Cường độ bộ lọc · {edits.filterStrength??100}%
              <input type="range" min={0} max={100} step={1} value={edits.filterStrength??100}
                aria-label="Cường độ bộ lọc" onChange={e=>commitEdits({filterStrength:Number(e.target.value)})}
                className="block w-full mt-2 accent-[#E2B74B] h-2"/>
            </label>}
            <details className="rounded-lg border border-white/10 p-2 space-y-2"><DisclosureSummary title="Làm đẹp & HD" />
              {HD_CONTROLS.map(([key,label])=><label key={key} className="block text-xs text-[#CBD5E1]">{label} · {Math.round(resolvePhotoEnhance(edits)[key])}%
                <input type="range" min={0} max={100} value={resolvePhotoEnhance(edits)[key]} aria-label={label} onChange={ev=>commitEdits({enhanceVersion:2,enhance:{...edits.enhance,[key]:Number(ev.target.value)}})} className="block w-full accent-[#E2B74B]"/>
              </label>)}
              <button type="button" className="text-xs text-[#E2B74B]" onClick={()=>commitEdits({enhanceVersion:2,enhance:Object.fromEntries(HD_CONTROLS.map(([key])=>[key,0]))})}>Tắt hiệu ứng HD</button>
              <button type="button" className="text-xs text-[#E2B74B] ml-3" onClick={()=>commitEdits({enhanceVersion:2,enhance:undefined})}>HD của mẫu</button>
              <p className="text-[11px] text-[#94A3B8]">Xử lý vùng màu da gần đúng, giữ ảnh gốc và dấu. Không tái tạo chi tiết đã mất.</p>
            </details>
          </section>}
          {[
            { key: 'brightness' as const, label: 'Độ sáng', min: 50, max: 150, val: edits.brightness },
            { key: 'contrast' as const, label: 'Tương phản', min: 50, max: 150, val: edits.contrast },
            { key: 'saturation' as const, label: 'Màu sắc (Bão hòa)', min: 0, max: 180, val: edits.saturation },
          ].map((ctrl) => (
            <div key={ctrl.key} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#F8FAFC] font-medium">{ctrl.label}</span>
                <span className="font-mono-tabular text-[#E2B74B]">{ctrl.val}%</span>
              </div>
              <input
                type="range"
                min={ctrl.min}
                max={ctrl.max}
                value={ctrl.val}
                onChange={(e) => commitEdits({ [ctrl.key]: Number(e.target.value) })}
                className="w-full accent-[#E2B74B] h-1.5 cursor-pointer"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
