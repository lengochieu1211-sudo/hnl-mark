import React,{useState} from 'react';
import {ChevronRight,RotateCcw,Save} from 'lucide-react';
import {DEFAULT_PRINT_PROFILE,safePrintProfile,savePrintProfile,type ScanPrintProfile} from '../../services/scannerEdits';
type Props={profile:ScanPrintProfile;onChange:(value:ScanPrintProfile)=>void;disabled:boolean};
export function ScanPrintControls({profile,onChange,disabled}:Props){
 const [message,setMessage]=useState('');
 const update=(patch:Partial<ScanPrintProfile>)=>{setMessage('');onChange(safePrintProfile({...profile,...patch}));};
 const fields=[['strength','Làm sạch nền / rõ chữ',0,100],['brightness','Độ sáng',85,115],['contrast','Tương phản',80,120]] as const;
 return <details className="group/print rounded-lg border border-white/10 bg-[#101E32] p-2 space-y-2">
  <summary className="list-none [&::-webkit-details-marker]:hidden flex min-h-9 items-center gap-1.5 cursor-pointer text-[#E2B74B] font-semibold text-xs">
   <ChevronRight size={16} aria-hidden="true" className="shrink-0 transition-transform group-open/print:rotate-90"/>Tinh chỉnh bản in
  </summary>
  <fieldset disabled={disabled} className="min-w-0 space-y-3 disabled:opacity-50">
   {fields.map(([key,label,min,max])=><label key={key} className="block text-xs space-y-1">
    <span className="flex justify-between gap-2"><span>{label}</span><span className="tabular-nums">{profile[key]}%</span></span>
    <input type="range" aria-label={label} min={min} max={max} step={1} value={profile[key]} onChange={e=>update({[key]:Number(e.target.value)})}
     className="block w-full min-h-7 accent-[#E2B74B]"/>
   </label>)}
   <div className="space-y-1 text-xs">
    <label className="flex items-center justify-between gap-2"><span>Độ nét bản in</span>
     <span className="flex items-center gap-1"><input type="checkbox" aria-label="Độ nét tự động" checked={profile.sharpness===null}
      onChange={e=>update({sharpness:e.target.checked?null:65})} className="accent-[#E2B74B]"/>Tự động</span></label>
     <label className="block"><span className="sr-only">Độ nét thủ công</span>
      <input type="range" aria-label="Độ nét thủ công" min={0} max={100} step={1} disabled={profile.sharpness===null}
       value={profile.sharpness??65} onChange={e=>update({sharpness:Number(e.target.value)})}
       className="block w-full min-h-7 accent-[#E2B74B] disabled:opacity-40"/>
     </label>
     <p className="text-[11px] text-right text-[#AEBBD0]">{profile.sharpness===null?'Tối thiểu 65%, theo từng trang':profile.sharpness+'%'}</p>
   </div>
   <label className="block text-xs">Độ phân giải PDF
    <select aria-label="Độ phân giải PDF" value={profile.quality} onChange={e=>update({quality:e.target.value==='standard'?'standard':'high'})}
     className="block w-full rounded-lg border border-white/15 bg-[#0D1729] h-10 mt-1 px-2 text-xs">
     <option value="high">Nét cao · tối đa 3000 px</option><option value="standard">Gọn · tối đa 2200 px</option>
    </select>
   </label>
   <div className="grid grid-cols-2 gap-2">
    <button type="button" onClick={()=>{setMessage('');onChange({...DEFAULT_PRINT_PROFILE});}}
     className="min-h-10 flex items-center justify-center gap-1 rounded-lg border border-white/15 text-xs"><RotateCcw size={14}/>Mặc định</button>
    <button type="button" onClick={()=>setMessage(savePrintProfile(profile)?'Đã lưu cấu hình trên thiết bị.':'Không lưu được cấu hình trên thiết bị.')}
     className="min-h-10 flex items-center justify-center gap-1 rounded-lg bg-[#E2B74B] text-[#071121] font-semibold text-xs"><Save size={14}/>Lưu cấu hình in</button>
   </div>
   {message&&<p role="status" className="text-[11px] text-[#AEBBD0]">{message}</p>}
  </fieldset>
 </details>;
}
