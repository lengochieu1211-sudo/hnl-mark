import React, { useEffect, useMemo, useState } from 'react';
import { Check, Sliders } from 'lucide-react';
import {
  AspectRatioMode,
  ImageEdits,
  MediaItem,
  WatermarkConfig,
  WatermarkFontKey,
  WatermarkPositionPreset,
} from '../../types/hnl';
import { DEFAULT_WATERMARK_CONFIG, TEMPLATE_CATALOG_GROUPS, WATERMARK_TEMPLATES, type TemplateCatalogCategory } from '../../data/templates';
import {buildStampDetailResetPatch} from '../../services/watermarkDetailDefaults';
import { DEMO_IMAGES } from '../../data/mockMedia';
import { WatermarkOverlay } from '../watermark/WatermarkOverlay';
import {PhotoPreview} from '../watermark/PhotoPreview';
import {VideoStampPreview} from '../watermark/VideoStampPreview';
import { AccordionSection } from '../common/AccordionSection';
import { DisclosureSummary } from '../common/DisclosureHeader';
import { HnlLogoPlaceholder } from '../common/HnlBrandMark';
import {FONT_OPTIONS,watermarkFontFamily} from '../../services/watermarkFonts';
import {normalizeWatermarkLogo,logoSrc} from '../../services/watermarkLogo';
import { ImageEditorScreen } from '../editor/ImageEditorScreen';
import {mediaWatermarkConfig,readDeviceGps,reverseDeviceGpsAddress} from '../../services/watermarkLocation';
import {isAndroidApk,getSaveLocationLabel,chooseSaveLocation,clearSaveLocation} from '../../services/deviceBridge';
import {hnlBuildInfo, hnlBuildTimeVi} from '../../services/buildInfo';
import {offlineWebStatus,requestOfflinePersistence} from '../../services/offlineWeb';

interface StampsAndSettingsScreenProps {
  activeMedia: MediaItem;
  config: WatermarkConfig;
  cameraConfig: WatermarkConfig;
  cameraPreview: MediaItem;
  onChangeCameraConfig: (patch: Partial<WatermarkConfig>) => void;
  initialSubTab?: 'templates' | 'customize' | 'editor';
  onChangeConfig: (patch: Partial<WatermarkConfig>) => void;
  onUpdateEdits: (mediaId: string, nextEdits: ImageEdits) => void;
  onOpenLibrary:()=>void;
}

const COLOR_SWATCHES = ['#E2B74B', '#F8FAFC', '#38BDF8', '#34D399', '#FB923C', '#0E2444'];

