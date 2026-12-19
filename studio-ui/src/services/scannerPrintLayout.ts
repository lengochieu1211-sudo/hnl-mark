/** Point-exact physical print placement for two ID-1 Vietnamese CCCD sides.
 * Print at Actual Size 100%; no image pixel scaling can set a printer's scale. */
export function idCardPrintLayout(pw:number,ph:number,margin:number,count:number,gap:number){
 if(!Number.isInteger(count)||count<1||count>2)throw Error('Chỉ hỗ trợ một hoặc hai mặt CCCD trên mỗi trang');
 const w=85.60*72/25.4,h=53.98*72/25.4;
 const used=count*w+(count-1)*gap;
 if(used>pw-2*margin||h>ph-2*margin)
  throw Error('Khổ giấy hoặc lề không đủ chỗ in CCCD 85,60 × 53,98 mm. Chọn A4 hay giảm lề.');
 return Array.from({length:count},(_,i)=>({w,h,x:(pw-used)/2+i*(w+gap),y:(ph-h)/2}));
}


/** Layout is computed once in PDF points, bottom-left origin. The screen
 * preview consumes exactly the same placements (with only a y-axis flip). */
export type IdCardMarginsMm={top:number;right:number;bottom:number;left:number};
export type IdCardLayoutOptions={
 facesPerPerson:1|2;peoplePerPage:number;peopleColumns:number;
 pairDirection:'horizontal'|'vertical';alignX:'left'|'center'|'right';
 alignY:'top'|'center'|'bottom';faceGapMm:number;personGapMm:number;
 marginsMm?:IdCardMarginsMm;
};
export const DEFAULT_ID_CARD_LAYOUT:IdCardLayoutOptions={
 facesPerPerson:2,peoplePerPage:1,peopleColumns:1,pairDirection:'horizontal',
 alignX:'center',alignY:'center',faceGapMm:6,personGapMm:8,
};
export type IdCardPlacement={x:number;y:number;w:number;h:number;imageIndex:number;personIndex:number;faceIndex:number};
export type IdCardPagePlan={cards:IdCardPlacement[]};
const mmToPt=(n:number)=>n*72/25.4;
const inRange=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;

export function planIdCardPages(pw:number,ph:number,marginPt:number,imageCount:number,opts:IdCardLayoutOptions):IdCardPagePlan[]{
 if(!Number.isFinite(pw)||!Number.isFinite(ph)||pw<=0||ph<=0||
    !Number.isFinite(marginPt)||marginPt<0)throw Error('Khổ giấy hoặc lề không hợp lệ.');
 if(!Number.isInteger(imageCount)||imageCount<1||imageCount>80)throw Error('Hãy chọn từ 1 đến 80 ảnh CCCD.');
 const {facesPerPerson,peoplePerPage,peopleColumns,pairDirection,alignX,alignY,faceGapMm,personGapMm}=opts;
 if(![1,2].includes(facesPerPerson)||!Number.isInteger(peoplePerPage)||!inRange(peoplePerPage,1,8)||
    !Number.isInteger(peopleColumns)||!inRange(peopleColumns,1,3)||
    !['horizontal','vertical'].includes(pairDirection)||!['left','center','right'].includes(alignX)||
    !['top','center','bottom'].includes(alignY)||!inRange(faceGapMm,0,30)||!inRange(personGapMm,0,30))
  throw Error('Tùy chọn bố trí CCCD không hợp lệ.');
 if(imageCount%facesPerPerson!==0)throw Error('Chế độ hai mặt cần số ảnh chẵn, theo thứ tự trước – sau của từng người. Chọn một mặt nếu chỉ in một mặt.');
 const m=opts.marginsMm;
 if(m&&![m.top,m.right,m.bottom,m.left].every(n=>inRange(n,0,30)))throw Error('Lề CCCD cần nằm trong khoảng 0–30 mm.');
 const top=m?mmToPt(m.top):marginPt,right=m?mmToPt(m.right):marginPt,
  bottom=m?mmToPt(m.bottom):marginPt,left=m?mmToPt(m.left):marginPt;
 const innerW=pw-left-right,innerH=ph-top-bottom;
 const w=mmToPt(85.60),h=mmToPt(53.98),faceGap=mmToPt(faceGapMm),personGap=mmToPt(personGapMm);
 const paired=facesPerPerson===2;
 const horizontal=paired&&pairDirection==='horizontal',vertical=paired&&!horizontal;
 const blockW=horizontal?2*w+faceGap:w,blockH=vertical?2*h+faceGap:h;
 const people=imageCount/facesPerPerson;
 const plans:IdCardPagePlan[]=[];
 for(let start=0;start<people;start+=peoplePerPage){
  const n=Math.min(peoplePerPage,people-start),columns=Math.min(n,peopleColumns),rows=Math.ceil(n/columns);
  const usedW=columns*blockW+(columns-1)*personGap,usedH=rows*blockH+(rows-1)*personGap;
  if(usedW>innerW+1e-7||usedH>innerH+1e-7)
   throw Error('Không đủ chỗ trên khổ giấy để giữ đúng kích thước CCCD. Giảm số người/cột, khoảng cách hoặc lề; hoặc đổi hướng giấy.');
  const yOffset=alignY==='bottom'?0:alignY==='center'?(innerH-usedH)/2:innerH-usedH;
  const cards:IdCardPlacement[]=[];
  for(let row=0;row<rows;row++){
   const rowCount=Math.min(columns,n-row*columns),rowW=rowCount*blockW+(rowCount-1)*personGap;
   const xOffset=alignX==='left'?0:alignX==='center'?(innerW-rowW)/2:innerW-rowW;
   for(let col=0;col<rowCount;col++){
    const personIndex=start+row*columns+col;
    const bx=left+xOffset+col*(blockW+personGap);
    const by=bottom+yOffset+usedH-blockH-row*(blockH+personGap);
    for(let side=0;side<facesPerPerson;side++){
     cards.push({w,h,x:bx+(horizontal?side*(w+faceGap):0),y:by+(vertical?(1-side)*(h+faceGap):0),
      imageIndex:personIndex*facesPerPerson+side,personIndex,faceIndex:side});
    }
   }
  }
  plans.push({cards});
 }
 return plans;
}
