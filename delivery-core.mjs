export function sectionCategory(value){const s=String(value||'').trim();for(const [re,category] of [[/^BIM Models?$/i,'Models'],[/^(?:SHOP )?DRAWINGS\b/i,'Drawings'],[/^REPORTS?$/i,'Reports'],[/^SPECIFICATIONS?$/i,'Specifications'],[/^CALCULATIONS?$/i,'Calculations'],[/^SCHEDULES?$/i,'Schedules'],[/^BEP Along/i,'Delivery plans'],[/^4D VISUALISATIONS?$/i,'Visualisations'],[/^QA\/?QC$/i,'Quality records'],[/^OTHER$/i,'Other']])if(re.test(s))return category;return null;}
export function deliverableCategory(row){const type=String(row.name||'').split('-')[6]?.toUpperCase();return ({BNM:'Models',BGM:'Models',BFM:'Models',MOD:'Models',C3D:'Models',DWG:'Drawings',SDW:'Drawings',RPT:'Reports',REP:'Reports',RPR:'Reports',CAL:'Calculations',SPE:'Specifications',SPC:'Specifications',SCH:'Schedules'})[type]||row.category||'Unclassified';}
export function deliverableParcel(row){return row.actualParcel||String(row.name||'').split('-')[1]?.trim().toUpperCase()||'Not provided';}
export const STAGE_LABELS={'XX':'General / Not Applicable','00':'Strategic Definition','01':'Preparation and Brief','21':'RIBA 2 · Concept Design 50%','22':'RIBA 2 · Concept Design 100%','31':'RIBA 3 · Spatial Coordination 50%','32':'RIBA 3 · Spatial Coordination 100%','41':'RIBA 4 · Technical Design 50%','42':'RIBA 4 · Technical Design 100% (Tender)','50':'RIBA 4 · Issued For Construction (IFC)','05':'RIBA 5 · Manufacturing and Construction','06':'Redline / Mark-ups','07':'As-Built / Handover'};
export function deliverableStage(row){const raw=String(row.projectStage||String(row.name||'').split('-')[4]||'').trim().toUpperCase();return /^\d{1,2}$/.test(raw)?raw.padStart(2,'0'):raw||'Not provided';}
export function stageLabel(code){return code+' — '+(STAGE_LABELS[code]||'Stage to confirm');}
export const MIDP_FILTER_KEYS=['category','parcel','asset','discipline','originator','actualOriginator','responsibility','stage','plannedStatus','format','approval'];
export function selectedValues(value){if(Array.isArray(value))return value.filter(v=>typeof v==='string'&&v);if(!value)return [];if(typeof value==='string'&&value.startsWith('[')){try{const a=JSON.parse(value);if(Array.isArray(a))return a.filter(v=>typeof v==='string'&&v);}catch{}}return [String(value)];}
const matches=(selected,values)=>!selectedValues(selected).length||values.some(v=>selectedValues(selected).includes(v));
export function filterDeliverables(rows,filters={}){return rows.filter(r=>{
 const d=r.plannedDate;
 return matches(filters.plannedStatus,[d?'with':'without'])&&(!filters.start&&!filters.end||d&&(!filters.start||d>=filters.start)&&(!filters.end||d<=filters.end))&&matches(filters.category,[deliverableCategory(r)])&&matches(filters.parcel,[deliverableParcel(r)])&&matches(filters.asset,[r.scopeId])&&matches(filters.discipline,[r.discipline||'Unclassified'])&&matches(filters.originator,[r.originator])&&matches(filters.actualOriginator,[r.actualOriginator])&&matches(filters.responsibility,[r.scopeResponsibility||'ARX'])&&matches(filters.stage,[deliverableStage(r)])&&matches(filters.format,r.formats||[])&&matches(filters.approval,[r.approvalStatus||'<blank>'])&&(!filters.q||[r.name,r.description,r.scopeName,r.scopeAsset,r.discipline].join(' ').toLowerCase().includes(filters.q.toLowerCase()));
 });}
// OR within each dropdown; AND between dropdowns. Each facet respects other filters.
const FACET_FIELDS={category:r=>[deliverableCategory(r)],parcel:r=>[deliverableParcel(r)],asset:r=>[r.scopeId],discipline:r=>[r.discipline||'Unclassified'],originator:r=>[r.originator],actualOriginator:r=>[r.actualOriginator],responsibility:r=>[r.scopeResponsibility||'ARX'],stage:r=>[deliverableStage(r)],format:r=>r.formats||[],approval:r=>[r.approvalStatus||'<blank>'],plannedStatus:r=>[r.plannedDate?'with':'without']};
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
