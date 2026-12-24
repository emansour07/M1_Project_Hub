import {submissionDay,today,isExcludedWorkflow} from './submissions-core.mjs';

const text=v=>String(v??'').trim().replace(/\s+/g,' ');
const value=v=>/^(?:n\/?a|tbc|tbd|pending|[-–—]+)$/i.test(text(v))?'':text(v);
export const reviewRef=v=>value(v).replace(/^(?:acc\s*)?(?:review\s*)?#?\s*0*(?=\d+$)/i,'');
const headers=['area','stage','asset','discipline','no of dwgs','no of models','no of report','acc ref','status','sub date','receiving date'];
const norm=s=>text(s).toLowerCase().replace(/[.#]/g,'').trim();
const TRACKER_KEY='m1/submission-logs/package-tracker';
export function readPackageTracker(sheets,asOf=today()){
 const rows=[],seen=new Set(),tabs=[];
 let duplicate=0;
 for(const sheet of sheets){
  const h=sheet.rows.slice(0,25).findIndex(row=>row.map(norm).includes('discipline')&&row.map(norm).includes('area'));
  if(h<0){
   if(/^(?:atm|m1-acc \(reviews\))$/i.test(sheet.name.trim()))throw Error('Check headings on '+sheet.name);
   continue;
  }
  const names=sheet.rows[h].map(norm),cols=headers.map(k=>names.indexOf(k));
  if([0,1,2,3,9].some(i=>cols[i]<0))throw Error('Missing package columns on '+sheet.name);
  tabs.push(sheet.name);
  for(let i=h+1;i<sheet.rows.length;i++){
   const fields=cols.map(j=>value(sheet.rows[i][j]));
   if(!fields.some(Boolean))continue;
   const [area,stage,asset,discipline,drawings,models,reports,raw,status,submitted,received]=fields;
   const where=sheet.name+' row '+(i+1);
   if(fields.some(s=>s.length>250)||(!discipline&&!asset))throw Error('Check package description on '+where);
   let date;
   try{date=submissionDay(submitted,'DMY');}catch{throw Error('Check submission date on '+where);}
   const reference=reviewRef(raw),key=JSON.stringify([area,stage,asset,discipline,drawings,models,reports,reference,status,date,received]);
   if(seen.has(key)){duplicate++;continue;}seen.add(key);
   const reason=/\bvoid(?:ed)?\b/i.test(status)?'Voided':!date?'No submission date':date>asOf?'Future date':/^(?:draft|planned|not submitted|pending submission|cancelled|canceled)$/i.test(status)?'Not submitted':'';
   rows.push({sheet:sheet.name,row:i+1,area,stage,asset,discipline,drawings,models,reports,reference,status,date,received,reason});
  }
 }
 if(!rows.some(r=>!r.reason)||rows.length>5000)throw Error('Choose the M1 reviews tracker with dated submissions.');
 return {rows,tabs,duplicate,asOf};
}

// Preserve each review. A tracker line is package evidence, never a list of document numbers.
export function reconcileReviews(tracker,log){
 const groups=new Map(),excluded=new Set();
 for(const r of log?.rows||[]){
  const ref=reviewRef(r.reference);
  if(isExcludedWorkflow(r.workflowName)){if(ref)excluded.add(ref);continue;}
  const id=ref?'id:'+ref:JSON.stringify([r.workflowName||r.name,r.date]);
  if(!groups.has(id))groups.set(id,{reference:ref,workflow:r.workflowName,dates:new Set()});
  if(r.date)groups.get(id).dates.add(r.date);
 }
 const rows=[],linked=new Set(),voided=new Set(tracker.rows.filter(r=>r.reference&&r.reason==='Voided').map(r=>r.reference));
 for(const r of tracker.rows){
  const acc=groups.get('id:'+r.reference);
  const reason=r.reason||(excluded.has(r.reference)?'Excluded workflow':voided.has(r.reference)?'Voided':'');
  if(acc&&(!reason||reason==='Voided'))linked.add(acc);
  const accDates=[...acc?.dates||[]].sort();
  rows.push({...r,trackerDate:r.date,date:accDates.at(-1)||r.date,reason,source:acc?'Both':'Tracker',workflow:acc?.workflow||'',accDates});
 }
 for(const g of groups.values())if(!linked.has(g)){
  const accDates=[...g.dates].sort();
  rows.push({source:'ACC',reference:g.reference,workflow:g.workflow,discipline:g.workflow,date:accDates.at(-1),accDates,reason:accDates.length?'':'No submission date'});
 }
 return {rows,tabs:tracker.tabs,asOf:tracker.asOf,duplicate:tracker.duplicate,accAsOf:log?.asOf};

}

export async function getPackageTracker(env){
 const stored=await env.BUCKET?.get(TRACKER_KEY);
 if(stored)return stored.json();
 // The initial SharePoint snapshot is a private Worker binding, never a public repository asset.
 if(!env.M1_PACKAGE_TRACKER)return null;
 const bytes=Uint8Array.from(atob(env.M1_PACKAGE_TRACKER.trim()),c=>c.charCodeAt(0));
 const stream=new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
 const {sheets,asOf}=await new Response(stream).json();
 return readPackageTracker(sheets,asOf);
}
export async function savePackageTracker(env,tracker,revision){
 const current=await getPackageTracker(env);
 if((current?.revision||0)!==revision)throw Error('The tracker changed. Preview the file again.');
 const next={...tracker,revision:revision+1};
 await env.BUCKET.put(TRACKER_KEY,JSON.stringify(next));
 return next;
}