export const StampsAndSettingsScreen: React.FC<StampsAndSettingsScreenProps> = ({
  activeMedia: selectedMedia,
  config: selectedConfig,
  cameraConfig,
  cameraPreview,
  initialSubTab = 'templates',
  onChangeConfig: onChangeSelectedConfig,
  onChangeCameraConfig,
  onUpdateEdits,
  onOpenLibrary,
}) => {
  const [subTab, setSubTab] = useState<'templates' | 'customize' | 'editor'>(initialSubTab);
  const [stampTarget,setStampTarget]=useState<'camera'|'media'>(initialSubTab==='editor'?'media':'camera');
  const isCameraTarget=subTab!=='editor'&&stampTarget==='camera';
  // Camera preview has no historical captureWatermark or per-media override.
  const activeMedia=isCameraTarget?cameraPreview:selectedMedia;
  const config=isCameraTarget?cameraConfig:selectedConfig;
  const onChangeConfig=isCameraTarget?onChangeCameraConfig:onChangeSelectedConfig;
  const [templateFilter, setTemplateFilter] = useState<'all' | TemplateCatalogCategory>('all');
  const [openAccordion, setOpenAccordion] = useState<string>('datetime');
  const [logoBusy,setLogoBusy]=useState(false);
  const [logoError,setLogoError]=useState('');
  const [gpsError,setGpsError]=useState('');
  const [gpsBusy,setGpsBusy]=useState(false);
  const [saveLocation,setSaveLocation]=useState(()=>getSaveLocationLabel());
  const [offlineStatus,setOfflineStatus]=useState({ready:false,persisted:false,supported:false});
  useEffect(()=>{
    if(isAndroidApk())return;
    let active=true;
    const refresh=()=>{void offlineWebStatus().then(value=>{if(active)setOfflineStatus(value);});};
    refresh();navigator.serviceWorker?.addEventListener('controllerchange',refresh);
    return()=>{active=false;navigator.serviceWorker?.removeEventListener('controllerchange',refresh);};
  },[]);
  const effectiveConfig=mediaWatermarkConfig(config,activeMedia);
  const fetchGps=async()=>{setGpsBusy(true);setGpsError('');try{
    const coordinates=await readDeviceGps();
    // A new GPS fix invalidates the previous address until it is verified.
    onChangeConfig({locationSource:'device',coordinates,locationText:''});
    try{
      const address=await reverseDeviceGpsAddress(coordinates);
      if(address)onChangeConfig({locationSource:'device',coordinates,locationText:address});
      else setGpsError('Đã lấy tọa độ nhưng Android chưa tra được địa chỉ. Có thể nhập địa chỉ thủ công.');
    }catch(e){setGpsError(e instanceof Error?e.message:String(e));}
  }catch(e){setGpsError(e instanceof Error?e.message:String(e));}finally{setGpsBusy(false);}};
  const pickSaveFolder=()=>{chooseSaveLocation();setSaveLocation('Đang chọn thư mục trong Android…');};
  React.useEffect(()=>{const fn=()=>setSaveLocation(getSaveLocationLabel());
    window.addEventListener('hnl-studio:save-destination',fn);return()=>window.removeEventListener('hnl-studio:save-destination',fn);},[]);
  const changeLogoFile=async(file?:File)=>{
    if(!file)return;setLogoBusy(true);setLogoError('');
    try{const data=await normalizeWatermarkLogo(file);onChangeConfig({logoImageDataUrl:data,showLogo:true,timemarkLogoEnabled:true});}
    catch(e){setLogoError(e instanceof Error?e.message:String(e));}
    finally{setLogoBusy(false);}
  };

  const visibleCatalog = useMemo(() =>
    templateFilter === 'all'
      ? TEMPLATE_CATALOG_GROUPS
      : TEMPLATE_CATALOG_GROUPS.filter(group => group.category === templateFilter),
  [templateFilter]);

  const activeTemplate =
    WATERMARK_TEMPLATES.find((t) => t.id === config.templateId) ??
    WATERMARK_TEMPLATES.find((t) => t.id === 'timemark')!;
  const isLegacyTimemark = activeTemplate.group === 'timemark-legacy' &&
    activeTemplate.id !== 'timemark' && activeTemplate.id !== 'none';

  const toggleAcc = (id: string) => {
    setOpenAccordion((cur) => (cur === id ? '' : id));
  };

  if (subTab === 'editor') {
    return (
      <div data-hnl-screen="stamps-editor">
        <div className="px-4 pt-3 flex items-center justify-between gap-2 max-w-4xl mx-auto">
          <div className="grid grid-cols-3 w-full min-w-0 gap-1 bg-[#0B1424] p-1 rounded-xl border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setSubTab('templates')}
              className="min-h-11 px-1.5 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-white"
            >
              {TEMPLATE_CATALOG_GROUPS.length} Kiểu dấu
            </button>
            <button
              type="button"
              onClick={() => setSubTab('customize')}
              className="min-h-11 px-1.5 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-white"
            >
              Tùy chỉnh dấu
            </button>
            <button
              type="button"
              onClick={() => setSubTab('editor')}
              className="min-h-11 px-1.5 rounded-lg text-xs font-semibold bg-[#E2B74B] text-[#060B14]"
            >
              Chỉnh ảnh
            </button>
          </div>
        </div>
        {selectedMedia.id==='no-media'?<div className="mx-4 my-3 rounded-2xl border border-white/10 bg-[#0D1626] p-4 text-center space-y-3">
          <h2 className="text-sm font-semibold">Chưa có ảnh để chỉnh sửa</h2><p className="text-xs text-[#94A3B8]">Chọn ảnh từ thư viện trước khi chỉnh.</p>
          <button type="button" onClick={onOpenLibrary} className="min-h-11 px-3 rounded-lg bg-[#E2B74B] text-[#071121] text-xs font-semibold">Mở thư viện</button>
        </div>:<ImageEditorScreen
          media={activeMedia}
          watermarkConfig={config}
          onUpdateEdits={onUpdateEdits}
          onUpdateWatermarkPos={(pos) =>
            onChangeConfig({ positionPreset: 'custom', customPos: pos })
          }
        />}
      </div>
    );
  }

  return (
    <div data-hnl-screen="stamps" className="px-4 py-3 space-y-3.5 max-w-5xl mx-auto">
      {/* Sub-navigation tabs inside Cài dấu */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-3 w-full min-w-0 gap-1 bg-[#0B1424] p-1 rounded-xl border border-white/[0.08]">
          <button
            type="button"
            onClick={() => setSubTab('templates')}
            className={`min-h-11 px-1.5 rounded-lg text-xs font-semibold transition ${
              subTab === 'templates'
                ? 'bg-[#E2B74B] text-[#060B14]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            {TEMPLATE_CATALOG_GROUPS.length} Kiểu dấu
          </button>
          <button
            type="button"
            onClick={() => setSubTab('customize')}
            className={`min-h-11 px-1.5 rounded-lg text-xs font-semibold transition ${
              subTab === 'customize'
                ? 'bg-[#E2B74B] text-[#060B14]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Tùy chỉnh dấu
          </button>
          <button
            type="button"
            onClick={() => setSubTab('editor')}
            className="min-h-11 px-1.5 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-white flex items-center justify-center gap-1"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Chỉnh ảnh</span>
          </button>
        </div>

        <span className="text-[12px] text-[#94A3B8] truncate">
          Đang chọn: <strong className="text-[#E2B74B] font-medium">{activeTemplate.name}</strong>
        </span>
      </div>

      <div className="space-y-1.5" aria-label="Phạm vi áp dụng dấu">
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#0B1424] p-1">
          <button type="button" aria-pressed={isCameraTarget} onClick={()=>setStampTarget('camera')}
            className={`min-h-9 rounded-lg px-2 text-xs font-semibold ${isCameraTarget?'bg-[#E2B74B] text-[#060B14]':'text-[#CBD5E1]'}`}>Dấu cho camera</button>
          <button type="button" aria-pressed={!isCameraTarget} disabled={selectedMedia.id==='no-media'} onClick={()=>setStampTarget('media')}
            className={`min-h-9 rounded-lg px-2 text-xs font-semibold disabled:opacity-40 ${!isCameraTarget?'bg-[#E2B74B] text-[#060B14]':'text-[#CBD5E1]'}`}>Ảnh/video đã lưu</button>
        </div>
        <p className="text-[11px] text-[#94A3B8]">{isCameraTarget?'Áp dụng cho lần chụp/quay tiếp theo. Xem trước trên ảnh minh họa; không sửa tệp đã lưu.':selectedMedia.kind==='video'&&selectedMedia.isStamped&&!selectedMedia.stampedBlob?'Video đã chèn dấu trực tiếp. Chọn Dấu cho camera để đổi mẫu lần quay tiếp theo.':config.perPhotoOverrideEnabled?'Chỉnh riêng tệp đang chọn.':'Chỉnh tệp đang chọn và cấu hình chung theo chế độ hiện tại.'}</p>
      </div>
      {/* Live Preview Banner (Updates immediately on template/setting changes) */}
      <div className="relative h-44 sm:h-52 w-full rounded-2xl overflow-hidden bg-[#04070E] border border-white/[0.09]">
        {activeMedia.kind==='photo'?<PhotoPreview media={activeMedia} config={effectiveConfig}/>:<VideoStampPreview media={activeMedia} config={effectiveConfig}/>}
        {subTab==='customize'&&config.logoPosition==='custom'&&
          (config.templateId==='timemark'?config.timemarkLogoEnabled:config.showLogo)&&
          <div aria-label="Kéo để đổi vị trí logo" role="slider" aria-valuenow={config.logoCustomPos?.xPct??85}
            tabIndex={0} className="absolute inset-0 z-30 cursor-crosshair touch-none"
            onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);const b=e.currentTarget.getBoundingClientRect();
              onChangeConfig({logoCustomPos:{xPct:Math.min(100,Math.max(0,Math.round((e.clientX-b.left)/b.width*100))),yPct:Math.min(100,Math.max(0,Math.round((e.clientY-b.top)/b.height*100)))}});}}
            onPointerMove={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))return;const b=e.currentTarget.getBoundingClientRect();
              onChangeConfig({logoCustomPos:{xPct:Math.min(100,Math.max(0,Math.round((e.clientX-b.left)/b.width*100))),yPct:Math.min(100,Math.max(0,Math.round((e.clientY-b.top)/b.height*100)))}});}}
            onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}
            onKeyDown={e=>{const p=config.logoCustomPos||{xPct:85,yPct:15};if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
              e.preventDefault();onChangeConfig({logoCustomPos:{xPct:Math.max(0,Math.min(100,p.xPct+(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0))),yPct:Math.max(0,Math.min(100,p.yPct+(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0)))}});}}>
            <span className="absolute left-2 top-2 rounded bg-[#081426]/75 px-2 py-1 text-[11px] text-[#E2B74B]">Kéo để đặt logo</span>
          </div>}
      </div>

      {/* Choose ONE original Timemark; group duplicate HNL layouts as variants. */}
      {subTab === 'templates' && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 hnl-scroll">
            {[
              { id: 'all', label: `Tất cả (${TEMPLATE_CATALOG_GROUPS.length})` },
              { id: 'timemark', label: 'Timemark gốc (1)' },
              { id: 'simple', label: 'Ngày giờ / Tùy chỉnh (4)' },
              { id: 'independent', label: '6 Kiểu HNL' },
              { id: 'none', label: 'Không dấu' },
            ].map((grp) => (
              <button
                key={grp.id}
                type="button"
                onClick={() => setTemplateFilter(grp.id as typeof templateFilter)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 border transition ${
                  templateFilter === grp.id
                    ? 'bg-[#17253D] border-[#E2B74B] text-[#E2B74B]'
                    : 'bg-[#111C30] border-white/[0.08] text-[#94A3B8] hover:text-white'
                }`}
              >
                {grp.label}
              </button>
            ))}
          </div>
          {isLegacyTimemark && (
            <p role="status" className="rounded-xl bg-[#17253D] px-3 py-2 text-xs text-[#CBD5E1]">
              Ảnh cũ đang dùng “{activeTemplate.name}”. Dữ liệu mẫu cũ được giữ nguyên;
              các ảnh mới chỉ có một mẫu Timemark gốc để chọn.
            </p>
          )}
          <p className="text-[11px] text-[#94A3B8]">
            TM-01 là mẫu Timemark gốc. Mẫu Tùy chỉnh cho phép bật/tắt từng nội dung.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 items-stretch">
            {visibleCatalog.map((group, idx) => {
              const variants = group.templateIds.map(id =>
                WATERMARK_TEMPLATES.find(template => template.id === id)!);
              const selected = group.templateIds.includes(config.templateId);
              const preview = selected
                ? variants.find(template => template.id === config.templateId)!
                : variants[0];
              const thumbBg = [DEMO_IMAGES.rearConstruction, DEMO_IMAGES.surveyGreen,
                DEMO_IMAGES.nightInspection, DEMO_IMAGES.coastalTravel][idx % 4];
              const selectTemplate = (tpl: typeof preview) => onChangeConfig({
                templateId: tpl.id,
                accentColor: tpl.accentHex,
                ...(tpl.id==='custom-stamp'?{showLogo:true}:group.category === 'simple'?{showLogo:false}:{}),
              });
              return (
                <div key={group.id} className={`h-full flex flex-col rounded-2xl overflow-hidden bg-[#111C30] border ${
                  selected ? 'border-[#E2B74B] ring-1 ring-[#E2B74B]/60' : 'border-white/[0.08]'
                }`}>
                  <button type="button" onClick={() => selectTemplate(variants[0])}
                    aria-label={`Chọn kiểu ${group.title}`}
                    className="text-left w-full flex-1 flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B74B]">
                    <div className="relative aspect-[4/3] w-full bg-[#060B14] overflow-hidden">
                      <img src={thumbBg} alt={group.title} referrerPolicy="no-referrer"
                        className="w-full h-full object-cover" />
                      <WatermarkOverlay compact referenceSize={{width:1152,height:864}} config={{...effectiveConfig,
                        templateId:preview.id, accentColor:preview.accentHex,
                        positionPreset:'bottom-left',
                        ...(preview.id==='timemark'?{timemarkBackgroundEnabled:false,timemarkLogoEnabled:false}:{}),
                      }} />
                      {selected && <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#E2B74B] text-[#060B14] flex items-center justify-center shadow">
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </span>}
                    </div>
                    <div className="p-2.5 space-y-0.5 flex-1 min-h-[74px]">
                      <div className="text-xs font-semibold text-[#F8FAFC]">{group.title}</div>
                      <div className="text-[11px] text-[#94A3B8]">{group.description}</div>
                    </div>
                  </button>

                </div>
              );
            })}
          </div>
          {visibleCatalog.filter(group=>group.templateIds.length>1&&group.templateIds.includes(config.templateId)).map(group=>(
            <div key={group.id} className="rounded-xl border border-[#E2B74B]/25 bg-[#0D1626] p-2.5" aria-label={`Biến thể ${group.title}`}>
              <div className="mb-2 text-[12px] text-[#CBD5E1]">Biến thể {group.title}</div>
              <div className="flex flex-wrap gap-1.5">{group.templateIds.map(id=>{
                const template=WATERMARK_TEMPLATES.find(t=>t.id===id)!;
                return <button type="button" key={id} aria-pressed={config.templateId===id}
                  onClick={()=>onChangeConfig({templateId:id,accentColor:template.accentHex})}
                  className={`min-h-9 rounded-lg border px-3 text-xs ${config.templateId===id?'border-[#E2B74B] bg-[#17253D] text-[#E2B74B]':'border-white/10 text-[#CBD5E1]'}`}>
                  {template.name}</button>;
              })}</div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: 11 ACCORDION SETTINGS GROUPS (Compact 13-14px inputs) */}
      {subTab === 'customize' && (
        <div className="rounded-2xl bg-[#0D1626] border border-white/[0.08] px-3.5 py-1">
          <div className="flex flex-wrap items-center justify-between gap-2 py-3 border-b border-white/10">
            <div>
              <p className="text-xs font-semibold text-[#F8FAFC]">Định dạng dấu</p>
              <p className="text-[11px] text-[#94A3B8]">Khôi phục màu, chữ, vị trí và hiển thị; giữ nguyên nội dung, mẫu dấu và ảnh/video.</p>
            </div>
            <button type="button" aria-label="Khôi phục mặc định tùy chỉnh dấu"
              disabled={activeMedia.kind==='video'&&!!activeMedia.isStamped&&!activeMedia.stampedBlob}
              onClick={()=>{
                if(window.confirm('Đưa định dạng dấu về mặc định? Ngày giờ, vị trí, ghi chú, logo riêng, mẫu đang chọn và ảnh/video vẫn được giữ nguyên.'))
                  onChangeConfig(buildStampDetailResetPatch(DEFAULT_WATERMARK_CONFIG,activeTemplate.accentHex));
              }}
              className="min-h-10 rounded-xl border border-[#E2B74B]/45 px-3 text-xs font-semibold text-[#E2B74B] hover:bg-[#E2B74B]/10 disabled:opacity-40 disabled:cursor-not-allowed">
              ↺ Khôi phục mặc định
            </button>
          </div>
          {config.templateId==='custom-stamp'&&(
            <section className="py-3 space-y-3 border-b border-white/10" aria-label="Dấu tùy chỉnh: bật tắt nội dung">
              <div className="text-sm font-semibold text-[#E2B74B]">Nội dung dấu tùy chỉnh</div>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ['customShowDateTime','Ngày / giờ'],
                  ['customShowLocation','Vị trí / GPS'],
                  ['customShowNote','Ghi chú'],
                  ['showLogo','Logo HNL']
                ] as const).map(([key,label])=><label key={key} className="flex items-center justify-between gap-2 min-h-10 rounded-lg bg-[#111C30] px-2.5 text-[12px] text-[#F8FAFC]">
                  <span>{label}</span><input type="checkbox" className="size-4 accent-[#E2B74B]"
                    checked={config[key]!==false} onChange={e=>onChangeConfig({[key]:e.target.checked})}/>
                </label>)}
              </div>
              {config.customShowLocation!==false&&<input aria-label="Địa chỉ trên dấu tùy chỉnh" type="text" value={config.locationText}
                onChange={e=>onChangeConfig({locationText:e.target.value,locationSource:'manual'})}
                placeholder="Địa chỉ / vị trí công trình" className="w-full min-h-9 rounded-lg bg-[#111C30] border border-white/10 px-2.5 text-xs"/>}
              {config.customShowNote!==false&&<input aria-label="Ghi chú trên dấu tùy chỉnh" type="text" value={config.customNote}
                onChange={e=>onChangeConfig({customNote:e.target.value})} placeholder="Ghi chú tự chọn"
                className="w-full min-h-9 rounded-lg bg-[#111C30] border border-white/10 px-2.5 text-xs"/>}
              <label className="flex items-center gap-2 text-[12px] text-[#CBD5E1]">Đặt dấu tại
                <select aria-label="Vị trí dấu tùy chỉnh" value={config.positionPreset}
                  onChange={e=>onChangeConfig({positionPreset:e.target.value as WatermarkPositionPreset})}
                  className="flex-1 min-w-0 min-h-9 rounded-lg bg-[#111C30] border border-white/10 px-2.5 text-[12px]">
                  <option value="bottom-left">Dưới trái</option><option value="bottom-right">Dưới phải</option>
                  <option value="top-left">Trên trái</option><option value="top-right">Trên phải</option>
                  <option value="bottom-center">Dưới giữa</option><option value="custom">Theo X/Y</option>
                </select>
              </label>
              {config.positionPreset==='custom'&&<div className="grid grid-cols-2 gap-2">{(['xPct','yPct'] as const).map(axis=><label className="text-xs text-[#CBD5E1]" key={axis}>
                {axis==='xPct'?'Ngang X':'Dọc Y'}: {config.customPos[axis]}%
                <input type="range" min="0" max="100" value={config.customPos[axis]} className="w-full accent-[#E2B74B]"
                  onChange={e=>onChangeConfig({customPos:{...config.customPos,[axis]:Number(e.target.value)}})}/></label>)}</div>}
            </section>
          )}
          {/* 1. Ngày giờ */}
          <AccordionSection
            title="1. Ngày giờ"
            subtitle={config.autoTime ? 'Tự động theo hệ thống' : 'Tùy chỉnh thủ công'}
            isOpen={openAccordion === 'datetime'}
            onToggle={() => toggleAcc('datetime')}
          >
            <div className="grid sm:grid-cols-2 gap-2.5">
              <label className="flex items-center justify-between gap-2 px-3 h-9 rounded-lg bg-[#111C30] border border-white/[0.07]">
                <span className="text-xs text-[#F8FAFC]">Lấy giờ tự động</span>
                <input
                  type="checkbox"
                  checked={config.autoTime}
                  onChange={(e) => onChangeConfig({ autoTime: e.target.checked })}
                  className="accent-[#E2B74B] w-4 h-4"
                />
              </label>

              <select
                value={config.dateFormat}
                onChange={(e) =>
                  onChangeConfig({ dateFormat: e.target.value as WatermarkConfig['dateFormat'] })
                }
                aria-label="Định dạng ngày giờ"
                className="h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC] font-mono-tabular"
              >
                <option value="DD/MM/YYYY HH:mm:ss">DD/MM/YYYY HH:mm:ss</option>
                <option value="YYYY-MM-DD HH:mm">YYYY-MM-DD HH:mm</option>
                <option value="HH:mm · DD/MM/YYYY">HH:mm · DD/MM/YYYY</option>
              </select>

              <input
                type="datetime-local"
                value={config.dateTimeIso.slice(0, 16)}
                disabled={config.autoTime}
                onChange={(e) => onChangeConfig({ dateTimeIso: `${e.target.value}:00` })}
                className="sm:col-span-2 h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC] disabled:opacity-45 font-mono-tabular"
              />
            </div>
          </AccordionSection>

          {/* 2. Vị trí / địa chỉ */}
          <AccordionSection
            title="2. Vị trí / Địa chỉ"
            subtitle={config.locationSource==='none'?'Không hiển thị':config.locationSource==='photo'?'GPS từ ảnh gốc':config.locationSource==='device'?'GPS điện thoại':config.locationText||'Nhập địa chỉ thủ công'}
            isOpen={openAccordion === 'location'}
            onToggle={() => toggleAcc('location')}
          >
            <div className="space-y-2">
              <select value={config.locationSource||'manual'}
                onChange={e=>onChangeConfig({locationSource:e.target.value as WatermarkConfig['locationSource']})}
                aria-label="Nguồn vị trí của ảnh"
                className="w-full h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC]">
                <option value="manual">Nhập vị trí thủ công</option>
                <option value="photo">GPS từ ảnh đã chọn (EXIF JPEG nếu có)</option>
                <option value="device">GPS hiện tại từ điện thoại (xin quyền)</option>
                <option value="none">Ẩn vị trí trên dấu</option>
              </select>
              {config.locationSource==='photo'&&<p className="text-[11px] text-[#CBD5E1]">
                {activeMedia?.coordinates?`GPS ảnh đang chọn: ${activeMedia.coordinates}`:'Ảnh này không có GPS EXIF đọc được; không tự gán vị trí khác.'}
              </p>}
              {config.locationSource==='device'&&<div className="space-y-1">
                <button type="button" disabled={gpsBusy} onClick={()=>void fetchGps()} className="min-h-10 w-full rounded-lg bg-[#17253D] border border-[#E2B74B]/40 text-[#E2B74B] text-xs">
                  {gpsBusy?'Đang lấy GPS / địa chỉ…':isAndroidApk()?'Lấy GPS và tra địa chỉ':'Lấy GPS (Web: nhập địa chỉ)'}</button>
                <p className="text-[11px] text-[#CBD5E1]">{config.coordinates||'Chưa có GPS; ứng dụng không tự điền tọa độ.'}</p>
                {config.locationText&&<p className="text-[11px] text-[#E2B74B]">Địa chỉ gần đúng: {config.locationText}</p>}
                <p className="text-[11px] text-[#94A3B8]">Địa chỉ do Android tra cứu, có thể cần mạng và không đảm bảo đúng số nhà.</p>
                {gpsError&&<p role="alert" className="text-xs text-red-300">{gpsError}</p>}
              </div>}
              <input
                type="text"
                disabled={config.locationSource==='photo'||config.locationSource==='none'}
                value={config.locationText}
                onChange={(e) => onChangeConfig({ locationText: e.target.value })}
                placeholder="Nhập địa chỉ hiện trường..."
                className="w-full h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC]"
              />
              <div className="grid sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={effectiveConfig.coordinates}
                  disabled={config.locationSource==='photo'||config.locationSource==='none'}
                  onChange={(e) => onChangeConfig({ coordinates: e.target.value })}
                  placeholder="Tọa độ GPS..."
                  className="h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC] font-mono-tabular"
                />
                <label className="flex items-center justify-between gap-2 px-3 h-9 rounded-lg bg-[#111C30] border border-white/[0.07]">
                  <span className="text-xs text-[#F8FAFC]">Hiện tọa độ GPS</span>
                  <input
                    type="checkbox"
                    checked={config.showCoordinates}
                    onChange={(e) => onChangeConfig({ showCoordinates: e.target.checked })}
                    className="accent-[#E2B74B] w-4 h-4"
                  />
                </label>
              </div>
            </div>
          </AccordionSection>

          {/* 3. Nội dung tùy chỉnh */}
          <AccordionSection
            title="3. Nội dung tùy chỉnh"
            subtitle={config.customTitle || 'Tiêu đề công việc & ghi chú'}
            isOpen={openAccordion === 'custom-text'}
            onToggle={() => toggleAcc('custom-text')}
          >
            <div className="space-y-2">
              <input
                type="text"
                value={config.customTitle}
                onChange={(e) => onChangeConfig({ customTitle: e.target.value })}
                placeholder="Tiêu đề / Hạng mục"
                className="w-full h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC]"
              />
              <div className="grid sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={config.inspectorName}
                  onChange={(e) => onChangeConfig({ inspectorName: e.target.value })}
                  placeholder="Người thực hiện"
                  className="h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC]"
                />
                <input
                  type="text"
                  value={config.customNote}
                  onChange={(e) => onChangeConfig({ customNote: e.target.value })}
                  placeholder="Ghi chú ngắn"
                  className="h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC]"
                />
              </div>
            </div>
          </AccordionSection>

          {/* 4. Font chữ */}
          <AccordionSection
            title="4. Font chữ"
            subtitle={`Đang dùng: ${config.fontKey}`}
            isOpen={openAccordion === 'font'}
            onToggle={() => toggleAcc('font')}
          >
            <select
              value={config.fontKey}
              onChange={(e) => onChangeConfig({ fontKey: e.target.value as WatermarkFontKey })}
              aria-label="Chọn font chữ dấu thời gian"
              className="w-full h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC]"
            >
              {FONT_OPTIONS.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <p className="mt-2 text-[12px] text-[#CBD5E1]" style={{fontFamily:watermarkFontFamily(config.fontKey)}}>
              12:30 · 14/11/2026 · Tiếng Việt có dấu · Timemark
            </p>
            <p className="mt-1 text-[11px] text-[#94A3B8]">Font HNL được đóng gói offline; các font hệ thống hiển thị theo thiết bị.</p>
          </AccordionSection>

          {/* 5. Kích thước chữ */}
          <AccordionSection
            title="5. Kích thước chữ"
            subtitle={`${config.fontSizePx}px`}
            isOpen={openAccordion === 'font-size'}
            onToggle={() => toggleAcc('font-size')}
          >
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={10}
                max={32}
                value={config.fontSizePx}
                onChange={(e) => onChangeConfig({ fontSizePx: Number(e.target.value) })}
                className="flex-1 accent-[#E2B74B] h-1.5"
              />
              <span className="text-xs font-mono-tabular text-[#E2B74B] w-11 text-right">
                {config.fontSizePx}px
              </span>
            </div>
          </AccordionSection>

          {/* 6. Màu sắc */}
          <AccordionSection
            title="6. Màu sắc & Độ mờ nền"
            subtitle={`Nhấn ${config.accentColor} · Nền ${Math.round(config.bgOpacity * 100)}%`}
            isOpen={openAccordion === 'colors'}
            onToggle={() => toggleAcc('colors')}
          >
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-[#94A3B8] mr-1">Màu nhấn:</span>
                {COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => onChangeConfig({ accentColor: hex })}
                    style={{ backgroundColor: hex }}
                    aria-label={`Chọn màu ${hex}`}
                    className={`w-7 h-7 rounded-full border-2 transition ${
                      config.accentColor === hex ? 'border-white scale-110' : 'border-white/20'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-[#94A3B8] shrink-0">Độ đậm nền dấu</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={config.bgOpacity}
                  onChange={(e) => onChangeConfig({ bgOpacity: Number(e.target.value) })}
                  className="flex-1 accent-[#E2B74B] h-1.5"
                />
                <span className="text-xs font-mono-tabular text-[#E2B74B] w-10 text-right">
                  {Math.round(config.bgOpacity * 100)}%
                </span>
              </div>
            </div>
          {config.templateId==='timemark'&&(
            <div className="rounded-xl border border-[#E2B74B]/30 bg-[#0D1626] p-3 space-y-2">
              <p className="text-xs text-[#CBD5E1]">Timemark gốc: không có nền tối và logo khi chưa bật riêng.</p>
              <label className="flex items-center gap-2 text-xs text-[#F8FAFC]">
                <input type="checkbox" className="accent-[#E2B74B] w-4 h-4"
                  checked={config.timemarkBackgroundEnabled===true}
                  onChange={e=>onChangeConfig({timemarkBackgroundEnabled:e.target.checked})}/>
                Bật nền tối phía sau chữ Timemark
              </label>
              <button type="button" className="min-h-9 px-3 rounded-lg border border-[#E2B74B]/50 text-[#E2B74B] text-xs font-semibold"
                onClick={()=>onChangeConfig({fontKey:'be-vietnam',fontSizePx:13,textColor:'#F8FAFC',
                  accentColor:'#E2B74B',bgOpacity:0.72,timemarkBackgroundEnabled:false,
                  timemarkLogoEnabled:false,positionPreset:'bottom-left',showPhotoCode:true})}>
                Khôi phục đúng mẫu Timemark gốc
              </button>
            </div>
          )}

          </AccordionSection>

          {/* Optional Timemark logo is OFF by default; other templates preserve original toggle. */}
          <AccordionSection
            title="7. Logo độc lập – 4 góc / tự kéo"
            subtitle={(config.templateId==='timemark' ? config.timemarkLogoEnabled : config.showLogo) ? 'Đang hiển thị · Có thể thay ảnh, đổi vị trí' : 'Đang ẩn'}
            isOpen={openAccordion === 'logo'}
            onToggle={() => toggleAcc('logo')}
          >
            <div className="space-y-3">
              <label className="flex items-center gap-3 rounded-lg px-3 py-2 bg-[#111C30] border border-white/[0.07]">
                <input type="checkbox"
                  checked={config.templateId==='timemark' ? !!config.timemarkLogoEnabled : config.showLogo}
                  onChange={e => onChangeConfig(config.templateId==='timemark' ? {timemarkLogoEnabled:e.target.checked} : {showLogo:e.target.checked})}
                  className="accent-[#E2B74B] w-4 h-4" />
                <span className="text-xs">Hiển thị logo trên ảnh / video</span>
              </label>
              <div className="flex items-center gap-3 rounded-lg px-3 py-2 bg-[#111C30] border border-white/[0.07]">
                {config.logoImageDataUrl
                  ? <img src={logoSrc(config)} alt="Logo tùy chỉnh" className="w-12 h-12 object-contain rounded-md" />
                  : <HnlLogoPlaceholder size="md" />}
                <div className="flex-1 min-w-0 space-y-1">
                  <span className="block text-[12px] text-[#CBD5E1]">{config.logoImageDataUrl?'Logo ảnh đã chọn':'Logo HNL mặc định (tùy chọn)'}</span>
                  <label className="inline-flex min-h-9 px-3 items-center rounded-lg border border-[#E2B74B]/40 text-[#E2B74B] text-xs cursor-pointer">
                    {logoBusy?'Đang xử lý logo…':'Thay logo từ máy'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" disabled={logoBusy}
                      className="hidden" onChange={e=>{void changeLogoFile(e.target.files?.[0]);e.currentTarget.value='';}} />
                  </label>
                  {config.logoImageDataUrl&&<button type="button" onClick={()=>onChangeConfig({logoImageDataUrl:undefined})}
                    className="ml-2 text-xs text-[#94A3B8] underline">Dùng logo HNL</button>}
                </div>
              </div>
              {logoError&&<p role="alert" className="text-xs text-[#FDA4AF]">{logoError}</p>}
              <label className="block space-y-1">
                <span className="text-xs text-[#94A3B8]">Vị trí logo</span>
                <select value={config.logoPosition||'top-right'}
                  onChange={e=>onChangeConfig({logoPosition:e.target.value as WatermarkPositionPreset})}
                  className="w-full h-9 rounded-lg bg-[#111C30] text-xs border border-white/[0.07] px-2">
                  <option value="top-left">Trên trái</option>
                  <option value="top-right">Trên phải</option>
                  <option value="bottom-left">Dưới trái</option>
                  <option value="bottom-right">Dưới phải</option>
                  <option value="bottom-center">Dưới giữa</option>
                  <option value="custom">Tùy chỉnh tọa độ X/Y</option>
                </select>
              </label>
              {config.logoPosition==='custom'&&<div className="space-y-2">
                {(['xPct','yPct'] as const).map(axis=><label key={axis} className="flex items-center gap-2">
                  <span className="w-8 text-xs text-[#94A3B8]">{axis==='xPct'?'X':'Y'}</span>
                  <input type="range" min={0} max={100} step={1} className="flex-1 accent-[#E2B74B]"
                    value={config.logoCustomPos?.[axis]??(axis==='xPct'?85:15)}
                    onChange={e=>onChangeConfig({logoCustomPos:{xPct:config.logoCustomPos?.xPct??85,yPct:config.logoCustomPos?.yPct??15,[axis]:Number(e.target.value)}})} />
                  <span className="w-10 text-right text-xs text-[#E2B74B]">{config.logoCustomPos?.[axis]??(axis==='xPct'?85:15)}%</span>
                </label>)}
              </div>}
              <label className="flex items-center gap-2">
                <span className="text-xs text-[#94A3B8] whitespace-nowrap">Cỡ logo</span>
                <input type="range" min={4} max={30} step={1} className="flex-1 accent-[#E2B74B]"
                  value={config.logoSizePct??12} onChange={e=>onChangeConfig({logoSizePct:Number(e.target.value)})}/>
                <span className="w-10 text-right text-xs text-[#E2B74B]">{config.logoSizePct??12}%</span>
              </label>
              <p className="text-[11px] text-[#94A3B8]">Logo Timemark được ẩn mặc định. File gốc không bị sửa; logo được đóng vào bản ảnh/video xuất mới.</p>
            </div>
          </AccordionSection>

          {/* 8. Vị trí watermark */}
          <AccordionSection
            title="8. Vị trí chữ dấu thời gian"
            subtitle={`Đặt chữ tại: ${config.positionPreset}`}
            isOpen={openAccordion === 'position'}
            onToggle={() => toggleAcc('position')}
          >
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'top-left', label: 'Trên trái' },
                { id: 'top-right', label: 'Trên phải' },
                { id: 'bottom-left', label: 'Dưới trái' },
                { id: 'bottom-right', label: 'Dưới phải' },
                { id: 'bottom-center', label: 'Dưới giữa' },
                { id: 'custom', label: 'Tự kéo vị trí' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    onChangeConfig({ positionPreset: p.id as WatermarkPositionPreset })
                  }
                  className={`h-9 px-2 rounded-lg text-xs font-medium border ${
                    config.positionPreset === p.id
                      ? 'bg-[#E2B74B] text-[#060B14] border-[#E2B74B] font-semibold'
                      : 'bg-[#111C30] border-white/[0.07] text-[#94A3B8]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </AccordionSection>

          {/* 9. Mã ảnh */}
          <AccordionSection
            title="9. Mã ảnh"
            subtitle={`${config.photoCodePrefix}-${String(config.photoCodeSeq).padStart(4, '0')}`}
            isOpen={openAccordion === 'code'}
            onToggle={() => toggleAcc('code')}
          >
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={config.photoCodePrefix}
                onChange={(e) => onChangeConfig({ photoCodePrefix: e.target.value.toUpperCase() })}
                placeholder="Tiền tố"
                className="h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC] font-mono-tabular"
              />
              <input
                type="number"
                value={config.photoCodeSeq}
                onChange={(e) => onChangeConfig({ photoCodeSeq: Number(e.target.value) || 1 })}
                className="h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC] font-mono-tabular"
              />
              <label className="flex items-center justify-between px-2.5 h-9 rounded-lg bg-[#111C30] border border-white/[0.07]">
                <span className="text-xs text-[#F8FAFC]">Hiện</span>
                <input
                  type="checkbox"
                  checked={config.showPhotoCode}
                  onChange={(e) => onChangeConfig({ showPhotoCode: e.target.checked })}
                  className="accent-[#E2B74B] w-4 h-4"
                />
              </label>
            </div>
          </AccordionSection>

          {/* 10. Cấu hình riêng từng ảnh */}
          <AccordionSection
            title="10. Cấu hình riêng từng ảnh"
            subtitle={config.perPhotoOverrideEnabled ? 'Đang bật cấu hình độc lập' : 'Dùng chung toàn dự án'}
            isOpen={openAccordion === 'per-photo'}
            onToggle={() => toggleAcc('per-photo')}
          >
            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#111C30] border border-white/[0.07]">
              <span className="text-xs text-[#F8FAFC]">
                Lưu riêng mẫu dấu cho từng ảnh đã chọn
              </span>
              <input
                type="checkbox"
                checked={config.perPhotoOverrideEnabled}
                onChange={(e) => onChangeConfig({ perPhotoOverrideEnabled: e.target.checked })}
                className="accent-[#E2B74B] w-4 h-4"
              />
            </label>
          </AccordionSection>

          {/* 11. Thiết lập ảnh / video */}
          <AccordionSection
            title="11. Thiết lập ảnh / video"
            subtitle={`Tỷ lệ ${config.defaultAspectRatio} · Chất lượng JPEG ${config.jpegQuality}%`}
            isOpen={openAccordion === 'media-settings'}
            onToggle={() => toggleAcc('media-settings')}
          >
            <div className="grid sm:grid-cols-2 gap-2.5">
              <select
                value={config.defaultAspectRatio}
                onChange={(e) =>
                  onChangeConfig({ defaultAspectRatio: e.target.value as AspectRatioMode })
                }
                aria-label="Tỷ lệ khung mặc định"
                className="h-9 px-2.5 rounded-lg bg-[#111C30] border border-white/[0.07] text-xs text-[#F8FAFC]"
              >
                <option value="4:3">Khung mặc định 4:3</option>
                <option value="16:9">Khung mặc định 16:9</option>
                <option value="1:1">Khung mặc định 1:1</option>
                <option value="full">Toàn màn hình (Full)</option>
              </select>

              <div className="flex items-center gap-2 px-3 h-9 rounded-lg bg-[#111C30] border border-white/[0.07]">
                <span className="text-xs text-[#94A3B8] shrink-0">JPEG</span>
                <input
                  type="range"
                  min={70}
                  max={100}
                  value={config.jpegQuality}
                  onChange={(e) => onChangeConfig({ jpegQuality: Number(e.target.value) })}
                  className="flex-1 accent-[#E2B74B] h-1.5"
                />
                <span className="text-xs font-mono-tabular text-[#E2B74B] w-9 text-right">
                  {config.jpegQuality}%
                </span>
              </div>
              <div className="sm:col-span-2 space-y-2 pt-1 border-t border-white/10">
                <label className="block text-[12px] text-[#CBD5E1]">Định dạng video khi quay hoặc chèn dấu</label>
                <select value={config.videoFormat||'auto'} onChange={e=>onChangeConfig({videoFormat:e.target.value as WatermarkConfig['videoFormat']})}
                  aria-label="Định dạng xuất video" className="w-full h-9 rounded-lg px-2 bg-[#111C30] text-[#F8FAFC] border border-white/[0.07] text-xs">
                  <option value="auto">Tự động – MP4 nếu mã hóa được, nếu không WebM</option>
                  <option value="mp4">MP4 – bắt buộc hỗ trợ H.264/AAC</option>
                  <option value="webm">WebM – VP8/Opus</option>
                </select>
                <p className="text-[11px] text-[#94A3B8]">Thiết bị không hỗ trợ MP4 sẽ báo rõ lỗi, không đổi đuôi WebM thành MP4.</p>
                <label className="block text-[12px] text-[#CBD5E1]">Nơi lưu ảnh/video</label>
                <p className="text-[12px] text-[#E2B74B]">{saveLocation}</p>
                {isAndroidApk()?<div className="flex gap-2">
                  <button type="button" onClick={pickSaveFolder} className="min-h-10 px-3 rounded-lg border border-[#E2B74B]/40 bg-[#17253D] text-[#E2B74B] text-xs">Chọn thư mục / thẻ SD</button>
                  <button type="button" onClick={()=>{clearSaveLocation();setSaveLocation(getSaveLocationLabel());}} className="min-h-10 px-3 rounded-lg border border-white/10 text-white text-xs">Về bộ nhớ trong</button>
                </div>:<p className="text-[11px] text-[#94A3B8]">Trình duyệt Web sẽ dùng vị trí tải xuống do trình duyệt quản lý.</p>}
              </div>
            </div>
          </AccordionSection>
        </div>
      )}
      {/* Read-only app details. Does not touch camera, stamp, or offline data. */}
      <details aria-label="Thông tin phiên bản ứng dụng" className="rounded-xl border border-white/[0.09] bg-[#0D1626] text-[12px] text-[#CBD5E1]">
        <DisclosureSummary title="Thông tin ứng dụng" trailing={`v${hnlBuildInfo.version}`} />
        <div className="border-t border-white/10 px-3 py-2.5 space-y-1.5">
          <p>Ứng dụng: HNL Mark {isAndroidApk() ? '(Android APK offline)' : '(Web)'}</p>
          {!isAndroidApk()&&<div aria-label="Lưu trữ offline" className="space-y-1.5">
            <p>Ứng dụng offline: <strong data-hnl-offline-ready={String(offlineStatus.ready)} className="text-white">{offlineStatus.ready?'Đã chuẩn bị':'Chưa sẵn sàng'}</strong></p>
            <p>Ảnh lưu trong Thư viện HNL trên trình duyệt. Để giữ bản riêng, dùng Lưu vào máy hoặc sao lưu ZIP.</p>
            {offlineStatus.supported&&<button type="button" onClick={async()=>{await requestOfflinePersistence();setOfflineStatus(await offlineWebStatus());}} className="min-h-10 rounded-lg border border-white/10 px-3 text-white">{offlineStatus.persisted?'Đã được bảo vệ lưu trữ':'Yêu cầu giữ dữ liệu offline'}</button>}
            <p className="text-[11px] text-[#94A3B8]">Trên iPhone: Safari → Chia sẻ → Thêm vào MH chính. Dữ liệu trình duyệt có thể bị xóa khi dọn bộ nhớ; luôn sao lưu ảnh quan trọng.</p>
          </div>}
          <p>Phiên bản: <strong className="text-white">{hnlBuildInfo.version}</strong></p>
          <p>Ngày giờ tạo bản build: <strong className="text-white">{hnlBuildTimeVi(hnlBuildInfo.createdAtUtc)}</strong></p>
          <p>Mã nguồn: <code className="text-[#E2B74B] break-all">{hnlBuildInfo.sourceSha.slice(0, 12)}</code></p>
          <p className="text-[11px] text-[#94A3B8]">Đây là giờ đóng gói phần mềm, không phải ngày giờ chụp ảnh/video.</p>
        </div>
      </details>
    </div>
  );
};
