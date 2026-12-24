export function sectionCategory(value){const s=String(value||'').trim();for(const [re,category] of [[/^BIM Models?$/i,'Models'],[/^(?:SHOP )?DRAWINGS\b/i,'Drawings'],[/^REPORTS?$/i,'Reports'],[/^SPECIFICATIONS?$/i,'Specifications'],[/^CALCULATIONS?$/i,'Calculations'],[/^SCHEDULES?$/i,'Schedules'],[/^BEP Along/i,'Delivery plans'],[/^4D VISUALISATIONS?$/i,'Visualisations'],[/^QA\/?QC$/i,'Quality records'],[/^OTHER$/i,'Other']])if(re.test(s))return category;return null;}
export function deliverableCategory(row){const type=String(row.name||'').split('-')[6]?.toUpperCase();return ({BNM:'Models',BGM:'Models',BFM:'Models',MOD:'Models',C3D:'Models',DWG:'Drawings',SDW:'Drawings',RPT:'Reports',REP:'Reports',RPR:'Reports',CAL:'Calculations',SPE:'Specifications',SPC:'Specifications',SCH:'Schedules'})[type]||row.category||'Unclassified';}
export function deliverableParcel(row){return row.actualParcel||String(row.name||'').split('-')[1]?.trim().toUpperCase()||'Not provided';}
export const STAGE_LABELS={'XX':'General / Not Applicable','00':'Strategic Definition','01':'Preparation and Brief','21':'RIBA 2 · Concept Design 50%','22':'RIBA 2 · Concept Design 100%','31':'RIBA 3 · Spatial Coordination 50%','32':'RIBA 3 · Spatial Coordination 100%','41':'RIBA 4 · Technical Design 50%','42':'RIBA 4 · Technical Design 100%','05':'RIBA 5 · Manufacturing and Construction','06':'Redline / Mark-ups','07':'As-Built / Handover'};
export function deliverableStage(row){const raw=String(row.projectStage||String(row.name||'').split('-')[4]||'').trim().toUpperCase();return /^\d{1,2}$/.test(raw)?raw.padStart(2,'0'):raw||'Not provided';}
export function stageLabel(code){return code+' — '+(STAGE_LABELS[code]||'Stage to confirm');}
// Asset-level design authorship, separate from the team preparing the TIDP.
// Fallback: MAC-YYY-SOW-DES-0007-R03 Table 5.2, pp.65–67. TQ 112/113
// confirms HESCO A39 (SL2). Unverified codes must not default to Parsons.
const hescoAssets=new Set(['Island-A33','Island-A36','Island-A37','Island-A48','Island-A52','Island-A55','Island-A57','Island-C48','Island-D48','Island-E48','Island-EW-GRD','Island-EW-LAN','Island-EW-ROD','Island-EW-UTL','Mainland-SL2']);
const parsonsAssets=new Set(['Island-DC1','Island-DT1','Island-G01','Island-G02','Island-SG1','Island-ST1','Mainland-DI1','Mainland-EW-GRD','Mainland-EW-ROD','Mainland-EW-UTL','Mainland-FP1','Mainland-G03','Mainland-SG2','Mainland-SIO','Mainland-SL1','Mainland-SP','Mainland-SWR','Mainland-VS1','Mainland-WP1','Mainland-WT1','Mainland-WT2','Subsea-SS1','Subsea-SS2']);
export function designSources(received,originals){
 const sources=new Map();
 function add(row,name){
  if(!row.scopeId||row.assetAssignmentPending)return;
  const code=String(name||'').toUpperCase().split('-')[2];
  const designer=({HES:'HESCO',PAR:'Parsons',LKL:'LKL'})[code];
  if(!designer)return;
  if(!sources.has(row.scopeId))sources.set(row.scopeId,new Set());
  sources.get(row.scopeId).add(designer);
 }
 for(const row of received?.rows||[]){
  for(const format of Object.values(row.formats||{})){
   if(format?.workbookReceived)add(row,row.name);
   for(const file of format?.matches||[])add(row,file.name);
  }
 }
 for(const row of originals?.rows||[])for(const file of row.matches||[])add(row,file.name);
 return sources;
}
export function designAssignment(id,sources){
 if(['Project-GEN','Project-ATM-GEN','General'].includes(id))return {originalDesigner:'General',designBasis:'Project general'};
 if(id==='Mainland-SL2')return {originalDesigner:'HESCO',designBasis:'TQ 112–113 · A39'};
 const names=[...sources?.get(id)||[]].sort();
 if(names.length)return {originalDesigner:names.length===1?names[0]:'Mixed',designBasis:'Received design · '+names.join(' / ')};
 const originalDesigner=hescoAssets.has(id)?'HESCO':parsonsAssets.has(id)?'Parsons':'Unconfirmed';
 return {originalDesigner,designBasis:originalDesigner==='Unconfirmed'?'Design source unconfirmed':'Scope of Works · Table 5.2'};
}
export function withOriginalDesign(midp,sources){
 const byAsset=new Map();
 return {...midp,entries:(midp.entries||[]).map(r=>{
  if(!byAsset.has(r.scopeId))byAsset.set(r.scopeId,designAssignment(r.scopeId,sources));
  return {...r,...byAsset.get(r.scopeId)};
 })};
}
export const MIDP_FILTER_KEYS=['category','parcel','asset','discipline','originator','actualOriginator','originalDesigner','responsibility','stage','plannedStatus','format','approval'];
export function selectedValues(value){if(Array.isArray(value))return value.filter(v=>typeof v==='string'&&v);if(!value)return [];if(typeof value==='string'&&value.startsWith('[')){try{const a=JSON.parse(value);if(Array.isArray(a))return a.filter(v=>typeof v==='string'&&v);}catch{}}return [String(value)];}
const matches=(selected,values)=>!selectedValues(selected).length||values.some(v=>selectedValues(selected).includes(v));
export function filterDeliverables(rows,filters={}){return rows.filter(r=>{
 const d=r.plannedDate;
 return matches(filters.originalDesigner,[r.originalDesigner||'Unconfirmed'])&&matches(filters.plannedStatus,[d?'with':'without'])&&(!filters.start&&!filters.end||d&&(!filters.start||d>=filters.start)&&(!filters.end||d<=filters.end))&&matches(filters.category,[deliverableCategory(r)])&&matches(filters.parcel,[deliverableParcel(r)])&&matches(filters.asset,[r.scopeId])&&matches(filters.discipline,[r.discipline||'Unclassified'])&&matches(filters.originator,[r.originator])&&matches(filters.actualOriginator,[r.actualOriginator])&&matches(filters.responsibility,[r.scopeResponsibility||'ARX'])&&matches(filters.stage,[deliverableStage(r)])&&matches(filters.format,r.formats||[])&&matches(filters.approval,[r.approvalStatus||'<blank>'])&&(!filters.q||[r.name,r.description,r.scopeName,r.scopeAsset,r.discipline,r.packageCode].join(' ').toLowerCase().includes(filters.q.toLowerCase()));
 });}
