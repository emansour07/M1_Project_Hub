import {assetCodes} from './asset-names.mjs';

const stage={'22':'RIBA2-22','32':'RIBA3-32','42':'RIBA4-42','05':'RIBA5-05','XX':'General-XX'};
const states={submitted:'Submitted-to-SAPAC',mace:'Submitted-to-MACE',approved:'Approved-by-MACE',progress:'In-Progress',outstanding:'Outstanding',returned:'Returned'};
const modes={mapped:'Mapped',unmapped:'Unmapped',notLogged:'No-ARX-SAPAC-Match'};
export function trackerPreviewFilename(draft){
 const model=String(draft.name||draft.scopeId||'Model').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,100);
 const date=new Date(draft.createdAt+4*3600000).toISOString().slice(0,10);
 return 'M1_Tracker_Proposed_'+model+'_'+date+'_'+String(draft.id).slice(0,8)+'.xlsx';
}
const value=v=>String(v??'').normalize('NFKC').trim().replace(/[^\p{L}\p{N}+-]+/gu,'-').replace(/-+/g,'-').replace(/^-|-$/g,'');
function shortId(s){
 let n=2166136261;
 for(const c of s)n=Math.imul(n^c.codePointAt(0),16777619);
 return (n>>>0).toString(36);
}
function clip(s,n){
 if(s.length<=n)return s;
 return s.slice(0,n-9).replace(/[-_+\uD800-\uDBFF]+$/,'')+'-'+shortId(s);
}
const list=v=>Array.isArray(v)?v:v?[v]:[];
const multi=(items,label,show=v=>v)=>{
 const names=[...new Set(list(items).map(v=>value(show(v))).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
 if(names.length>4)return names.length+'-'+label+'-'+shortId(names.join('+'));
 return names.join('+');
};
function period(label,start,end){
 if(!start&&!end)return '';
 return label+'-'+(start===end?start:start&&end?start+'-to-'+end:start?'from-'+start:'to-'+end);
}
function asset(id){
 const a=assetCodes(id);
 if(a.latest)return (/^(Island|Mainland)-EW-/.test(id)?id.split('-')[0]+'-':'')+a.latest;
 return id;
}
// Only pass filters that actually control this download. Capture them before asynchronous work.
export function excelFilename(kind,{date,filters:f={},mode='all',workflow='',combine=false,scope='combined',completed=false,sections=[],count}={}){
 const midp=kind==='MIDP';
 const base=midp?'M1-FXX-SAP-XXX-XX-GB001-MDP-XX-000001'+({original:'_Original_Scope',additional:'_Additional_Scope'}[scope]||''):'M1_'+kind;
 const tags=[
  combine?'Combined-Assets':'',
  !midp&&list(f.deliveryScope).length===1?(list(f.deliveryScope)[0]==='original'?'Original-Scope':'Additional-Scope'):'',
  completed?'Completed':multi(f.state,'Statuses',s=>states[s]||s),
  list(f.inArxReviews).length?'In-ARX-Reviews':'',
  list(f.internalOnly).length?'Internal-Only':'',
  list(f.codeWrong).length?'Wrong-Discipline-Code':'',
  list(f.packageGeneral).length?'General-TIDP':'',
  modes[mode],workflow?'Review-'+value(workflow):'',
  multi(f.region,'Areas'),multi(f.packageParcel||f.parcel,'Parcels'),
  multi(f.stage,'Stages',v=>stage[v]||'Stage-'+v),multi(f.asset,'Assets',asset),
  multi(f.discipline,'Disciplines'),multi(f.category,'Types'),
  multi(f.responsibility,'Scopes'),multi(f.actualOriginator,'Companies'),
  multi(f.originalDesigner,'Original-designers',v=>'Design-'+v),
  multi(f.originator,'Originators',s=>'Originator-'+s),
  multi(f.approval,'Approvals'),multi(f.format,'Formats'),
  multi(f.plannedStatus,'Date-options',s=>s==='with'?'With-Planned-Date':s==='without'?'No-Planned-Date':s),
  period('Planned',f.start,f.end),period('Submitted',f.from,f.to),
  f.status?value(f.status):'',value(f.q)?'Search-'+clip(value(f.q),34):'',
  ...sections.map(value)
 ].filter(Boolean);
 // Full MIDP issues use the controlled document number. A filtered extract is clearly separate.
 if(midp&&!tags.length)return base+'.xlsx';
 const content=[...new Set(tags)].join('_')||'All';
 const suffix=(count!=null?'_'+count+(count===1?'-package':'-packages'):'')+(date?'_'+value(date):'')+'.xlsx';
 return base+'_'+clip(content,175-base.length-suffix.length-1)+suffix;
}
