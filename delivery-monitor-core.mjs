import {deliverableCategory,deliverableStage,stageLabel,filterDeliverables,withDisciplineRules} from './delivery-core.mjs';
import {submissionResolver,resolveReviewFile,isExcludedWorkflow,isBoundPackage,isSupportingAttachment} from './submissions-core.mjs';
import {assetCodes} from './asset-names.mjs';

// Latest (R01) code first, then the contractual code: the same label every dashboard section uses.
// Scope IDs remain the stable grouping keys; these labels do not rename documents.
export function deliveryAssetCodes(scopeId){return assetCodes(scopeId).label;
}

export const DELIVERY_STATES=[
 {key:'outstanding',label:'Outstanding',color:'#8a919b'},
 {key:'progress',label:'In progress',color:'#397fbe'},
 {key:'submitted',label:'Submitted to SAPAC',color:'#228466'},
 {key:'mace',label:'Submitted to MACE',color:'#b5367a'},
 {key:'approved',label:'Approved by MACE',color:'#7cc243'},
 {key:'returned',label:'Returned — awaiting resubmission',color:'#e38a27'}
];
export const HIERARCHY=['region','asset','discipline','stage'];
export const COMPLETED_STATES=['submitted','mace','approved'];
export const PACKAGE_HEADERS=['No.','Package code','Area / parcel','Stage','Asset','Discipline','Drawings','Models','Reports','Other','Total'];
const packageAssetCode=id=>assetCodes(id).latest||id;
// The combined General TIDP has a number of source tabs. Keep its original
// parcel, stage, document and review evidence, but do not package by tab.
export const generalTidp=r=>/^Project-(?:ATM-)?GEN$/.test(r.scopeId)||/_TIDP_GEN(?:\.|$)/i.test(r.sourceName||'');
// SWRO packages use the document's discipline field. Shared sheet types
// (CS000, LD000) and models with no discipline (BMXXX) keep the source tab.
const swroCodes={GEXXX:'GEN',GB001:'GEN',BM010:'ARCH',BM012:'STR',BM018:'MECH',
 BM019:'ELE',BM020:'PLU',BM022:'ELE',BM023:'ELV',BM024:'FLS',CV605:'EWK',CV606:'EWK',SW721:'SWD'};