// OR within each dropdown; AND between dropdowns. Each facet respects other filters.
const FACET_FIELDS={category:r=>[deliverableCategory(r)],parcel:r=>[deliverableParcel(r)],asset:r=>[r.scopeId],discipline:r=>[r.discipline||'Unclassified'],originator:r=>[r.originator],originalDesigner:r=>[r.originalDesigner||'Unconfirmed'],actualOriginator:r=>[r.actualOriginator],responsibility:r=>[r.scopeResponsibility||'ARX'],stage:r=>[deliverableStage(r)],format:r=>r.formats||[],approval:r=>[r.approvalStatus||'<blank>'],plannedStatus:r=>[r.plannedDate?'with':'without']};
export function deliverableFacets(rows,filters={}){
 return Object.fromEntries(Object.entries(FACET_FIELDS).map(([key,values])=>[key,[...new Set(filterDeliverables(rows,{...filters,[key]:[]}).flatMap(values).filter(Boolean))].sort()]));
}
// Quantity behind each choice of a filter, counted with every other filter applied (one deliverable counts once per value).
export function deliverableFacetCounts(rows,filters={}){
 return Object.fromEntries(Object.entries(FACET_FIELDS).map(([key,values])=>{const counts=new Map();for(const r of filterDeliverables(rows,{...filters,[key]:[]}))for(const v of new Set(values(r).filter(Boolean)))counts.set(v,(counts.get(v)||0)+1);return [key,counts];}));
}
// Utilities rule (owner, 1 Dec 2026): wet utilities are WUT and dry utilities are DUT. TIDPs list dry utilities on a tab
// named DRT; the dashboard shows it as DUT and leaves the TIDPs as they are.
export const DISCIPLINE_NAMES={DRT:'DUT'};
export const disciplineName=value=>DISCIPLINE_NAMES[value]||value;
export const tidpDisciplineName=value=>Object.keys(DISCIPLINE_NAMES).find(k=>DISCIPLINE_NAMES[k]===value)||value;
export function withDisciplineRules(midp){return midp?.entries?{...midp,entries:midp.entries.map(e=>DISCIPLINE_NAMES[e.discipline]?{...e,discipline:DISCIPLINE_NAMES[e.discipline]}:e)}:midp;}
