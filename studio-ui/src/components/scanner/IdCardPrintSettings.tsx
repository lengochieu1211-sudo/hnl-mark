import React,{useState} from 'react';
import {ChevronDown} from 'lucide-react';
import type {IdCardLayoutOptions,IdCardPagePlan,IdCardMarginsMm} from '../../services/scannerPrintLayout';

type Props={
 options:IdCardLayoutOptions;onChange:(next:IdCardLayoutOptions)=>void;
 width:number;height:number;marginMm:number;
 pages:IdCardPagePlan[];error:string;images:{name:string;url?:string}[];
};
const field='block w-full min-w-0 mt-1 bg-[#101E32] border border-white/15 rounded-lg h-10 px-2 text-xs text-white';
const margins:[keyof IdCardMarginsMm,string][]=[['top','Trên'],['bottom','Dưới'],['left','Trái'],['right','Phải']];
const numberField=(s:string)=>Math.min(30,Math.max(0,Number(s)||0));

export function IdCardPrintSettings({options:o,onChange,width,height,marginMm,pages,error,images}:Props){
 const [pageIndex,setPageIndex]=useState(0);
 const index=Math.min(pageIndex,Math.max(0,pages.length-1)),current=pages[index];
 const change=<K extends keyof IdCardLayoutOptions>(k:K,v:IdCardLayoutOptions[K])=>{onChange({...o,[k]:v});setPageIndex(0);};
 return <div data-hnl-id-print-layout="true" className="space-y-3 rounded-xl border border-[#E2B74B]/30 bg-[#E2B74B]/5 p-3">
  <p className="text-xs font-semibold text-[#E2B74B]">Bố trí CCCD · 85,60 × 53,98 mm mỗi mặt</p>
  <div className="grid grid-cols-2 gap-2">
   <label className="text-xs text-[#AEBBD0]">Mỗi người
    <select className={field} value={o.facesPerPerson} onChange={e=>change('facesPerPerson',Number(e.target.value) as 1|2)}>
     <option value={1}>Một mặt</option><option value={2}>Hai mặt trước/sau</option>
    </select>
   </label>
   <label className="text-xs text-[#AEBBD0]">Số người / trang
    <select className={field} value={o.peoplePerPage} onChange={e=>change('peoplePerPage',Number(e.target.value))}>
     {Array.from({length:8},(_,i)=><option key={i+1} value={i+1}>{i+1} người</option>)}
    </select>
   </label>
   <label className="text-xs text-[#AEBBD0]">Số cột người
    <select className={field} value={o.peopleColumns} onChange={e=>change('peopleColumns',Number(e.target.value))}>
     {[1,2,3].map(n=><option key={n} value={n}>{n} cột</option>)}
    </select>
   </label>
   {o.facesPerPerson===2&&<label className="text-xs text-[#AEBBD0]">Hai mặt thẻ
    <select className={field} value={o.pairDirection} onChange={e=>change('pairDirection',e.target.value as IdCardLayoutOptions['pairDirection'])}>
     <option value="horizontal">Cạnh nhau</option><option value="vertical">Trên / dưới</option>
    </select>
   </label>}
   <label className="text-xs text-[#AEBBD0]">Căn ngang
    <select className={field} value={o.alignX} onChange={e=>change('alignX',e.target.value as IdCardLayoutOptions['alignX'])}>
     <option value="left">Trái</option><option value="center">Giữa</option><option value="right">Phải</option>
    </select>
   </label>
   <label className="text-xs text-[#AEBBD0]">Căn dọc
    <select className={field} value={o.alignY} onChange={e=>change('alignY',e.target.value as IdCardLayoutOptions['alignY'])}>
     <option value="top">Trên</option><option value="center">Giữa</option><option value="bottom">Dưới</option>
    </select>
   </label>
  </div>
  <details className="group rounded-lg bg-[#101E32] border border-white/10 p-2">
   <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-2 cursor-pointer text-xs font-medium min-h-9">Khoảng cách và lề riêng <ChevronDown size={18} aria-hidden="true" className="text-[#E2B74B] shrink-0 transition-transform group-open:rotate-180"/></summary>
   <div className="grid grid-cols-2 gap-2 mt-2">
    {o.facesPerPerson===2&&<label className="text-xs text-[#AEBBD0]">Giữa hai mặt (mm)
     <input className={field} type="number" min={0} max={30} value={o.faceGapMm} onChange={e=>change('faceGapMm',numberField(e.target.value))}/>
    </label>}
    <label className="text-xs text-[#AEBBD0]">Giữa các người (mm)
     <input className={field} type="number" min={0} max={30} value={o.personGapMm} onChange={e=>change('personGapMm',numberField(e.target.value))}/>
    </label>
   </div>
   <label className="flex gap-2 items-center mt-2 min-h-9 text-xs"><input type="checkbox" className="accent-[#E2B74B]" checked={!!o.marginsMm}
    onChange={e=>change('marginsMm',e.target.checked?{top:marginMm,bottom:marginMm,left:marginMm,right:marginMm}:undefined)}/>Tùy chỉnh 4 lề riêng</label>
   {o.marginsMm&&<div className="grid grid-cols-2 gap-2">{margins.map(([key,label])=><label key={key} className="text-xs text-[#AEBBD0]">Lề {label.toLowerCase()} (mm)
    <input className={field} type="number" min={0} max={30} value={o.marginsMm![key]} onChange={e=>change('marginsMm',{...o.marginsMm!,[key]:numberField(e.target.value)})}/>
   </label>)}</div>}
  </details>
  <p className="text-[11px] text-[#AEBBD0]">{o.facesPerPerson===2?'Xếp ảnh theo từng cặp: trước 1, sau 1, trước 2, sau 2…':'Mỗi ảnh tương ứng một người.'} In PDF ở 100% / Actual size.</p>
  {error?<p role="alert" className="text-xs text-red-300 rounded-lg bg-red-950/40 p-2">{error}</p>:current?<div className="space-y-2">
   <div className="flex gap-2 items-center justify-between text-xs"><span className="font-semibold">Xem trước tờ {index+1}/{pages.length}</span>
    <span className="text-[#AEBBD0]">{current.cards.length} mặt</span></div>
   <div role="img" aria-label={`Bố trí tờ ${index+1}, ${current.cards.length} mặt CCCD`}
    className="relative bg-white rounded-sm mx-auto overflow-hidden shadow-md" style={{width:`min(100%, ${Math.round(Math.min(330,390*width/height))}px)`,aspectRatio:`${width} / ${height}`}}>
    {current.cards.map(c=>{const image=images[c.imageIndex];const label=`Người ${c.personIndex+1}${o.facesPerPerson===2?(c.faceIndex===0?' · Trước':' · Sau'):''}`;
     return <div key={c.imageIndex} title={`${label} — ${image?.name||''}`} className="absolute overflow-hidden border border-slate-400 bg-slate-100 flex items-center justify-center"
      style={{left:`${100*c.x/width}%`,top:`${100*(height-c.y-c.h)/height}%`,width:`${100*c.w/width}%`,height:`${100*c.h/height}%`}}>
      {image?.url?<img src={image.url} className="w-full h-full object-fill" alt={label}/>:<span className="text-[9px] leading-tight text-center text-slate-700 px-1">{label}</span>}
      <span className="absolute top-0 left-0 bg-black/70 text-white px-1 text-[9px] leading-4">{c.imageIndex+1}</span>
     </div>;
    })}
   </div>
   {pages.length>1&&<div className="flex items-center justify-center gap-2">
    <button type="button" disabled={index===0} onClick={()=>setPageIndex(index-1)} className="min-h-9 px-3 bg-[#17253D] rounded-lg text-xs disabled:opacity-40">Tờ trước</button>
    <button type="button" disabled={index>=pages.length-1} onClick={()=>setPageIndex(index+1)} className="min-h-9 px-3 bg-[#17253D] rounded-lg text-xs disabled:opacity-40">Tờ sau</button>
   </div>}
  </div>:<p className="text-xs text-[#AEBBD0]">Chọn ảnh CCCD để xem trước cách bố trí.</p>}
 </div>;
}
