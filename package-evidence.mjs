import {reviewRef} from './package-submissions.mjs';
import {assetCodes} from './asset-names.mjs';
const uniq=xs=>[...new Set(xs.filter(Boolean))];
const stage=s=>({'2':'22','3':'32','4':'42','5':'05'})[String(s).match(/^RIBA\s*([2345])$/i)?.[1]]||(/^(22|32|42|05|XX)$/.test(s)?s:'');
const area=s=>({island:'102',mainland:'121',general:'FXX',subsea:'FYY'})[s?.toLowerCase()]||'';
function matchTracker(r,codes){
 const parcel=area(r.area),phase=stage(r.stage),d=r.discipline.toLowerCase(),asset=r.asset.toUpperCase();
 const discipline=({structural:'STR',structure:'STR',earthworks:'EWK',earthwork:'EWK',architecture:'ARCH',electrical:'ELE','electrical (lv & mv)':'ELE',roads:'CVL','potable water':'WUT','fire fighting':'WUT',stormwater:'WUT','stormwater ponds':'WUT','street lighting':'DUT','medium voltage':'DUT'})[d];
 if(!phase&&!r.stage&&/^str - (materials report|durability assessment report)(?:_r\d+)?$/i.test(d)&&parcel==='FXX'){
  const title=d.replace(/_r\d+$/,'').replace(/^str - /,'');
  return [...codes].filter(([k,p])=>k.startsWith('M1-FXX-')&&k.endsWith('-GEN')&&p.titles.some(t=>t===title||t==='structural '+title)).map(([k])=>k);
 }
 if(!phase)return [];
 if(/^marine$/i.test(r.area)){
  if(/^bod - (subsea|intake)/.test(d))return [...codes].filter(([k,p])=>p.stage===phase&&p.titles.some(t=>t.startsWith(d.includes('subsea')?'basis of design for subsea transmission pipeline':'basis of design for swro seawater intake'))).map(([k])=>k);
  if(phase==='22'&&/^subsea pip/.test(d))return [...codes.keys()].filter(k=>/^M1-FYY-22-SS[12]-WUT$/.test(k));
  if(phase==='22'&&d==='intake outfall')return [...codes.keys()].filter(k=>/^M1-121-22-SWO-(MAR|WUT)$/.test(k));
 }
 if(!parcel||!asset)return [];
 const code=asset==='XXX'&&d==='roads'?'ERF':asset==='UTL'?'ESU':asset==='SP'?'SWP':asset;
 return [...codes].filter(([k,p])=>k.startsWith('M1-'+parcel+'-'+phase+'-')&&p.aliases.includes(code)&&
   (discipline===p.discipline||d===p.discipline.toLowerCase()||d==='civil'&&['EWK','CVL'].includes(p.discipline))).map(([k])=>k);
}

export function packageEvidence(tracker,rows){
 const codes=new Map(),byRef=new Map(),byCode=new Map();
 for(const r of rows){
  const k=r.packageCode;
  if(!k||r.isUnmapped)continue;
  if(!codes.has(k)){
   const a=assetCodes(r.scopeId);
   codes.set(k,{stage:r.stage,aliases:uniq([a.latest,a.contract,k.split('-')[3]]),discipline:k.split('-').at(-1),titles:[]});
  }
  if(r.description)codes.get(k).titles.push(r.description.trim().toLowerCase());
  for(const e of r.submissions?.arxSapac?.history||[]){
   const ref=reviewRef(e.reference);if(!ref)continue;
   if(!byRef.has(ref))byRef.set(ref,new Set());
   byRef.get(ref).add(k);
  }
 }
 const events=(tracker?.rows||[]).map(r=>{
  const direct=r.reference?[...byRef.get(r.reference)||[]]:[];
  const inferred=r.source==='ACC'||r.reason?[]:matchTracker(r,codes);
  const conflict=direct.length&&inferred.length&&!inferred.some(k=>direct.includes(k));
  // A marine review listing both drawings and a report can span MAR and WUT.
  const splitMarine=r.area==='Marine'&&r.discipline.toLowerCase()==='intake outfall'&&+r.drawings>0&&+r.reports>0;
  const keys=r.reason?[]:direct.length?direct:inferred.length===1||splitMarine?inferred:[];
  const basis=r.reason||(direct.length?'ACC files':keys.length?'Package match':inferred.length?'Multiple packages':'Unassigned');
  const note=conflict?'Check package against ACC files':r.trackerDate&&r.trackerDate!==r.date?'ACC date used':'';
  const record={...r,keys,basis,note};
  for(const k of keys){
   if(!byCode.has(k))byCode.set(k,[]);
   byCode.get(k).push(record);
  }
  return record;
 });
 return {events,byCode};
}

export function packageColumns(data,byCode,rows){
 const codes=new Map();
 for(const r of rows){
  if(!r.packageCode)continue;
  const k=JSON.stringify([r.region,r.packageCode.split('-')[1],r.stage,r.scopeId,r.discipline]);
  codes.set(k,r.packageCode);
 }
 const packages=data.packages.map(p=>{
  const f=p.filters,ids=f.asset||['General'],disc=f.discipline?.[0]||'General';
  const members=uniq(ids.map(id=>codes.get(JSON.stringify([f.region[0],f.packageParcel[0],f.stage[0],id,disc]))));
  const found=uniq(members.flatMap(k=>byCode.get(k)||[])).sort((a,b)=>b.date.localeCompare(a.date));
  const ref=uniq(found.map(e=>e.reference?'#'+e.reference:'No reference')).join(', ');
  const source=uniq(found.flatMap(e=>e.source==='Both'?['Tracker','ACC']:[e.source])).sort().join(' + ');
  const partial=members.some(k=>!byCode.has(k));
  return {...p,cells:[...p.cells,found.length?(partial?'Some assets':'Submitted'):'',ref,found[0]?.date||'',source]};
 });
 return {...data,packages,headers:[...data.headers,'SAPAC submission','ACC reference','Latest sub date','Evidence']};
}

export function evidenceFilter(items,mode){
 switch(mode){
  case 'submitted':return !!items.length;
  case 'withRef':return items.some(e=>e.reference);
  case 'withoutRef':return items.some(e=>!e.reference);
  case 'trackerOnly':return items.length>0&&items.every(e=>e.source==='Tracker');
  case 'missing':return !items.length;
  default:return true;
 }
}
export function reviewTable(events){
 const header=['Package code','ACC reference','Submission date','Source','Tracker date','ACC date','Status','Area','Stage','Asset','Discipline / workflow','Drawings','Model files','Reports','Received','Match','Note','Tracker tab'];
 return [header,...events.map(e=>[e.keys.join(', '),e.reference?'#'+e.reference:'No reference',e.date,e.source,e.trackerDate,e.accDates.join(', '),e.status,e.area,e.stage,e.asset,e.discipline,e.drawings,e.models,e.reports,e.received,e.basis,e.note,e.sheet])];
}
