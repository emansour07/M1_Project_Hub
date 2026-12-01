import {filterDeliveryMonitor,DISCIPLINE_CODES,statusLabel,deliveryStatusLabel} from './delivery-monitor-core.mjs';
import {deliverableCategory,deliverableStage,stageLabel} from './delivery-core.mjs';
import {confirmedCodeScope} from './asset-code-policy.mjs';
import {assetCodes} from './asset-names.mjs';
import {documentKey} from './submissions-core.mjs';
export function exportTable(rows,source){return [
 ['Submitted document','Description','Review workflow','Review ID','Workflow deliverables','Workflow mapped','Workflow unmapped','MIDP document','Match status','Submission date','Revision','Outcome','Match / reason','Log row','Log file','Log date'],
 ...rows.map(r=>[r.name,r.title,r.workflowName,r.reference,r.workflowCounts?.total,r.workflowCounts?.mapped,r.workflowCounts?.unmapped,r.midpName,r.kind,r.date,r.revision,r.status,r.reason,r.sourceRow,source.source,source.asOf])];}
export function createSubmissionWorkbook(XLSX,table){const sheet=XLSX.utils.aoa_to_sheet(table.map((r,i)=>i?r.map((v,j)=>[9,15].includes(j)&&/^\d{4}-\d{2}-\d{2}$/.test(v||'')?{t:'n',v:Math.round((Date.parse(v+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000),z:'dd mmm yyyy'}:v):r));sheet['!autofilter']={ref:sheet['!ref']};sheet['!cols']=[65,50,65,12,18,18,18,65,23,18,12,25,55,10,45,18].map(wch=>({wch}));const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Submission register');return book;}
export function filterSubmissionRegister(rows,{view='all',workflow='',query=''}={}){query=query.trim().toLowerCase();return rows.filter(r=>(view==='all'||(view==='mapped')===(r.kind==='Mapped'))&&(!workflow||r.workflowKey===workflow)&&(!query||[r.name,r.title,r.reference,r.workflowName,r.midpName,r.reason,r.kind,r.status].join(' ').toLowerCase().includes(query)));}

// Enrich MIDP rows in place in the view. Unresolved submitted numbers are separate
// register entries only; they must never enter progress denominators or gain MIDP credit.
export function buildMainRegister(midpRows,gaps,scope=[]){
 const mapped=new Map(),pending=new Map();for(const r of gaps?.mappedRows||[]){const id=r.deliverableKey?.replace(/^midp:/,'');if(!mapped.has(id))mapped.set(id,[]);mapped.get(id).push(r);}
 for(const r of gaps?.rows||[]){const key=r.deliverableKey||documentKey(r.name);if(!pending.has(key))pending.set(key,[]);pending.get(key).push(r);}
 const decorate=(r,files,matchStatus)=>({...r,submissionFiles:files,matchStatus,workflows:[...new Map(files.map(f=>[f.workflowKey,{key:f.workflowKey,name:f.workflowName,reference:f.reference,counts:f.workflowCounts}])).values()]});
 const out=midpRows.map(r=>decorate(r,mapped.get(r.id)||[],mapped.has(r.id)?'mapped':'notLogged'));
 const assets=confirmedCodeScope(scope);
 for(const [key,files] of pending){const first=files[0],name=documentKey(first.name),p=name.split('-'),candidates=assets.filter(a=>a.aliases.includes(p[3])&&(['FXX','XXX','YYY'].includes(p[1])||a.parcel===p[1])),asset=candidates.length===1?candidates[0]:null;
  const prefix=(p[5]||'').replace(/\d.*$/,''),disciplines=DISCIPLINE_CODES[prefix]||[],discipline=disciplines.length===1?disciplines[0]:'Unclassified',dates=files.map(f=>f.date).filter(Boolean).sort();
  out.push(decorate({id:'unmapped:'+key,name,description:[...new Set(files.map(f=>f.title).filter(Boolean))].join(' / '),category:deliverableCategory({name}),stage:deliverableStage({name}),scopeId:asset?.id||'Asset not assigned',scopeName:asset?.name||'',assetLabel:asset?assetCodes(asset.id).label+' · '+asset.name:'Asset not assigned',region:asset?.zone||({'102':'Island','121':'Mainland'}[p[1]])||'Region not confirmed',discipline,scopeResponsibility:asset?.responsibility||'Not assigned',actualOriginator:'Not assigned',state:'unmapped',sapacDate:dates.at(-1)||null,plannedDate:null,internalDate:null,maceDate:null,evidence:[...new Set(files.map(f=>f.reason||f.kind))].join(' / '),outcome:[...new Set(files.map(f=>f.status).filter(Boolean))].join(' / '),sourceName:gaps?.source||'',isUnmapped:true},files,'unmapped'));
 }
 return out;
}
export function filterMainRegister(rows,filters={},mode='all',workflow=''){
 const q=(filters.q||'').toLowerCase();return filterDeliveryMonitor(rows,{...filters,q:''}).filter(r=>(mode==='all'||r.matchStatus===mode)&&(!workflow||r.workflows.some(w=>w.key===workflow))&&(!q||[r.name,r.description,r.scopeName,r.scopeAsset,r.discipline,...r.submissionFiles.flatMap(f=>[f.name,f.title,f.workflowName,f.reference,f.reason])].join(' ').toLowerCase().includes(q)));
}
export function mainRegisterTable(rows){return [
 ['Deliverable','Description','Type','Region','Asset','Discipline','RIBA stage','Delivery status','MIDP match','Planned date','Internal submission date','SAPAC submission date','MACE submission date','Review workflows','Workflow quantities (total / mapped / unmapped)','Submitted files','Log submission dates','Match / reason','TIDP or log','Sheet','Row'],
 ...rows.map(r=>[r.name,r.description,r.category,r.region,r.assetLabel,r.discipline,stageLabel(r.stage),r.isUnmapped?'Submitted — MIDP match pending':deliveryStatusLabel(r),r.matchStatus==='mapped'?'Mapped':r.matchStatus==='unmapped'?'Unmapped':'Not in ARX–SAPAC log',r.plannedDate,r.internalDate,r.sapacDate,r.maceDate,r.workflows.map(w=>[w.reference?'#'+w.reference:'',w.name].filter(Boolean).join(' · ')).join('\n'),r.workflows.map(w=>(w.reference?'#'+w.reference+': ':'')+(w.counts?[w.counts.total,w.counts.mapped,w.counts.unmapped].join(' / '):'Not provided')).join('\n'),[...new Set(r.submissionFiles.map(f=>f.name))].join('\n'),[...new Set(r.submissionFiles.map(f=>f.date).filter(Boolean))].sort().join(', '),r.evidence,r.sourceName,r.sheet,r.row])];}
export function createMainRegisterWorkbook(XLSX,rows){const table=mainRegisterTable(rows),sheet=XLSX.utils.aoa_to_sheet(table.map((r,i)=>i?r.map((v,j)=>j>=9&&j<=12&&/^\d{4}-\d{2}-\d{2}$/.test(v||'')?{t:'n',v:Math.round((Date.parse(v+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000),z:'dd mmm yyyy'}:v):r));sheet['!autofilter']={ref:sheet['!ref']};sheet['!cols']=table[0].map((h,i)=>({wch:[0,1,13,14,15,17,18].includes(i)?55:20}));const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Delivery register');return book;}
