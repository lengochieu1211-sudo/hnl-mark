/** Non-overlapping integer rectangles covering every nonzero stamp alpha.
 * Analyze only an already-rendered stamp cache, never camera pixels. */
export type StampTile={x:number;y:number;w:number;h:number};
export function sparseStampTiles(data:Uint8ClampedArray,width:number,height:number,tile=128):StampTile[]|null{
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<=0||height<=0||width*height>1920*1080||data.length!==width*height*4||!Number.isSafeInteger(tile)||tile<16)return null;
 const cols=Math.ceil(width/tile),rows=Math.ceil(height/tile),tiles:StampTile[]=[];
 let previous=new Map<string,StampTile>(),area=0;
 for(let ty=0;ty<rows;ty++){
  const y=ty*tile,h=Math.min(tile,height-y),next=new Map<string,StampTile>();
  let start=-1;
  for(let tx=0;tx<=cols;tx++){
   let visible=false;
   if(tx<cols){
    const x=tx*tile,end=Math.min(x+tile,width);
    for(let yy=y;yy<y+h&&!visible;yy++)for(let xx=x;xx<end;xx++)if(data[(yy*width+xx)*4+3]!==0){visible=true;break;}
   }
   if(visible){if(start<0)start=tx;continue;}
   if(start<0)continue;
   const x=start*tile,w=Math.min(tx*tile,width)-x,key=x+':'+w;
   area+=w*h;
   const prior=previous.get(key);
   if(prior){prior.h+=h;next.set(key,prior);}
   else{const rect={x,y,w,h};tiles.push(rect);next.set(key,rect);}
   start=-1;
  }
  previous=next;
 }
 return tiles.length<=16&&area<=width*height*.7?tiles:null;
}
