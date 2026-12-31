/** Orientation evidence, not identity extraction. OCR strings never leave
 * the caller; only bounded numeric scores and quarter-turn corrections are kept. */
export type TextQuarterTurn=0|90|180|270;
export type TextDirectionEvidence={turn:TextQuarterTurn;confidence:number;words:number;letters:number;labels:number;score:number};
export type TextDirectionResult={turn:TextQuarterTurn;reliable:boolean;reason:'recognized'|'uncertain'|'unavailable'|'busy'|'cancelled'};
const LABELS=[
 'cong hoa xa hoi chu nghia','doc lap tu do','viet nam','can cuoc','can cuoc cong dan',
 'giay phep lai xe','driving licence','driving license','driver license','identity card','citizen identity',
 'ho va ten','ho ten','full name','ngay sinh','date of birth','quoc tich','nationality','noi cu tru',
 'noi thuong tru','place of residence','que quan','ngay cap','issued date','co gia tri den','hang lai xe',
 'thong bao','hop dong','tai lieu','bien ban','hoa don','cong ty','chung nhan','giay xac nhan','noi dung',
 'ngay thang','bao cao','signature','document','certificate','invoice','address','please','the following'
];
export function scoreTextDirection(turn:TextQuarterTurn,text:unknown,confidence:unknown):TextDirectionEvidence{
 const conf=typeof confidence==='number'&&Number.isFinite(confidence)?Math.max(0,Math.min(100,confidence)):0;
 const raw=typeof text==='string'?text.slice(0,12000):'';
 const normalized=raw.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d');
 const tokens:string[]=Array.from(normalized.match(/[a-z]+/g)||[]);
 const words=tokens.filter(t=>t.length>=2&&t.length<=28&&/[aeiouy]/.test(t));
 const letters=words.reduce((n,w)=>n+w.length,0);
 const clean=' '+tokens.join(' ')+' ';
 const labels=LABELS.filter(label=>clean.includes(' '+label+' ')).length;
 // Confidence alone can rate upside-down OCR noise highly; require recognizable
 // alphabetic evidence and separation from the nearest competing orientation.
 const noise=raw.replace(/[\p{L}\p{N}\p{M}\s.,:;()\-/#]/gu,'').length;
 const score=conf+Math.min(21,words.length*1.4)+Math.min(24,labels*6)-Math.min(18,noise*.6);
 return {turn,confidence:conf,words:words.length,letters,labels,score};
}
export function chooseTextDirection(candidates:TextDirectionEvidence[]):TextDirectionResult{
 const unsure:TextDirectionResult={turn:0,reliable:false,reason:'uncertain'};
 if(candidates.length!==4||new Set(candidates.map(c=>c.turn)).size!==4)return unsure;
 const sorted=[...candidates].sort((a,b)=>b.score-a.score),winner=sorted[0],runner=sorted[1];
 if(winner.words<4||winner.letters<16||winner.confidence<62)return unsure;
 const labelStrong=winner.labels>=1&&winner.confidence>=65;
 const genericStrong=winner.words>=7&&winner.confidence>=78;
 if(!labelStrong&&!genericStrong)return unsure;
 if(winner.score-runner.score<13)return unsure;
 return {turn:winner.turn,reliable:true,reason:'recognized'};
}
