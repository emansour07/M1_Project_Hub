import {deliverySummary,cumulativePath} from './midp-summary.mjs';

const DAY=86400000, num=n=>n.toLocaleString('en-GB');
const dateFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const date=d=>dateFormat.format(new Date(d));
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const series=[
 {key:'planned',label:'Planned',color:'#3565c0'},
 {key:'arxSapac',label:'ARX → SAPAC',color:'#138061'},
 {key:'sapacMace',label:'SAPAC → MACE',color:'#b5367a'}
];

// Delivery status has already resolved the latest valid external submissions at each gate.
// Missing plans must not remove the evidence of an actual submission.
export function deliveryCurve(rows,asOf,logs=[],full=false){
 const s=deliverySummary(rows.map(r=>({plannedDate:r.plannedDate,arxSapacDate:r.sapacDate,sapacMaceDate:r.maceDate})),asOf);
 const hasPast=s.curve.some(d=>d.date<=asOf),hasFuture=s.curve.some(d=>d.date>asOf);
 const showFull=hasFuture&&(full||!hasPast);
 const points=s.curve.filter(d=>showFull||d.date<=asOf);
 const lines=series.map(({key,label,color})=>{
  const field=key+'Total',qty=points.at(-1)?.[field]||0;
  const log=logs.find(l=>l.stage===key);
  const last=points.findLast(d=>d[key])?.date;
  let through=asOf;
  if(key==='planned')through=showFull?points.at(-1).date:asOf;
  else if(log?.asOf&&/^\d{4}-\d{2}-\d{2}$/.test(log.asOf)&&Number.isFinite(Date.parse(log.asOf))&&log.asOf<asOf)
   through=last&&last>log.asOf?last:log.asOf;
  return {key,label,color,field,qty,through,available:key==='planned'||!!log||qty>0};
 });
 return {asOf,points,lines,undated:s.undated,total:s.total,showFull,hasFuture,hasPast};
}

export function curveReadout({points,lines},day){
 const point=points.findLast(p=>p.date<=day);
 return lines.map(l=>!l.available||day>l.through?null:point?.[l.field]||0);
}

function plot(host,data){
 const {points,lines,asOf,showFull}=data;
 const width=host.clientWidth;
 if(!width)return;
 if(!points.length){
  host.innerHTML='<p class="dm-empty">'+(data.total?'No planned or external submission dates for this selection.':'No deliverables match the filters.')+'</p>';
  return;
 }
 const height=180,left=width<460?41:54,right=14,top=14,bottom=height-28;
 const end=Date.parse(lines[0].through),start=Date.parse(points[0].date)-DAY;
 const x=ms=>left+(ms-start)/(end-start)*(width-left-right);
 const peak=Math.max(...lines.map(l=>l.qty),1);
 const unit=10**Math.floor(Math.log10(peak/4));
 const step=Math.max(1,Math.ceil([1,1.5,2,2.5,3,4,5,7.5,10].find(n=>n*unit>=peak/4)*unit));
 const ceiling=Math.ceil(peak/step)*step;
 const y=q=>bottom-q/ceiling*(bottom-top);
 const grid=[];
 for(let n=0;n<=ceiling;n+=step)grid.push('<path stroke="#e5e9ed" d="M'+left+' '+y(n)+' H'+(width-right)+'"/><text text-anchor="end" x="'+(left-9)+'" y="'+(y(n)+4)+'">'+num(n)+'</text>');
 const intervals=Math.min(Math.max(1,Math.floor((width-left-right)/132)),(end-start)/DAY);
 for(let i=0;i<=intervals;i++){
  const d=start+DAY*Math.round((end-start)/DAY*i/intervals);
  grid.push('<text x="'+x(d)+'" y="'+(height-6)+'" text-anchor="'+(i===0?'start':i===intervals?'end':'middle')+'">'+date(d)+'</text>');
 }
 if(showFull&&Date.parse(asOf)>start){
  const now=x(Date.parse(asOf)),nearRight=now>width-80;
  grid.push('<path stroke="#82909b" stroke-dasharray="3 4" d="M'+now+' '+top+' V'+bottom+'"/><text x="'+(now+(nearRight?-6:6))+'" y="11" text-anchor="'+(nearRight?'end':'start')+'">Today</text>');
 }
 const paths=[],dots=[];
 for(const l of lines){
  if(!l.qty)continue;
  const coords=[[left,bottom],...points.filter(d=>d[l.key]).map(d=>[x(Date.parse(d.date)),y(d[l.field])])];
  const cx=x(Date.parse(l.through)),cy=y(l.qty);
  coords.push([cx,cy]);
  const path=cumulativePath(coords,false);
  if(l.key==='planned')paths.push('<path d="'+path+' V'+bottom+' H'+left+' Z" fill="url(#dm-plan-fill)"/>');
  paths.push('<path d="'+path+'" fill="none" stroke="'+l.color+'" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>');
  dots.push('<circle cx="'+cx+'" cy="'+cy+'" r="4.3" fill="'+l.color+'" stroke="white" stroke-width="1.6"/>');
 }
 host.innerHTML='<svg width="100%" height="'+height+'"><defs><linearGradient id="dm-plan-fill" x2="0" y2="1"><stop stop-color="#456fca" stop-opacity=".13"/><stop offset="1" stop-color="#456fca" stop-opacity=".02"/></linearGradient></defs>'+grid.join('')+paths.join('')+dots.join('')+'<path class="dc-guide" stroke="#465663" stroke-dasharray="3 3"/></svg><div class="dc-tip" hidden></div>';
 const svg=host.querySelector('svg'),tip=host.querySelector('.dc-tip'),guide=host.querySelector('.dc-guide');
 const days=(end-start)/DAY;
 let current=days;
 function inspect(n){
  current=Math.min(days,Math.max(0,n));
  const d=start+DAY*current,pos=x(d),values=curveReadout(data,iso(d));
  const labels=lines.map((l,i)=>[l.label,values[i]===null?'—':num(values[i])]);
  tip.innerHTML='<b>'+date(d)+'</b>'+labels.map(([label,value])=>'<span>'+label+'<strong>'+value+'</strong></span>').join('');
  tip.hidden=false;
  tip.style.left=Math.max(0,Math.min(width-tip.offsetWidth,pos<width/2?pos+10:pos-tip.offsetWidth-10))+'px';
  guide.setAttribute('d','M'+pos+' '+top+' V'+bottom);
  svg.setAttribute('aria-valuenow',current);
  svg.setAttribute('aria-valuetext',date(d)+', '+labels.map(a=>a.join(' ')).join(', '));
 }
 const hide=()=>{tip.hidden=true;guide.removeAttribute('d');};
 for(const [k,v] of Object.entries({role:'slider',tabindex:'0','aria-label':'Inspect cumulative submissions by date','aria-valuemin':0,'aria-valuemax':days}))svg.setAttribute(k,v);
 inspect(days);hide();
 svg.onpointermove=svg.onpointerdown=e=>inspect(Math.round((e.clientX-svg.getBoundingClientRect().left-left)/(width-left-right)*days));
 svg.onpointerleave=svg.onblur=hide;
 svg.onfocus=()=>inspect(current);
 svg.onkeydown=e=>{
  if(e.key==='Escape'){hide();return;}
  const next={ArrowLeft:current-1,ArrowRight:current+1,ArrowDown:current-1,ArrowUp:current+1,Home:0,End:days,PageDown:current-7,PageUp:current+7}[e.key];
  if(next!==undefined){e.preventDefault();inspect(next);}
 };
}