function swroDiscipline(r){
 if(!['Mainland-SWR','Mainland-SIO'].includes(r.scopeId)||r.isUnmapped||generalTidp(r))return r.discipline;
 const code=String(r.name||'').split('-')[5]?.toUpperCase()||'';
 if(Object.hasOwn(swroCodes,code))return swroCodes[code];
 const prefix=/^([A-Z]{2})\d{3}$/.exec(code)?.[1];
 return DISCIPLINE_CODES[prefix]?.[0]||r.discipline;
}
export function packageRow(r){
 if(generalTidp(r))return {...r,deliveryScope:deliveryScope(r),scopeId:'General',assetLabel:'General',discipline:'General',generalTidp:true};
 const discipline=swroDiscipline(r);
 return discipline===r.discipline?r:{...r,discipline};
}
const comparePackageText=new Intl.Collator('en',{numeric:true}).compare;
const packageDiscipline={ARCH:'Architecture',STR:'Structural',EWK:'Earthworks',MECH:'Mechanical',ELE:'Electrical',PLU:'Plumbing',FFI:'Fire fighting',ELV:'Extra low voltage',GEO:'Geotechnical',LAN:'Landscape',LAND:'Landscape',FLS:'Fire & life safety',BMS:'Building management',CVL:'Civil',WUT:'Wet utilities',DUT:'Dry utilities',SIGN:'Signage',SWD:'Signage & wayfinding',GEN:'General',CHW:'Chilled water',MAR:'Marine'};
const packageParcel=r=>['102','121','FXX','FYY'].includes(r.actualParcel)?r.actualParcel:r.name?.split('-')[1]||'Not provided';
const packageStage={'22':'RIBA 2 · 22','32':'RIBA 3 · 32','42':'RIBA 4 · 42','05':'RIBA 5 · 05','XX':'General · XX'};
function packageReference(parcel,stage,ids,discipline){
 return ['M1',parcel,stage,...(discipline==='General'?['GEN']:[ids.map(packageAssetCode).join('+'),discipline])].join('-');
}
// Each register row retains its individual package even in a combined asset view.
export function deliveryPackageCode(entry){
 if(entry.isUnmapped)return '';
 const r=packageRow(entry);
 return packageReference(packageParcel(r),r.stage||deliverableStage(r),[r.scopeId],r.discipline);
}
// The MIDP row is the unit of count. A document can have many formats and reviews.
export function deliveryPackages(rows,combine=false){
 const groups=new Map(),totals=[0,0,0,0,0];
 for(const entry of rows){
  if(entry.isUnmapped)continue;
  const r=packageRow(entry);
  const code=packageParcel(r);
  const area=r.region+(code?' · '+code:''),id=JSON.stringify([area,r.stage,combine?'':r.scopeId,r.discipline]);
  if(!groups.has(id))groups.set(id,{area,code,region:r.region,stage:r.stage,discipline:r.discipline,assets:new Map(),counts:[0,0,0,0,0]});
  const g=groups.get(id),type=({Drawings:0,Models:1,Reports:2})[r.category]??3;
  const label=r.assetLabel?.split(' · ')[0]||deliveryAssetCodes(r.scopeId)||r.scopeId;
  // SW1 and SWO have no contractual code and belong to separate SWRO packages.
  const swro=r.scopeId==='Mainland-SWR'||r.scopeId==='Mainland-SIO';
  g.assets.set(r.scopeId,swro&&r.scopeName?packageAssetCode(r.scopeId)+' · '+r.scopeName:label);
  g.counts[type]++;g.counts[4]++;totals[type]++;totals[4]++;
 }
 const compare=comparePackageText;
 const packages=[...groups.values()].map(g=>{
  const name=packageDiscipline[g.discipline],discipline=name?name+' ('+g.discipline+')':g.discipline;
  const ids=[...g.assets.keys()].sort((a,b)=>compare(packageAssetCode(a),packageAssetCode(b)));
  const assets=ids.map(id=>g.assets.get(id)).join(', ');
  // Package references depend on membership, never on page order or the status of a document.
  const code=packageReference(g.code,g.stage,ids,g.discipline);
  return {...g,ids,assets,disciplineLabel:discipline,packageCode:code};
 }).sort((a,b)=>compare(a.code,b.code)||stageRank(a.stage)-stageRank(b.stage)||compare(a.stage,b.stage)
   ||compare(a.assets,b.assets)||compare(a.disciplineLabel,b.disciplineLabel)||compare(a.region,b.region))
 .map((g,i)=>({
  cells:[i+1,g.packageCode,g.area,packageStage[g.stage]||STAGE_SHORT[g.stage]||g.stage,g.assets,g.disciplineLabel,...g.counts],
  filters:{region:[g.region],packageParcel:[g.code],stage:[g.stage],...(g.discipline==='General'?{packageGeneral:['yes']}:{asset:g.ids,discipline:[g.discipline]})}
 }));
 return {packages,totals,headers:PACKAGE_HEADERS};
}
// Short stage names for charts, and their delivery order (code 05 is RIBA 5, so code order would mislead).
export const STAGE_SHORT={'21':'RIBA 2 · 50%','22':'RIBA 2 · 100%','31':'RIBA 3 · 50%','32':'RIBA 3 · 100%','41':'RIBA 4 · 50%','42':'RIBA 4 · 42','05':'RIBA 5','06':'Redline','07':'As-built','XX':'General','Not provided':'No stage'};
const STAGE_ORDER=['00','01','21','22','31','32','41','42','05','06','07','XX'],stageRank=c=>{const i=STAGE_ORDER.indexOf(c);return i<0?STAGE_ORDER.length:i;};
export function deliveryStages(rows){return [...new Set(rows.map(r=>r.stage))].sort((a,b)=>stageRank(a)-stageRank(b)||String(a).localeCompare(String(b),undefined,{numeric:true}));}
export const MAX_STAGE_COLUMNS=6;
// Contractual scope, as highlighted green in the MIDP Summary (28 Nov 2026): the stages delivered after the stage received.
// Incoming RIBA 3 -> RIBA 4 (42) and RIBA 5 (05) are contractual. Incoming RIBA 4 -> RIBA 5 (05) only.
// An asset in neither list is unconfirmed and is not highlighted. Update both lists when the MIDP Summary changes.
const INCOMING={'RIBA 3':['Island-DC1','Island-ST1','Island-DT1','Island-G01','Island-G02','Island-SG1','Mainland-G03','Mainland-SG2','Mainland-SWR','Mainland-SIO','Subsea-SS1','Subsea-SS2'],
 'RIBA 4':['Island-A33','Island-A36','Island-A37','Island-A48','Island-A52','Island-A55','Island-A57','Island-C48','Island-D48','Island-E48','Island-EW-GRD','Island-EW-LAN','Island-EW-ROD','Island-EW-UTL','Mainland-DI1','Mainland-EW-GRD','Mainland-EW-LAN','Mainland-EW-ROD','Mainland-EW-UTL','Mainland-FP1','Mainland-SL1','Mainland-SL2','Mainland-SP','Mainland-VS1','Mainland-WP1','Mainland-WT1','Mainland-WT2']};
