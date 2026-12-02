import {codeImpact} from './code-impact.mjs';
import {assetCodes} from './asset-names.mjs';
const DISC={Architecture:'ARCH',Architectural:'ARCH',Structure:'STR',Structural:'STR',Electrical:'ELE',Mechanical:'MECH','Fire fighting':'FFI',Plumbing:'PLU','Wet utilities':'WUT','Dry utilities':'DUT',DRT:'DUT',Civil:'CVL',Landscape:'LAND',Marine:'MAR',Roads:'EWK',Earthworks:'EWK',Drainage:'WUT','Utilities / marine':'WUT'};
export const FEDERATION_STATES={ready:'Native + NWC available',partial:'Some model formats available',missing:'Not found in Shared',unknown:'Scan not complete'};
export const FEDERATION_DISCIPLINES={ARCH:'Architecture',STR:'Structure',ELE:'Electrical',MECH:'Mechanical',FFI:'Fire fighting',PLU:'Plumbing',ELV:'ELV',BMS:'BMS',WUT:'Wet utilities',DUT:'Dry utilities',CVL:'Civil',LAND:'Landscape',MAR:'Marine',EWK:'External works',MEP:'MEP',Unclassified:'Discipline to confirm'};
const normal=d=>DISC[d]||d||'Unclassified';
export function buildFederationMap(data={}){
 const scope=(data.scope?.rows||[]).filter(a=>a.id!=='Island-A51'),midp=data.midp||{},scan=data.models?.scan;
 const impacted=codeImpact(data),models=impacted.rows.flatMap(g=>g.models).filter(m=>!m.files.some(f=>/-BFM-/i.test(f.name))).map(m=>({...m,discipline:normal(m.discipline),files:m.files.filter(f=>['progress1','progress2'].includes(f.source))})).filter(m=>m.files.length);
 const assets=scope.map(a=>{
  const expected=[...new Set((midp.entries||[]).filter(e=>e.scopeId===a.id&&e.category==='Models').map(e=>normal(e.discipline)))];
  const actual=models.filter(m=>m.scopeId===a.id);const discs=[...new Set([...expected,...actual.map(m=>m.discipline)])].sort();
  return {...a,label:assetCodes(a.id).label,kind:/-EW-/.test(a.id)?'infrastructure':a.zone==='Subsea'?'interface':'asset',disciplines:discs.map(d=>{
   const mm=actual.filter(m=>m.discipline===d),native=f=>/\.(rvt|dwg)$/i.test(f.name),nwc=f=>/\.nwc$/i.test(f.name);
   const ready=mm.filter(m=>m.files.some(native)&&m.files.some(nwc)).length;
   return {key:a.id+'|'+d,discipline:d,label:FEDERATION_DISCIPLINES[d]||d,expected:expected.includes(d),models:mm,files:mm.flatMap(m=>m.files),state:!scan?.complete?'unknown':!mm.length?'missing':ready===mm.length?'ready':'partial',ready};
  })};
 });
 const regions=['Island','Mainland'].map(zone=>({zone,assets:assets.filter(a=>a.zone===zone&&a.kind==='asset'),infrastructure:assets.filter(a=>a.zone===zone&&a.kind==='infrastructure')}));
 return {regions,interfaces:assets.filter(a=>a.kind==='interface'),assets,target:regions.reduce((n,r)=>n+r.assets.length,0),overallTarget:2,checkedAt:scan?.checkedAt||null,complete:!!scan?.complete};
}