export function setupDeliveryCurve(host){
 host.innerHTML='<div class="dc-head"><h2>Planned vs actual</h2><div class="dc-series"></div><div class="dm-seg" role="group" aria-label="Chart period"><button data-range="past">To date</button><button data-range="full">Full plan</button></div><button class="dc-fold" aria-expanded="true" aria-controls="dc-body" aria-label="Collapse chart">⌃</button></div><div id="dc-body"><div class="dc-plot"></div><div class="dc-notes"></div></div>';
 const plotArea=host.querySelector('.dc-plot'),body=host.querySelector('#dc-body'),fold=host.querySelector('.dc-fold');
 let full=false,data,source;
 const draw=()=>{if(data&&!body.hidden)plot(plotArea,data);};
 const observer=new ResizeObserver(draw);
 observer.observe(plotArea);
 fold.onclick=()=>{
  body.hidden=!body.hidden;
  fold.setAttribute('aria-expanded',!body.hidden);
  fold.setAttribute('aria-label',body.hidden?'Expand chart':'Collapse chart');
  draw();
 };
 const update=(rows,report)=>{
  source=[rows,report];
  data=deliveryCurve(rows,report.asOf,report.sources.logs,full);
  host.querySelector('.dc-series').innerHTML=data.lines.map(l=>'<span style="--dc:'+l.color+'">'+l.label+' <strong>'+(l.available?num(l.qty):'—')+'</strong></span>').join('');
  host.querySelectorAll('[data-range]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.range==='full')===data.showFull)));
  host.querySelector('.dm-seg').hidden=!data.hasFuture||!data.hasPast;
  const note=['Cumulative deliverables','Planned through '+date(data.lines[0].through)];
  if(data.undated)note.push(num(data.undated)+' without a planned date');
  for(const l of data.lines.slice(1))note.push(l.label+(l.available?' through '+date(l.through):' unavailable'));
  host.querySelector('.dc-notes').textContent=note.join('  ·  ');
  draw();
 };
 host.querySelectorAll('[data-range]').forEach(b=>b.onclick=()=>{full=b.dataset.range==='full';update(...source);});
 return update;
}