const CONTRACT_STAGES={'RIBA 3':['42','05'],'RIBA 4':['05']};
export const incomingStage=scopeId=>Object.keys(INCOMING).find(k=>INCOMING[k].includes(scopeId))||null;
// true / false for a known asset, null when the asset's incoming stage is not confirmed.
export function contractualStage(scopeId,stage){const incoming=incomingStage(scopeId);return incoming?CONTRACT_STAGES[incoming].includes(stage):null;}
// Only a green asset-stage combination counts as Original, including in GEN.
export function additionalStage(scopeId,stage){
 return contractualStage(scopeId,stage)!==true;
}
// Same scope partition as the approved MIDP export. Keep the source asset on federation rows.
export function deliveryScope(r){
 if(r.isUnmapped)return '';
 if(r.generalTidp&&r.deliveryScope)return r.deliveryScope;
 return additionalStage(r.scopeId,r.stage||deliverableStage(r))?'additional':'original';
}
// P, A and D are independent counts. Repeated files or reviews never multiply a TIDP row.
export const STAGE_SCOPES=['original','additional','total'];
export const STAGE_MEASURES=['planned','available','delivered'];
export function stageEvidence(row,sources){
 const available=!sources||sources.arxReviews;
 const delivered=!sources||sources.logs?.some(log=>log.stage==='arxSapac');
 return {planned:1,available:available?Number(!!row.arxReviews?.length):null,
  delivered:delivered?Number(!!row.sapacDate):null};
}
export function stageCellRows(rows,{stage,scope,measure},sources){
 return rows.filter(row=>{
  const key=deliveryScope(row);
  return key&&(scope==='total'||scope===key)&&(!stage||stage===(row.stage||deliverableStage(row)))&&stageEvidence(row,sources)[measure]===1;
 });
}
export function stageQuantities(rows,sources){
 const zero={...stageEvidence({},sources),planned:0};
 const empty=()=>Object.fromEntries(STAGE_SCOPES.map(key=>[key,{...zero}]));
 const counts=new Map(),total=empty();
 for(const row of rows){
  const scope=deliveryScope(row);
  if(!scope)continue;
  const stage=row.stage||deliverableStage(row);
  if(!counts.has(stage))counts.set(stage,{stage,label:packageStage[stage]||STAGE_SHORT[stage]||stage,...empty()});
  const group=counts.get(stage),evidence=stageEvidence(row,sources);
  for(const field of STAGE_MEASURES)for(const cell of [group[scope],group.total,total[scope],total.total]){
   if(evidence[field]===null)cell[field]=null;
   else cell[field]+=evidence[field];
  }
 }
 return {stages:deliveryStages([...counts.values()]).map(stage=>counts.get(stage)),total};
}
export function stageScope(scopeId,stage,populated=false){
 if(contractualStage(scopeId,stage)===true)return 'contractual';
 // Empty cells only show the established route. A blank is not a deliverable.
 if(populated||(stage==='32'&&incomingStage(scopeId)==='RIBA 3')||(stage==='42'&&incomingStage(scopeId)==='RIBA 4'))return 'additional';
 return null;
}
export function stageGroupScope(rows,stage,scopeId){
 if(scopeId)return stageScope(scopeId,stage,rows.some(r=>r.stage===stage));
 const listed=rows.filter(r=>r.stage===stage);
 const scopes=[...new Set((listed.length?listed:rows).map(r=>stageScope(r.scopeId,stage,listed.length>0)))];
 return scopes.length===1?scopes[0]:null;
}
export function deliveryMatrixStages(rows){
 const required=new Set();
 for(const row of rows){const incoming=incomingStage(row.scopeId);if(incoming)for(const stage of incoming==='RIBA 3'?['32','42','05']:['42','05'])required.add(stage);}
 return deliveryStages([...rows,...[...required].map(stage=>({stage}))]);
}
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dubai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const clean=v=>String(v??'').trim();
const validDay=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const returned=s=>/\brevise\s+(?:and|&)\s+resubmit\b|\brejected\b/i.test(s||'');
export const statusLabel=key=>DELIVERY_STATES.find(s=>s.key===key)?.label||key;
function latestSubmission(s,asOf){
 if(!s)return null;
 const history=(s.history||[]).filter(e=>validDay(e.date)&&e.date<=asOf),latest=history.map(e=>e.date).sort().at(-1);
 const date=[s.date,s.latest].find(d=>validDay(d)&&d<=asOf);
 const day=[date,latest].filter(Boolean).sort().at(-1);if(!day)return null;
 const events=history.filter(e=>e.date===day),statuses=events.flatMap(e=>e.statuses||[]);
 // The aggregate outcome belongs to the latest submission only, never an earlier round.
 if(date===day&&s.status)statuses.push(s.status);
 return {date:day,status:[...new Set(statuses)].join(' / '),references:events.map(e=>e.reference).filter(Boolean).join(', ')||s.references||''};
}
function trackerEvidence(r,columns){
 const explicit=clean(r.fields?.deliveryStatus||r.deliveryStatus);
 const states=columns.filter(c=>!c.hidden&&/^status$/i.test(c.label)).map(c=>clean(r.fields?.[c.key]));
 const values=[r.log,r.loi,r.fields?.overallCompletion];
 if(values.some(v=>typeof v==='number'&&v>0&&v<=100)||[explicit,...states].some(s=>/^(?:active|in\s*progress|submitted|complete|completed)$/i.test(s)))return 'progress';
 if([explicit,...states].some(s=>/^not\s*(?:yet\s*)?started(?:\s*yet)?$/i.test(s)))return 'outstanding';
 return null;
}
export const deliveryStatusLabel=row=>statusLabel(row.state)+(row.maceOnly?' · MACE record only':'');
export function deliveryState(row,trackerRows=[],columns=[],asOf=today()){
 const sapac=latestSubmission(row.submissions?.arxSapac,asOf),mace=latestSubmission(row.submissions?.sapacMace,asOf),internal=latestSubmission(row.internalSubmission,asOf);
 // ARX reports two positions for a MIDP deliverable: submitted by ARX to SAPAC, and submitted by SAPAC to MACE.
 // SAPAC's own scope beyond the MIDP is not reported: log entries that match no MIDP deliverable never reach here.
 if(sapac||mace){
  // The latest round decides. A later SAPAC submission supersedes an earlier MACE round, including its return.
  const current=mace&&(!sapac||mace.date>=sapac.date)?mace:sapac,isReturn=returned(current.status),maceOnly=!!mace&&!sapac&&!isReturn;
  // With MACE: approved once MACE's latest code is Approved or Approved w/ comments; otherwise still under review.
  return {...(internal?{internalDate:internal.date}:{}),maceOnly,state:isReturn?'returned':current===mace?(/^approved\b/i.test(current.status||'')?'approved':'mace'):'submitted',evidence:(current===mace?'SAPAC–MACE':'ARX–SAPAC')+' log · '+(current.status||'Outcome not supplied')+(maceOnly?' · MACE record only; no ARX–SAPAC record':''),sapacDate:sapac?.date||null,maceDate:mace?.date||null,outcome:current.status,reference:current.references};
 }
 if(internal)return {state:'progress',evidence:'Internal review started '+internal.date,internalDate:internal.date,maceDate:mace?.date||null,internalOnly:!mace};
 const states=trackerRows.map(r=>trackerEvidence(r,columns));
 if(states.includes('progress'))return {state:'progress',evidence:'Matched model tracker · work started'};
 // Outstanding: no activity or submission recorded yet. It does not claim that work has not started.
 return {state:'outstanding',evidence:states.includes('outstanding')?'Matched model tracker · Not started':'No activity or submission recorded'};
}
// The TIDP tab is the reference discipline of everything listed on it (owner rule, 1 Dec 2026). This check only asks whether
// the discipline code inside the document number belongs to that tab. The map is read from how the TIDPs use each code;
// codes every discipline uses (models, general, cover sheets) are not checked.
// FF, PL, CW and WS are sub-disciplines of mechanical (owner), so all four are correct on a MECH tab.
export const DISCIPLINE_CODES={AR:['ARCH'],ST:['STR'],HV:['MECH'],ME:['MECH'],CW:['MECH'],EL:['ELE'],LV:['ELE'],MV:['ELE'],PL:['PLU','MECH'],FF:['FFI','MECH'],FL:['FLS'],FP:['FLS'],LC:['ELV'],BS:['BMS'],IN:['BMS'],RD:['CVL'],CV:['CVL','EWK'],GR:['CVL'],DU:['DUT','DRT'],WU:['WUT'],WS:['WUT','MECH'],GS:['GEO'],LS:['LAND','LAN'],MR:['MAR'],SW:['SIGN','ARCH']};
export const SHARED_CODES=['BM','GEXXX','GE','GB','CS','SOWXX'];
// Chilled water is mechanical only when it serves a building asset (owner). For External Works and Subsea, which are not
// buildings, it is a utility and belongs on the WUT tab.
const NOT_A_BUILDING=/^(?:Island|Mainland)-EW-|^Subsea-/;
// Signage is also correct on the ARCH tab, and the earthworks codes CV605 and CV606 on the STR tab, where they serve a
// building asset (owner).
export function disciplineCodeCheck(r){
 const fullCode=String(r.name||'').split('-')[5]||'',code=fullCode.replace(/\d.*$/,''),tab=r.discipline||'';
 // The combined General TIDP separates companies, not engineering disciplines.
 // This is missing discipline metadata, not evidence that its document code is wrong.
 if(/^Project-(?:ATM-)?GEN$/.test(r.scopeId||'')&&['ARX','ATM','GEN'].includes(tab))return {code,result:'not-applicable',belongs:DISCIPLINE_CODES[code]||[],note:'Company/general tab '+tab+' does not identify a discipline; document code '+fullCode+'.'};
 // Reference: CW = chilled water; SW721 = Signages & Wayfinding Design;
 // EL424 = Master Fire Alarm Plan. Preserve the source tab and document number.
 const belongs=code==='CW'?(NOT_A_BUILDING.test(r.scopeId||'')?['WUT','CHW']:['MECH','CHW']):code==='SW'?['SIGN','SWD','ARCH']:fullCode==='EL424'?['ELE','ELV']:tab==='STR'&&/^CV60[56]$/.test(fullCode)&&!NOT_A_BUILDING.test(r.scopeId||'')?['CVL','EWK','STR']:DISCIPLINE_CODES[code];
 const result=!code?'none':SHARED_CODES.includes(code)?'shared':!belongs?'unknown':belongs.includes(tab)?'ok':'wrong';
 return {code,result,belongs:belongs||[],note:result==='wrong'?'Number carries '+code+' ('+belongs.join(' / ')+') but sits on the '+tab+' tab':''};
}
// One owner exception to the tab: chilled water of a building asset counts as mechanical wherever it is listed. The TIDP
// is not changed; the row keeps the tab it is listed on so it can be highlighted.
export function chilledWaterElsewhere(r){return /^CW\d/.test(String(r.name||'').split('-')[5]||'')&&r.discipline!=='MECH'&&!NOT_A_BUILDING.test(r.scopeId||'');}
// Direct file evidence from the project's APS review snapshot. The two
// external submission logs cannot include or exclude a document here.
function arxReviewIndex(snapshot,resolve){
 const index=new Map();
 if(snapshot?.source!=='forma')return index;
 for(const r of snapshot.reviews||[]){
  if(/^void/i.test(r.status)||[r.name,r.workflow,r.workflowName].some(isExcludedWorkflow))continue;
  for(const f of r.files||[]){
   if(!f.name||isBoundPackage(f.name)||isSupportingAttachment(f.name))continue;
   const found=resolveReviewFile(resolve,f.name);
   if(found.length!==1)continue;
   const id=found[0].id;
   if(!index.has(id))index.set(id,new Map());
   const linked=index.get(id);
   if(!linked.has(r.id))linked.set(r.id,{id:r.id,autodeskId:r.autodeskId,name:r.name,status:r.status,created:r.created,files:[]});
   linked.get(r.id).files.push(f.name);
  }
 }
 return index;
}
export function buildDeliveryMonitor({midp,tracker,scope,arxSnapshot}={},asOf=today()){
 const assets=scope?.rows||[],assetMap=new Map(assets.map(a=>[a.id,a]));
 const entries=(midp?.entries||[]).filter(e=>e.scopeId!=='Island-A51'&&e.scopeAsset!=='A51');
 const resolve=submissionResolver(entries,assets),byId=new Map(),arxIndex=arxReviewIndex(arxSnapshot,resolve);let ambiguousTracker=0;
 for(const t of tracker?.rows||[]){if(t.missingFromTracker)continue;
  const candidates=[...new Map([t.midpName,t.name].filter(Boolean).flatMap(resolve).filter(e=>!t.scopeId||e.scopeId===t.scopeId).map(e=>[e.id,e])).values()];
  if(candidates.length!==1){if(candidates.length>1)ambiguousTracker++;continue;}
  const id=candidates[0].id;if(!byId.has(id))byId.set(id,[]);byId.get(id).push(t);
 }
 const rows=withDisciplineRules({entries}).entries.map(e=>{const asset=assetMap.get(e.scopeId),region=asset?.zone||(/^(Island|Mainland)-/.exec(e.scopeId||'')?.[1])||({'102':'Island','121':'Mainland',General:'General'}[e.actualParcel])||(['Project-GEN','Project-ATM-GEN'].includes(e.scopeId)?'General':'Region not confirmed');
  const check=disciplineCodeCheck(e),chilled=chilledWaterElsewhere(e);
  const discipline=chilled?'MECH':swroDiscipline(e),moved=discipline!==e.discipline;
  const codeNote=moved?(chilled?'Chilled water':e.name.split('-')[5])+' counted as '+discipline+'; listed on the '+e.discipline+' tab of the TIDP':check.note;
  const row={...e,arxReviews:arxIndex.has(e.id)?[...arxIndex.get(e.id).values()]:[],...(moved?{discipline,listedTab:e.discipline}:{}),codeCheck:check.result,codeNote,actualOriginator:e.actualOriginator||'Not assigned',category:deliverableCategory(e),stage:deliverableStage(e),contractual:contractualStage(e.scopeId,deliverableStage(e)),region,assetLabel:deliveryAssetCodes(e.scopeId,asset)+' · '+(e.scopeName||asset?.name||''),...deliveryState(e,byId.get(e.id)||[],tracker?.columns||[],asOf)};
  row.packageCode=deliveryPackageCode(row);
  return row;
 });
 return {rows,asOf,loaded:!!midp?.source,trackerLoaded:!!tracker?.source,ambiguousTracker,sources:{arxReviews:arxSnapshot?.source==='forma'&&Array.isArray(arxSnapshot.reviews),midp:midp?.source?.checkedAt||null,tracker:tracker?.source?.checkedAt||null,logs:midp?.submissionLogs||[],sync:midp?.submissionSync||null}};
}
// One place for the value a deliverable is grouped and filtered by, including the fallbacks shown to users.
export const deliveryValue=(r,k)=>k==='deliveryScope'?deliveryScope(r):k==='packageParcel'?packageParcel(r):k==='asset'?r.scopeId||'Asset not assigned':k==='discipline'?r.discipline||'Unclassified':k==='responsibility'?r.scopeResponsibility||'ARX':k==='actualOriginator'?r.actualOriginator||'Not assigned':r[k];
// The hierarchy position is the run of single selections from the top: region, then asset, discipline, stage.
export function deliverySplit(filters={},stageColumns=true,split=null){return split||(stageColumns?['asset','discipline']:HIERARCHY.slice(1)).find(k=>filters[k]?.length!==1)||(stageColumns?'discipline':'stage');}
export function deliveryPath(filters={}){const path=[];for(const k of HIERARCHY){if(filters[k]?.length!==1)break;path.push(k);}return path;}
export function filterDeliveryMonitor(rows,filters={}){
 const matches=(key,value)=>!filters[key]?.length||filters[key].includes(value),{asset,...rest}=filters;
 return filterDeliverables(rows,rest).filter(r=>matches('asset',deliveryValue(r,'asset'))&&matches('region',r.region)&&(!filters.deliveryScope?.length||matches('deliveryScope',deliveryScope(r)))&&matches('packageParcel',packageParcel(r))&&(!filters.packageGeneral?.length||r.generalTidp||generalTidp(r))&&matches('state',r.state)&&(!filters.inArxReviews?.length||!!r.arxReviews?.length)&&(!filters.internalOnly?.length||r.internalOnly===true)&&(!filters.codeWrong?.length||r.codeCheck==='wrong'));
}
export function deliveryCounts(rows){const out=Object.fromEntries(DELIVERY_STATES.map(s=>[s.key,0]));for(const r of rows)out[r.state]++;return {...out,total:rows.length,models:rows.filter(r=>r.category==='Models').length,drawings:rows.filter(r=>r.category==='Drawings').length,categories:rows.reduce((counts,r)=>{const category=r.category||'Unclassified';counts[category]=(counts[category]||0)+1;return counts;},{})};}
// Completion = submitted by ARX to SAPAC or beyond (with SAPAC, with MACE, approved by MACE). A return is not complete:
// it awaits resubmission. Approval = approved by MACE. Both are shares of the deliverables counted, not engineering progress.
export function deliveryRates(counts){const completed=COMPLETED_STATES.reduce((sum,k)=>sum+(counts[k]||0),0),approved=counts.approved||0,total=counts.total||0;return {completed,approved,total,completion:total?completed/total:0,approval:total?approved/total:0};}
export function deliveryGroups(rows,level,withParents=false){
 const pos=HIERARCHY.indexOf(level),fields=withParents?HIERARCHY.slice(0,pos+1):[level],get=deliveryValue;
 const label=(r,k)=>k==='asset'?r.assetLabel:k==='stage'?stageLabel(r.stage):get(r,k);
 const groups=new Map();for(const r of rows){const values=fields.map(k=>get(r,k)),id=JSON.stringify(values);if(!groups.has(id))groups.set(id,{id,value:get(r,level),label:fields.map(k=>label(r,k)).join(' / '),rows:[],path:Object.fromEntries(fields.map(k=>[k,get(r,k)]))});groups.get(id).rows.push(r);}
 return [...groups.values()].map(g=>({...g,counts:deliveryCounts(g.rows)})).sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}));
}
// Vendor-dependent deliverables (owner rule, 1 Dec 2026). Two parts:
// 1. every RIBA 5 deliverable of architecture and the building services disciplines below;
// 2. every RIBA 3 and RIBA 4 deliverable, in any discipline, of the STP, DCP, SWRO plant and the two switchgear buildings.
// They are reported beside the ranking, never inside it, so a vendor wait does not read as poor performance.
export const VENDOR_DISCIPLINES=['ARCH','MECH','ELE','PLU','FFI','FLS','ELV','BMS','MEP'];
export const VENDOR_ASSETS={'Island-ST1':'STP','Island-DC1':'DCP','Island-SG1':'Switchgear','Mainland-SG2':'Switchgear','Mainland-SWR':'SWRO'};
const VENDOR_ASSET_STAGES=['32','42'];
// Discipline used for this rule and for the ranking: the TIDP tab, which is the reference.
// Infrastructure is reported as one group (owner rule, 1 Dec 2026): wet utilities, dry utilities, roads and civil, excavation.
export const INFRA_DISCIPLINES=['WUT','DUT','CVL','EWK'];
export function progressDiscipline(r){const d=deliveryValue(r,'discipline');return INFRA_DISCIPLINES.includes(d)?'Infra':d;}
// Everything the progress and vendor-dependent view shows, per parcel, so the dashboard panel and the Excel page agree.
// "Excluding vendor-dependent" removes those deliverables from the parcel and measures progress on what remains.
export function deliveryProgressPage(rows,regions=['Island','Mainland']){
 const share=(n,total)=>total?n/total:0,line=(label,counts,total)=>{const rate=deliveryRates(counts);return {label,counts,total:counts.total,submitted:rate.completed,left:counts.total-rate.completed,completion:rate.completion,share:share(counts.total,total)};};
 const parcels=regions.map(name=>({name,rows:rows.filter(r=>r.region===name)})).filter(p=>p.rows.length).map(p=>{const all=deliveryCounts(p.rows),top=deliveryHighlights(p.rows);
  return {name:p.name,all:line('All disciplines',all,all.total),remaining:top.vendorCounts.total&&top.openCounts.total?line('Excluding vendor-dependent',top.openCounts,all.total):null,leaders:top.ranked.slice(0,5).map((g,i)=>line((i+1)+'.  '+g.label,g.counts,all.total)),
   vendor:top.vendorCounts.total?{...line('Vendor-dependent deliverables',top.vendorCounts,all.total),rest:all.total-top.vendorCounts.total,parts:Object.entries(top.vendorParts).sort(([a],[b])=>(b==='discipline')-(a==='discipline')||a.localeCompare(b)).map(([k,n])=>({label:k==='discipline'?'RIBA 5 ARCH, MEP, FLS, BMS':'RIBA 3 and 4 '+k,total:n}))}:null};});
 return {parcels,other:rows.length-parcels.reduce((n,p)=>n+p.all.total,0)};
}
// Which part of the rule a deliverable falls under: 'discipline', the asset's short name, or null when it is not vendor-dependent.
export function vendorGroup(r){return r.stage==='05'&&VENDOR_DISCIPLINES.includes(progressDiscipline(r))?'discipline':VENDOR_ASSET_STAGES.includes(r.stage)&&VENDOR_ASSETS[r.scopeId]||null;}
export const vendorDependent=r=>!!vendorGroup(r);
// Highest progress: disciplines ranked by completion share (then by completed quantity) on the deliverables that are not
// vendor-dependent; the vendor-dependent deliverables are summarised apart, by discipline.
export function deliveryHighlights(rows){
 const order=(a,b)=>b.rate.completion-a.rate.completion||b.rate.completed-a.rate.completed||a.label.localeCompare(b.label,undefined,{numeric:true});
 const held=rows.filter(vendorDependent),open=rows.filter(r=>!vendorDependent(r)),groups=list=>deliveryGroups(list.map(r=>({...r,discipline:progressDiscipline(r)})),'discipline').map(g=>({value:g.value,label:g.label,counts:g.counts,rate:deliveryRates(g.counts)})).sort(order);
 return {ranked:groups(open),vendor:groups(held),openCounts:deliveryCounts(open),vendorCounts:deliveryCounts(held),vendorParts:held.reduce((parts,r)=>{const k=vendorGroup(r);parts[k]=(parts[k]||0)+1;return parts;},{})};
}
// start = levels already fixed by the selection. depth 'view' charts only the next level below the selection.
// stageColumns puts RIBA stages side by side on each page instead of charting the stage level on its own pages.
export function progressExportPlan(rows,depth='stage',start=0,stageColumns=false,stageList=null){
 const all=stageColumns?(stageList||deliveryStages(rows)):[],stages=all.length>=(stageList?1:2)&&all.length<=MAX_STAGE_COLUMNS?all:null;
 let last=depth==='view'?Math.min(start,HIERARCHY.length-1):HIERARCHY.indexOf(depth);const first=Math.min(start,last);if(stages&&last===3&&first<3)last=2;
 return HIERARCHY.slice(first,last+1).flatMap(level=>{const groups=deliveryGroups(rows,level,true),perPage=level==='stage'?7:level==='discipline'?8:10,pages=[];for(let i=0;i<groups.length;i+=perPage)pages.push({level,groups:groups.slice(i,i+perPage),part:Math.floor(i/perPage)+1,parts:Math.ceil(groups.length/perPage),stages:level==='stage'?null:stages});return pages;});
}

export function deliveryCategoryText(counts){return Object.entries(counts.categories).sort(([a],[b])=>a.localeCompare(b)).map(([name,n])=>n.toLocaleString('en-GB')+' '+name.toLowerCase()).join(' · ');}
