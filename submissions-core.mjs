// Shared matching policy: explicit document identities and confirmed aliases, never fuzzy credit.
import {confirmedCodeScope} from './asset-code-policy.mjs';
import {submissionRenumberings} from './submission-renumbering-data.mjs';
export const STAGES={arxSapac:'ARX → SAPAC',sapacMace:'SAPAC → MACE'};
export const FIELDS={name:'Document number / File name',title:'Title / Description (optional drawing number)',date:'Submission date / Created on',reference:'Review ID / Transmittal',status:'Document review outcome',workflowStatus:'Workflow status (void check)',workflowName:'Workflow name (exclusion rules)',revision:'Revision / Version'};
const text=v=>String(v??'').trim();
export const today=()=>new Date(Date.now()+4*3600000).toISOString().slice(0,10);
export function submissionDay(value,order='ISO'){
 if(value==null||text(value)===''||text(value)==='--')return null;
 if(typeof value==='number'){if(!Number.isFinite(value)||value<20000||value>100000)throw Error('Invalid Excel date.');return new Date((Math.floor(value)-25569)*86400000).toISOString().slice(0,10);}
 const s=text(value);let m=/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(s),y,mo,d;
 if(m){[,y,mo,d]=m;}else if(m=/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})(?:\s.*)?$/.exec(s)){if(!['DMY','MDY'].includes(order))throw Error('Choose day/month or month/day for '+s);y=m[3];mo=m[order==='DMY'?2:1];d=m[order==='DMY'?1:2];}
 else {const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];m=/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})\b/.exec(s);if(m){mo=months.indexOf(m[1].slice(0,3).toLowerCase())+1;d=m[2];y=m[3];}else if(m=/^(\d{1,2})[\s-]([A-Za-z]+)[\s-](\d{4})\b/.exec(s)){d=m[1];mo=months.indexOf(m[2].slice(0,3).toLowerCase())+1;y=m[3];}else throw Error('Unrecognized date: '+s);}
 const out=[y,String(mo).padStart(2,'0'),String(d).padStart(2,'0')].join('-');if(!Number.isFinite(Date.parse(out))||new Date(out).toISOString().slice(0,10)!==out)throw Error('Invalid date: '+s);return out;
}
// Extract complete nine-part M1 numbers from titles; descriptions after the number are not identity.
export function documentNumbers(value){
 const s=text(value).toUpperCase().replace(/[–—−_]/g,'-').replace(/\s*-\s*/g,'-');
 return [...new Set([...s.matchAll(/(?:^|[^A-Z0-9])((?:M1-)(?:[A-Z0-9]+-){7}\d{1,6})(?![A-Z0-9])/g)].map(m=>{const p=m[1].split('-');if(/^\d$/.test(p[4]))p[4]=p[4].padStart(2,'0');p[8]=p[8].padStart(6,'0');return p.join('-');}))];
}
export function documentKey(value){const numbers=documentNumbers(value);return numbers.length===1?numbers[0]:text(value).split(/[\\/]/).at(-1).toUpperCase().replace(/\.(?:PDF|RVT|IFC|NWC|NWD|DWFX|DWG|DXF|DGN|DOCX?|XLSX?)$/,'').replace(/[-_]R\d{1,3}$/,'');}
export function isBoundPackage(value){return !documentNumbers(value).length&&/(?:^|[\s_-])BIND(?:ER|ERS|ING|INGS)?(?:[\s_.-]|$)/i.test(text(value).split(/[\\/]/).at(-1));}
// Supporting BIM checklists and comment responses are not submission deliverables.
// Bar-bending schedules remain eligible for matching, as requested by the owner.
export function isSupportingAttachment(value){const name=text(value).split(/[\\/]/).at(-1);return !documentNumbers(name).length&&(/^(?:M1[-_]MAC[-_]ALL[-_]CHK[-_]BIM[-_]0015)(?:[-_.\s]|$)/i.test(name)||/^CRS(?:[-_.\s]|$)/i.test(name));}
// Owner-confirmed scope, 1 Dec 2026. Compare full workflow labels, never all DC1 files.
export const EXCLUDED_WORKFLOWS=['DC1 (DCP) - Design Drawings (RIBA 3) Electrical workflow - Araner','DC1 (DCP) - Design Drawings (RIBA 3) Mechanical workflow - Araner'];
const workflowKey=v=>text(v).toUpperCase().replace(/[–—−]/g,'-').replace(/\s+/g,' ').replace(/\s*([()-])\s*/g,'$1');
export const isExcludedWorkflow=value=>EXCLUDED_WORKFLOWS.some(w=>workflowKey(w)===workflowKey(value));
export const isSupplementaryFederation=value=>documentNumbers(value).some(n=>{const p=n.split('-');return p[5]==='BM100'&&p[6]==='BFM';});
export function validateMappings(value=[]){
 if(!Array.isArray(value)||value.length>2000)throw Error('Use at most 2,000 saved document matches.');
 const seen=new Set();return value.map(r=>{const source=documentKey(r?.source),target=documentKey(r?.target);if(!source||!target||source.length>500||target.length>500||documentNumbers(r?.source).length>1||documentNumbers(r?.target).length>1||seen.has(source))throw Error('Each saved match needs one distinct source and one target document number.');const targetDescription=text(r?.targetDescription);if(targetDescription.length>500)throw Error('Expected title must be at most 500 characters.');seen.add(source);return {source,target,...(targetDescription?{targetDescription}:{})};});
}
function identityKeys(value,scope=[]){
 const keys=documentNumbers(value);if(!keys.length)return [documentKey(value)];
 return keys.flatMap(key=>{const p=key.split('-'),assets=scope.filter(a=>(a.aliases||[a.code,a.proposed]).includes(p[3])&&(['FXX','XXX','YYY','ZZZ'].includes(p[1])||a.parcel===p[1]));
  // A legacy asset code shared by two assets is not sufficient evidence, even if only one is in the MIDP.
  if(assets.length>1)return [];
  if(assets.length===1){p[1]=assets[0].parcel;p[3]='@'+assets[0].id;}
  if(p[2]==='ARX')p[2]='SAP';if(p[6]==='PDF')p[6]='DWG';return [p.join('-')];
 });
}
export function submissionResolver(entries,scope=[]){
 scope=confirmedCodeScope(scope);
 const exact=new Map(),aliases=new Map(),loose=new Map(),legacy=new Map(),add=(index,key,e)=>{if(!index.has(key))index.set(key,[]);if(!index.get(key).some(c=>c.id===e.id))index.get(key).push(e);};
 // Confirmed R01 changes in the source TIDPs. Placeholder asset codes are indexed
 // per complete document number, never treated as a global alias for one asset.
 const priorCodes={'Mainland-EW-UTL':['XXX'],'Mainland-EW-ROD':['XXX'],'Mainland-EW-LAN':['XXX'],'Island-EW-GRD':['YYY'],'Island-EW-ROD':['XXX'],'Island-EW-LAN':['XXX'],'Island-EW-UTL':['XXX']};
 const legacyCodes=(e,key)=>e.scopeId==='Mainland-EW-GRD'?({BM001:['ROD'],RD608:['XXX'],CV601:['YYY'],GR602:['YYY'],GR603:['YYY'],GEXXX:['YYY'],GS902:['YYY']}[key.split('-')[5]]||[]):priorCodes[e.scopeId]||[];
 const literalKey=value=>{const p=value.split('-');if(p[2]==='ARX')p[2]='SAP';if(p[6]==='PDF')p[6]='DWG';return p.join('-');};
 for(const e of entries)for(const key of documentNumbers(e.name))for(const code of legacyCodes(e,key)){const p=key.split('-');p[3]=code;add(legacy,literalKey(p.join('-')),e);if(['102','121'].includes(p[1])){p[1]='FXX';add(legacy,literalKey(p.join('-')),e);}}
 for(const e of entries){for(const key of documentNumbers(e.name).length?documentNumbers(e.name):[documentKey(e.name)])add(exact,key,e);for(const key of identityKeys(e.name,scope)){add(aliases,key,e);const p=key.split('-');if(p[0]==='M1'){p[1]='*';add(loose,p.join('-'),e);}}}
 return value=>{
  const numbers=documentNumbers(value),raw=numbers.length?numbers:[documentKey(value)],found=new Map();
  for(const key of raw){const historical=legacy.get(literalKey(key))||[];let candidates=[...(exact.get(key)||[]),...historical],reason=historical.length?'Previous TIDP asset code':'Document number';if(!candidates.length){const canonical=identityKeys(key,scope);candidates=canonical.flatMap(k=>aliases.get(k)||[]);reason='Known code aliases';
    // FXX is the former project-wide parcel code. Only accept a unique full-number match.
    if(!candidates.length&&key.split('-')[1]==='FXX'){candidates=canonical.flatMap(k=>{const p=k.split('-');p[1]='*';return loose.get(p.join('-'))||[];});reason='Previous parcel code';}
    // Also allow current numbers against an MIDP number still using FXX, without ignoring conflicting real parcels.
    if(!candidates.length){candidates=canonical.flatMap(k=>{const p=k.split('-');p[1]='*';return (loose.get(p.join('-'))||[]).filter(e=>documentKey(e.name).split('-')[1]==='FXX'&&(!e.actualParcel||e.actualParcel===key.split('-')[1]));});reason='Previous MIDP parcel code';}
   }for(const e of candidates)found.set(e.id,{...e,matchReason:reason});}
  return [...found.values()];
 };
}
// Different serials are candidates only. A filename alone cannot prove renumbering.
export function submissionSuggestions(entries,value,scope=[]){
 return suggestionResolver(entries,scope)(value);
}
function suggestionResolver(entries,scope){scope=confirmedCodeScope(scope);const index=new Map(),stem=k=>{const p=k.split('-');return p[0]==='M1'&&p.length>=9?p.slice(0,-1).join('-'):null;};for(const e of entries)for(const k of identityKeys(e.name,scope)){const s=stem(k);if(s){if(!index.has(s))index.set(s,[]);index.get(s).push(e);}}return value=>[...new Map(identityKeys(value,scope).flatMap(k=>index.get(stem(k))||[]).map(e=>[e.id,e])).values()].slice(0,20).map(e=>({id:e.id,name:e.name,description:e.description,asset:e.scopeId,discipline:e.discipline,sheet:e.sheet,row:e.row,reason:'Same naming fields, different document number; confirm identity'}));}
export function searchSubmissionEntries(entries,query){const words=text(query).toUpperCase().split(/\s+/).filter(Boolean);if(!words.length)return [];return entries.filter(e=>words.every(w=>[e.name,e.description,e.scopeId,e.discipline].join(' ').toUpperCase().includes(w))).slice(0,40).map(e=>({name:e.name,description:e.description,asset:e.scopeId,discipline:e.discipline}));}
export function suggestColumns(headers){const aliases={workflowName:['workflow','workflow name'],title:['title','description','document title','drawing title','document number & description','document number & item description','item description'],name:['file name','filename','document number','drawing number','document no','document no.'],date:['created on','submission date','submitted date','date submitted','issue date'],reference:['id','review id','transmittal','transmittal number','reference'],status:['review status','approval status','document status','outcome'],workflowStatus:['status','workflow status'],revision:['revision','version']};return Object.fromEntries(Object.entries(aliases).map(([k,a])=>[k,headers.findIndex(h=>a.includes(text(h).toLowerCase().replace(/[_\s]+/g,' ')))]));}
export function parseLogCSV(source){source=source.replace(/^\uFEFF/,'');const delim=source.split(/\r?\n/)[0].includes('\t')?'\t':((source.split(/\r?\n/)[0].match(/;/g)||[]).length>(source.split(/\r?\n/)[0].match(/,/g)||[]).length?';':',');const rows=[];let row=[],cell='',quote=false;for(let i=0;i<source.length;i++){const c=source[i];if(c==='"'){if(quote&&source[i+1]==='"'){cell+='"';i++;}else quote=!quote;}else if(c===delim&&!quote){row.push(cell);cell='';}else if(/[\r\n]/.test(c)&&!quote){if(c==='\r'&&source[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}else cell+=c;}if(quote)throw Error('Unclosed CSV quotation.');row.push(cell);if(row.some(text))rows.push(row);return rows;}
export function mapLogRows(matrix,header,map,order,carry=false){
 if(!Number.isInteger(header)||header<0||!matrix[header]||(!(map.name>=0)&&!(map.title>=0))||map.date<0)throw Error('Select the document and submission-date columns.');
 let group={};const rows=[];for(let i=header+1;i<matrix.length;i++){const source=matrix[i];if(!source.some(text))continue;const r=Object.fromEntries(Object.keys(FIELDS).map(k=>[k,map[k]>=0?text(source[map[k]]):'']));if(carry){if(r.reference&&r.reference!==group.reference)group={};for(const k of ['reference','date','workflowStatus','workflowName']){if(r[k])group[k]=r[k];else r[k]=group[k]||'';}}if(!r.name&&r.title)r.name=r.title;if(!r.name)continue;try{r.date=submissionDay(r.date,order);}catch(e){throw Error('Row '+(i+1)+': '+e.message);}r.sourceRow=i+1;rows.push(r);}return rows;
}
export function validateLog(input){
 if(!input||!Object.hasOwn(STAGES,input.stage)||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>15000)throw Error('Choose a submission stage and a non-empty log with up to 15,000 file entries.');
 const asOf=submissionDay(input.asOf),source=text(input.source),basis='latest';
 if(!asOf||asOf>today()||!source||source.length>250)throw Error('Confirm the log date and filename.');
 const rows=[],seen=new Set();let voidCount=0,duplicateCount=0,missingDates=0;
 for(const raw of input.rows){if(!raw||typeof raw!=='object')throw Error('Invalid log entry.');const r=Object.fromEntries(Object.keys(FIELDS).map(k=>[k,k==='date'?submissionDay(raw[k]):text(raw[k])]));r.sourceRow=Number.isInteger(raw.sourceRow)?raw.sourceRow:rows.length+1;
  if(text(raw.sourceSheet))r.sourceSheet=text(raw.sourceSheet).slice(0,31);
  if(text(raw.sourceRef))r.sourceRef=text(raw.sourceRef).slice(0,250);
  if(Object.values(r).some(v=>typeof v==='string'&&v.length>500)||!r.name)throw Error('Each entry needs a document number of at most 500 characters.');
  if(/\bVOID(?:ED)?\b/i.test(r.workflowStatus)){voidCount++;continue;}
  if(!r.date)missingDates++;else if(r.date>asOf)throw Error('Submission date is after the log date: '+r.name);
  const k=JSON.stringify([r.name.toUpperCase(),r.date,r.reference,r.revision,r.status,r.workflowStatus,r.title,r.workflowName,r.sourceRef]);if(seen.has(k)){duplicateCount++;continue;}seen.add(k);rows.push(r);
 }
 if(!rows.length)throw Error('No non-void documents were found. The saved log is unchanged.');
 const out={stage:input.stage,source,asOf,basis,rows,mappings:validateMappings(input.mappings),voidCount,duplicateCount,missingDates};if(new TextEncoder().encode(JSON.stringify(out)).length>1700000)throw Error('The normalized log is too large. Use a scoped report below 1.7 MB after import.');return out;
}
const renumberings=new Map(submissionRenumberings.map(r=>[r.source,r]));
function verifiedTarget(resolve,rule){
 const current=resolve(rule.target);
 return current.length===1&&current[0].scopeId===rule.scopeId&&documentKey(current[0].name).split('-')[4]===rule.stage&&titleKey(current[0].description)===titleKey(rule.description)?current[0]:null;
}
// Only previously verified drawing identities independent of saved log mappings.
export function resolveReviewFile(resolve,name){
 const key=documentKey(name);
 // ATM EDR (10 Dec), SWO drawing index. Only for the old review filename.
 if(key==='M1-FXX-SAP-SWO-22-MR756-DWG-XX-700351'){
  const direct=resolve(name);
  if(direct.length)return direct;
  const index=verifiedTarget(resolve,{target:'M1-121-SAP-SWO-22-LD000-DWG-XX-700351',
   scopeId:'Mainland-SIO',stage:'22',description:'INTAKE & OUTFALL PIPELINES CONCEPT DESIGN - DRAWING INDEX'});
  return index?.sheet==='MAR'?[index]:[];
 }
 const rule=renumberings.get(key);
 const verified=rule?.allowWithoutSavedMatch&&verifiedTarget(resolve,rule);
 return verified?[verified]:resolve(name);
}
export function matchLog(entries,report,scope=[],{includeSuggestions=false}={}){
 const resolve=submissionResolver(entries,scope),policy=confirmedCodeScope(scope),rules=new Map((report?.mappings||[]).map(r=>[documentKey(r.source),r]));
 const savedTarget=r=>{const direct=rules.get(documentKey(r.name));if(direct)return direct;const keys=new Set(identityKeys(r.name,policy));const targets=[...new Set([...rules].filter(([source])=>identityKeys(source,policy).some(k=>keys.has(k))).map(([,rule])=>JSON.stringify(rule)))];return targets.length===1?JSON.parse(targets[0]):null;};
 const matched=new Map(),unmatched=[],ambiguous=[];let suggest;
 for(const r of report?.rows||[]){
  if(isBoundPackage(r.name)||isSupportingAttachment(r.name)||isSupplementaryFederation(r.name)||isExcludedWorkflow(r.workflowName))continue;
  let override=savedTarget(r),repaired=false;
  const renumbered=renumberings.get(documentKey(r.name));
  if(renumbered&&((override&&documentKey(override.target)===renumbered.priorTarget&&(!override.targetDescription||titleKey(override.targetDescription)===titleKey(renumbered.priorDescription)))||(!override&&renumbered.allowWithoutSavedMatch))){
   if(verifiedTarget(resolve,renumbered)){
    override={...override,target:renumbered.target,targetDescription:renumbered.description};repaired=true;
   }
  }
  let candidates=override?resolve(override.target):[...new Map([r.name,r.title].filter(Boolean).flatMap(resolve).map(e=>[e.id,e])).values()];
  if(override?.targetDescription&&candidates.length===1&&titleKey(candidates[0].description)!==titleKey(override.targetDescription)){unmatched.push({...r,reason:'Saved target title changed; verify the mapping again',suggestions:[]});continue;}
  if(!candidates.length){if(includeSuggestions&&!override&&!suggest)suggest=suggestionResolver(entries,scope);unmatched.push({...r,reason:override?'Saved target no longer matches the MIDP':'No matching document number in the current MIDP',suggestions:includeSuggestions&&!override?suggest(r.name):[]});continue;}
  if(candidates.length!==1){ambiguous.push({...r,reason:'More than one MIDP deliverable matches',candidates:candidates.map(c=>({id:c.id,name:c.name,sheet:c.sheet,row:c.row,discipline:c.discipline,asset:c.scopeId}))});continue;}
  const e=candidates[0],id=e.id;if(!matched.has(id))matched.set(id,[]);matched.get(id).push({...r,matchReason:repaired?(renumbered.allowWithoutSavedMatch?'Verified submitted drawing title':'Verified renumbering of saved match'):override?'Owner-saved match':e.matchReason});
 }
 const byId={};for(const [id,rows] of matched){const dates=rows.map(r=>r.date).filter(Boolean).sort(),last=dates.at(-1)||null,latest=rows.filter(r=>r.date===last),states=[...new Set(latest.map(r=>r.status).filter(Boolean))];const events=new Map();for(const r of rows){if(!r.date)continue;const key=JSON.stringify([r.date,r.reference||r.revision]);if(!events.has(key))events.set(key,{date:r.date,reference:r.reference,revisions:[],statuses:[]});const e=events.get(key);if(r.revision&&!e.revisions.includes(r.revision))e.revisions.push(r.revision);if(r.status&&!e.statuses.includes(r.status))e.statuses.push(r.status);}byId[id]={matchReasons:[...new Set(rows.map(r=>r.matchReason))],sourceNames:[...new Set(rows.map(r=>r.name))],first:dates[0]||null,latest:last,date:last,status:states.join(' / '),references:[...new Set(latest.map(r=>r.reference).filter(Boolean))].join(', '),history:[...events.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.reference.localeCompare(b.reference)),entries:rows.length};}
 return {byId,matched:matched.size,unmatched,ambiguous,matchedRows:[...matched].flatMap(([id,rows])=>rows.map(r=>({...r,midpId:id,midpName:entries.find(e=>e.id===id)?.name||''})))};
}
// Quantity is per MIDP deliverable when matched; otherwise per distinct submitted
// document number. Formats/revisions are not extra deliverables. No fuzzy joins.
export function submissionQuantityKey(r){const p=documentKey(r.name).split('-');if(p.length===9&&p[0]==='M1'){if(p[6]==='PDF')p[6]='DWG';if(/^BM\d+$/.test(p[5])&&['BGM','BNM'].includes(p[6]))p[6]='BNM';}return r.midpId?'midp:'+r.midpId:'number:'+p.join('-');}
export function submissionQuantities(rows){const all=new Set(),mapped=new Set(),unmapped=new Set();for(const r of rows){const k=r.deliverableKey||submissionQuantityKey(r);all.add(k);(r.kind==='Mapped'?mapped:unmapped).add(k);}return {total:all.size,mapped:mapped.size,unmapped:unmapped.size};}
// Only ARX-to-SAPAC gaps are part of ARX delivery reporting. Never include raw logs or saved mappings.
export function submissionGapDetails(report,match){
 if(!report||report.stage!=='arxSapac')return null;
 const row=(r,kind)=>({kind,name:r.name||'',title:r.title||'',date:r.date||null,reference:r.reference||'',workflowName:r.workflowName||'',revision:r.revision||'',status:r.status||'',reason:r.reason||r.matchReason||'',sourceRow:r.sourceRow??null,midpName:r.midpName||'',deliverableKey:submissionQuantityKey(r),workflowKey:r.reference?'id:'+r.reference:'name:'+(r.workflowName||'Not provided')});
 const rows=[...match.unmatched.map(r=>row(r,'Not in the MIDP')),...match.ambiguous.map(r=>row(r,'More than one match'))],mappedRows=(match.matchedRows||[]).map(r=>row(r,'Mapped')),all=[...mappedRows,...rows],groups=new Map();
 for(const r of all){if(!groups.has(r.workflowKey))groups.set(r.workflowKey,[]);groups.get(r.workflowKey).push(r);}
 const counts=new Map([...groups].map(([k,rs])=>[k,submissionQuantities(rs)]));for(const r of all)r.workflowCounts=counts.get(r.workflowKey);
 return {stage:report.stage,source:report.source,asOf:report.asOf,total:report.rows.length,rows,mappedRows,quantities:submissionQuantities(all)};
}
export function attachLogs(snapshot,reports,scope=[]){const entries=snapshot?.entries||[],joined=reports.map(r=>({report:r,match:matchLog(entries,r,scope)}));return {...snapshot,entries:entries.map(r=>{const submissions=Object.fromEntries(joined.filter(j=>j.match.byId[r.id]).map(j=>[j.report.stage,j.match.byId[r.id]]));return {...r,submissions,...Object.fromEntries(Object.entries(submissions).map(([k,v])=>[k+'Date',v.date]))};}),submissionGaps:joined.filter(j=>j.report.stage==='arxSapac').map(j=>submissionGapDetails(j.report,j.match))[0]||null,submissionLogs:joined.map(({report:r,match:m})=>({stage:r.stage,source:r.source,asOf:r.asOf,basis:r.basis,revision:r.revision,updatedAt:r.updatedAt,matched:m.matched,unmatched:m.unmatched.length,ambiguous:m.ambiguous.length}))};}
export function attachInternal(snapshot,reviews,scope=[]){const report={basis:'latest',rows:(reviews||[]).filter(r=>!/\bVOID(?:ED)?\b/i.test(r.status)).flatMap(r=>(r.files||[]).map(f=>({name:f.name,date:Number.isFinite(r.created)?new Date(r.created+3*3600000).toISOString().slice(0,10):null,reference:r.id,revision:f.version||'',status:f.status||'',workflowStatus:r.status,workflowName:r.workflowName||r.workflow?.name||r.name})))};const match=matchLog(snapshot.entries||[],report,scope);return {...snapshot,entries:(snapshot.entries||[]).map(r=>({...r,internalSubmission:match.byId[r.id]||null}))};}

const titleKey=value=>text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
export function parseMappingCSV(source){const rows=parseLogCSV(source),head=(rows.shift()||[]).map(v=>text(v).toLowerCase()),a=head.indexOf('source'),b=head.indexOf('target'),d=head.indexOf('targetdescription');if(a<0||b<0)throw Error('Mapping CSV needs source and target columns.');return validateMappings(rows.filter(r=>r.some(text)).map(r=>({source:r[a],target:r[b],targetDescription:d>=0?r[d]:''})));}
export function mergeMappings(existing,incoming){const out=new Map(validateMappings(existing).map(r=>[r.source,r]));for(const r of validateMappings(incoming)){const old=out.get(r.source);if(old&&(old.target!==r.target||old.targetDescription&&r.targetDescription&&titleKey(old.targetDescription)!==titleKey(r.targetDescription)))throw Error('Conflicting saved match for '+r.source+'. Remove it before importing its replacement.');out.set(r.source,{...old,...r});}return validateMappings([...out.values()]);}
