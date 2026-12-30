import {assetCodes} from './asset-names.mjs';
import {networks,utilityName} from './review-utilities.mjs';
import {reviewFolders} from './acc-folders-data.mjs';
import {PROJECT} from './operations-aps.mjs';
const routes={ARCH:'Architecture',STR:'Structure',MECH:'Mechanical',ELE:'Electrical',PLU:'Plumbing',FFI:'Fire_Fighting',FLS:'Fire_&_Life_Safety',BMS:'BMS',WUT:'Utilities',CHW:'Utilities',DRT:'Roads',DUT:'Utilities',SWD:'Utilities',GEO:'Geotechnical',HYD:'Hydrology',EWK:'Earthworks',LAN:'Landscaping',LAND:'Landscaping',ELV:'Low_Current_ICT_Security',MAR:'Marine',GEN:'General_Reports'};
const stages={'22':2,'32':3,'42':4,'05':5};
export const eq=(x,y)=>String(x).toUpperCase()===String(y).toUpperCase();
import {packageKey,fileChecks,isBinderPdf} from './review-file-checks.mjs';
export {packageKey,fileChecks} from './review-file-checks.mjs';
export const isRfiWorkflow=w=>w?.status==='ACTIVE'&&/(?:^|[ _-])(?:RFIS?|REQUESTS? FOR INFORMATION)(?:$|[ _-])/i.test(w.name);
export function rfiPlan(files,p){
 if(!files.length||files.length>100)throw Error('Choose 1–100 attachments.');
 const stage=Object.keys(reviewFolders.tree['4.1_Issued_For_Review']).find(k=>k.includes('_RIBA_'+stages[p.stage]));
 if(!stage||!/^R\d{2}$/.test(p.revision)||!(/^[A-Z0-9_-]{2,18}$/i.test(p.asset||'')))throw Error('Choose the RFI stage, asset or area, and revision.');
 const names=new Set();
 for(const f of files){
  if(!f.name||f.name.length>240||/[\\/:*?"<>|\x00-\x1f]/.test(f.name)||/^\.+$/.test(f.name)||names.has(f.name.toUpperCase()))throw Error('Duplicate or invalid RFI attachment name.');
  names.add(f.name.toUpperCase());f.type='Attachments';
 }
 const asset=p.asset.toUpperCase();
 return {rfi:true,asset,area:'RFI',parcel:'',stage:p.stage,discipline:'RFI',codes:{label:asset},aliases:[asset],revision:p.revision,issues:[],documents:[],suggested:'RFI · '+asset+' · '+p.revision,
  paths:['4.1_Issued_For_Review','4.2_Approved_Review'].map((side,i)=>['4.0_Review',side,stage.replace(/^4\.1/,'4.'+(i+1)),'RFI',asset,p.revision])};
}
export function sourceFolder(link){
 const u=new URL(link),id=u.searchParams.get('folderUrn');
 if(u.origin!=='https://acc.autodesk.eu'||u.pathname.replace(/\/$/,'')!=='/docs/files/projects/'+PROJECT||!/^urn:adsk\.wipemea:fs\.folder:co\.[A-Za-z0-9_-]+$/.test(id)||u.searchParams.has('entityId'))throw Error('Paste the M1 ACC folder link, without a selected document.');
 return id;
}
const parcels={Island:'102',Mainland:'121',Subsea:'FYY'};
const prefix=/^M1-([A-Z0-9]{3})-[A-Z0-9]{3}-([A-Z0-9]{3})-(22|32|42|05)-/;
const standard=/^M1-(102|121|FXX|FYY)-SAP-[A-Z0-9]{3}-(22|32|42|05)-[A-Z0-9]{5}-[A-Z0-9]{3}-[A-Z0-9]{2}-\d{6}(?:-R\d{2})?\.[A-Z0-9]+$/;
function destination(row){
 const codes=assetCodes(row.scopeId),area=row.scopeId?.split('-')[0],stage=prefix.exec(packageKey(row.name))?.[3];
 let discipline=row.discipline;
 if(discipline==='CVL'&&row.scopeId?.endsWith('-EW-ROD'))discipline='DRT';
 // The ES2 MEP tab includes models from five disciplines, titled individually.
 if(discipline==='MEP'&&row.scopeId==='Island-A52'){
  const part=/^ES2 SUBSTATION (ARCHITECTURAL|HVAC|PLUMBING & DRAINAGE|ELECTRICAL|LIGHTING) MODEL$/i.exec(row.description?.trim())?.[1]?.toUpperCase();
  if(part)discipline=({ARCHITECTURAL:'ARCH',HVAC:'MECH','PLUMBING & DRAINAGE':'PLU',ELECTRICAL:'ELE',LIGHTING:'ELE'})[part];
 }
 if(!stage||!codes.latest||!parcels[area]||!Object.hasOwn(routes,discipline))return null;
 return {key:[row.scopeId,stage,discipline].join('/'),asset:codes.latest,parcel:parcels[area],stage,area,scopeId:row.scopeId,discipline,codes};
}
const kinds={DWG:'Drawings',BNM:'Models',BGM:'Models',BFM:'Models',RPR:'Reports',DCR:'Reports',CAL:'Calculations',SPC:'Specifications',BOQ:'Quantities',PRS:'Presentations',LOD:'Lists'};
const kindFor=number=>Object.hasOwn(kinds,number.split('-')[6])?kinds[number.split('-')[6]]:undefined;
const fileTypes=['Drawings','Models','Reports','Calculations','Specifications','Lists','Presentations','Quantities','Other'];
import {DISCIPLINE_CODES} from './delivery-monitor-core.mjs';
// Only unique discipline codes can guide an unlisted document. A placeholder
// sequence or a general parcel doesn't invalidate an otherwise clear AR code.
function codeRoute(name){
 const number=packageKey(name);
 if(!prefix.test(number)||isBinderPdf(name)||isFederation(number))return null;
 const code=number.split('-')[5];
 if(!/^[A-Z]{2}[0-9X]{3}$/.test(code))return null;
 const candidates=DISCIPLINE_CODES[code.slice(0,2)];
 if(candidates?.length!==1||!Object.hasOwn(routes,candidates[0]))return null;
 return {key:candidates[0],code};
}
const disciplineLabels={WUT:'Wet utilities',DUT:'Dry utilities'};
export const isFederation=number=>number.split('-')[6]==='BFM'||/(^|[ _-])FEDERAT(?:ED|ION)([ _-]|$)/.test(number);
const modelFile=name=>/\.(?:rvt|nwc|nwd|ifc)$/i.test(name);
const inferredType=file=>kindFor(packageKey(file.name))||(modelFile(file.name)?'Models':undefined);

// File coverage is per model number. One asset federation covers the package.
// Civil 3D uses native DWG, Revit uses native RVT. Both also need DWFx.
function modelWarnings(documents){
 const models=documents.filter(d=>!isFederation(d.number)&&(d.type==='Models'||d.included.some(modelFile)));
 if(!models.length)return [];
 const warnings=[];
 // Each Roads MIDP has separate numbers for the native model and its exports.
 // Combine only their exact titled records for this check. Keep the files and identities separate.
 const roads=models.filter(d=>d.number.split('-')[3]==='ERF'&&/^(C3D|IFC|NWC|DWFX) MODEL FOR ROADS$/i.test(d.title?.trim()));
 const groups=models.filter(d=>!roads.includes(d));
 if(roads.length)groups.push({number:'Roads · Civil 3D',title:'C3D MODEL FOR ROADS',formats:[],included:roads.flatMap(d=>d.included)});
 for(const d of groups){
  const civil=!d.formats.includes('.RVT')&&(d.formats.includes('.DWG')||/\b(C3D|CIVIL\s*3D)\b/i.test(d.title||'')||
   (!d.formats.length&&d.included.includes('.DWG')&&!d.included.includes('.RVT')));
  const native=civil?'DWG':'RVT';
  const missing=[];
  if(!d.included.includes('.'+native))missing.push('native '+native);
  for(const fmt of ['NWC','IFC','DWFx'])if(!d.included.includes('.'+fmt.toUpperCase()))missing.push(fmt);
  if(missing.length)warnings.push({rule:'model',missing,name:d.number,issue:'Missing '+missing.join(', '),fix:'Add the missing formats for this model and revision, or confirm to proceed without them.'});
 }
 if(!documents.some(d=>isFederation(d.number)&&d.included.some(modelFile))){
  warnings.push({rule:'federation',name:'Package',issue:'Missing federated model',fix:'Add the federated model (BFM) for this asset, stage and revision, or confirm to proceed without it.'});
 }
 return warnings;
}
// Unlisted files have no MIDP line to supply their discipline. Offer real project
// assets and standard folder branches, independent of existing scheduled quantities.
export function unlistedGuide(entries,files,edit=false){
 files=files.filter(f=>!isBinderPdf(f.name));
 const hints=new Set(files.map(f=>prefix.exec(packageKey(f.name))).filter(Boolean).map(p=>[p[1],p[2],p[3]].join('/')));
 if(hints.size>1)throw Error('Separate the files by asset, stage and discipline.');
 const [parcel,asset,stage]=([...hints][0]||'').split('/');
 let assets=[];
 for(const id of new Set(entries.map(e=>e.scopeId))){
  const area=id?.split('-')[0],codes=assetCodes(id);
  if(!codes.latest||!Object.hasOwn(parcels,area))continue;
  assets.push({id,area,asset:codes.latest,label:area+' · '+codes.label});
 }
 const exact=assets.filter(x=>parcels[x.area]===parcel&&x.asset===asset);
 if(exact.length&&!edit)assets=exact;
 assets.sort((a,b)=>a.label.localeCompare(b.label));
 const available={};
 for(const code of ['22','32','42','05']){
  if(stage&&stage!==code)continue;
  const tree=reviewFolders.tree['4.1_Issued_For_Review'];
  const root=Object.keys(tree).find(k=>k.includes('_RIBA_'+stages[code]));
  if(!root)continue;
  const twin=k=>k.replace(/^4\.1/,'4.2');
  const disciplines=[];
  for(const [key,branch] of Object.entries(routes)){
   if(['LAN','SWD','CHW'].includes(key))continue;
   const folder=Object.keys(tree[root]).find(k=>k.endsWith('_'+branch));
   if(!folder||!Object.hasOwn(reviewFolders.tree['4.2_Approved_Review'][twin(root)]||{},twin(folder)))continue;
   disciplines.push({key,label:disciplineLabels[key]||branch.replaceAll('_',' ')});
  }
  available[code]=disciplines.sort((a,b)=>a.label.localeCompare(b.label));
 }
 const unknown=[...new Set(files.filter(f=>!inferredType(f)).map(f=>packageKey(f.name)))];
 const hintsByCode=files.map(f=>codeRoute(f.name)).filter(Boolean);
 const suggestion=hintsByCode.length&&hintsByCode.every(h=>h.key===hintsByCode[0].key)?hintsByCode[0]:null;
 const sameAsset=assets.filter(a=>a.asset===asset);
 return {assets,available,unknown,...(suggestion?{suggestion}:{}),...(sameAsset.length===1?{suggestedAsset:sameAsset[0].id}:{})};
}
function manualDestination(entries,files,selected,edit=false){
 const parts=selected.split('/');
 if(parts.length!==3)return null;
 const [scopeId,stage,discipline]=parts;
 const {assets,available}=unlistedGuide(entries,files,edit);
 const found=assets.find(x=>x.id===scopeId);
 if(!found||!Object.hasOwn(available,stage)||!available[stage].some(d=>d.key===discipline))return null;
 if(scopeId.endsWith('-EW-UTL')&&!['DUT','WUT'].includes(discipline))return null;
 return {key:selected,asset:found.asset,parcel:parcels[found.area],stage,area:found.area,scopeId,discipline,codes:assetCodes(scopeId)};
}
// An exception may use a real package destination, never an invented MIDP match.
function resolveDestination(entries,byNumber,files,selected){
 let choices=null;
 const hints=new Set();
 for(const {name} of files){
  const n=packageKey(name),hits=byNumber.get(n)||[];
  if(hits.length&&/^M1-[A-Z0-9]{3}-[A-Z0-9]{3}-ESU-\d{2}-/.test(n)&&!prefix.test(n))throw Error('Invalid utility stage '+n.split('-')[4]+'. Check the document number against the MIDP before submitting.');
  const parts=prefix.exec(n);
  if(parts)hints.add(parts[1]+'/'+parts[2]+'/'+parts[3]);
  // GBD federations accompany a discipline without changing the review route.
  if(!hits.length||isFederation(n))continue;
  const matches=new Map();
  for(const hit of hits){
   const route=destination(hit);
   if(route)matches.set(route.key,route);
  }
  if(!matches.size)throw Error('No confirmed M1 destination for '+n+'. Check the TIDP asset and discipline.');
  if(choices)for(const key of matches.keys())if(!choices.has(key))matches.delete(key);
  choices=matches;
 }
 if(hints.size>1||choices?.size===0)throw Error('Separate the files by asset, stage and discipline.');
 const unmatched=!choices;
 if(unmatched){
  if(selected){
   const manual=manualDestination(entries,files,selected);
   if(manual)return manual;
   // Legacy folder keys are valid only for a matching scheduled destination.
   if(!['LAN','SWD','CHW'].includes(selected.split('/')[2]))throw Error('Choose a valid M1 destination for these files.');
  }
  choices=new Map();
  for(const entry of entries){
   const route=destination(entry);
   if(route)choices.set(route.key,route);
  }
 }
 const hint=[...hints][0],all=[...choices.values()];
 let matches=all.filter(r=>!hint||hint===[r.parcel,r.asset,r.stage].join('/'));
 if(matches.length===1&&(!unmatched||hint)&&(!selected||selected===matches[0].key))return matches[0];
 // A legacy or incorrect asset code must never silently pick a destination.
 if(!matches.length&&unmatched&&hint)matches=all.filter(r=>r.stage===hint.split('/')[2]);
 if(!matches.length)throw Error('No matching M1 folder for this parcel, asset and stage. Check the file codes and split mixed packages.');
 if(selected&&matches.some(r=>r.key===selected))return choices.get(selected);
 const error=Error('Select the package destination and check again.');
 error.destinations=matches.map(r=>({key:r.key,label:[r.area,r.codes.label,'RIBA '+stages[r.stage],networks(r)?(['DRT','DUT'].includes(r.discipline)?'Dry utilities':'Wet utilities'):routes[r.discipline]+' ('+r.discipline+')'].join(' · ')})).sort((a,b)=>a.label.localeCompare(b.label));
 throw error;
}
export function packagePlan(entries,files,revision,types={},selected='',checks=fileChecks(entries,files),selectedUtility,correctRoute=false){
 if(!Array.isArray(files)||!files.length||files.length>100)throw Error('Choose 1–100 files in one package.');
 const inferred=[...new Set(files.map(f=>f.name?.toUpperCase().match(/-(R\d{2})\.[^.]+$/)?.[1]).filter(Boolean))];
 if(inferred.length>1)throw Error('Separate the revisions into different packages.');
 revision=revision||inferred[0];
 if(!/^R\d{2}$/.test(revision))throw Error('Enter the package revision, for example R00.');
 const names=new Set(),byNumber=new Map(),numbers=new Map();
 for(const e of entries){
  const n=packageKey(e.name);
  if(!byNumber.has(n))byNumber.set(n,[]);
  byNumber.get(n).push(e);
 }
 const issues=[],warnings=checks.filter(c=>c.issue).map(({name,issue,fix})=>({name,issue,fix}));
 const binders=[];
 const primary=files.filter(f=>!isBinderPdf(f.name));
 // The client can pick a project destination, never a raw path for service-account writes.
 const group=correctRoute?manualDestination(entries,primary,selected,true):resolveDestination(entries,byNumber,primary,selected);
 if(!group)throw Error('Choose a current M1 asset, stage and discipline, then check both folders.');
 if(correctRoute)warnings.push({rule:'folder',name:'Edited destination',issue:'Both package folders were selected manually',fix:'Verify the asset, discipline and revision in 4.1 and 4.2 before you continue. The MIDP stays unchanged.'});
 for(const file of files){
  const n=file.name?.toUpperCase()||'';
  if(names.has(n))throw Error('Duplicate file: '+n);
  names.add(n);
  // A ZIP is one file. Its contents never count towards required delivery formats.
  const ext=n.match(/\.(RVT|NWC|NWD|IFC|DWFX|DWG|PDF|XLSX|DOCX|PPTX|JPEG|JPG|PNG|DWF|XLSM|RTE|MP4|ZIP)$/)?.[0];
  if(!ext||n.length>240||/[\\/:*?"<>|\x00-\x1f]/.test(n)||!packageKey(n))throw Error('Unsupported file type or invalid ACC file name. Check '+n);
  const rev=n.match(/-(R\d{2})\.[^.]+$/)?.[1],number=packageKey(n);
  if(rev&&rev!==revision)throw Error('Revision differs from '+revision+' on '+n);
  if(isBinderPdf(n)){
   file.type='Drawings';
   binders.push({number:n,type:file.type,binder:true,formats:[],included:[ext]});
   continue;
  }
  if(!standard.test(n))warnings.push({name:file.name,issue:'File name differs from the M1 convention',fix:'Check the parcel, SAP originator, asset, stage and six-digit sequence against the TIDP. Verify the selected destination.'});
  const parts=prefix.exec(number);
  if(parts&&(parts[1]!==group.parcel||parts[2]!==group.asset))warnings.push({name:file.name,issue:'The file codes differ from the selected folder',fix:'Verify parcel '+group.parcel+' and asset '+group.asset+' before submitting.'});
  const hits=byNumber.get(number)||[];
  const row=hits.length===1?hits[0]:{};
  const hint=(!hits.length||correctRoute)&&codeRoute(n);
  if(hint&&hint.key!==group.discipline&&!networks(group))warnings.push({rule:'discipline',name:file.name,issue:hint.code+' indicates '+routes[hint.key]+', but the selected folder is '+routes[group.discipline],fix:'Choose '+routes[hint.key]+' in Package details and check again, or confirm the exception and select a workflow.'});
  const kind=inferredType(file);
  const type=kind||(['Drawings','Models','Reports','Specifications','Calculations'].includes(row.category)?row.category:types[number]);
  file.type=fileTypes.includes(type)?type:null;
  if(!numbers.has(number))numbers.set(number,{number,type:file.type,title:row.description,formats:(row.formats||[]).map(f=>f.toUpperCase().replace(/^\.?/,'.')),included:[]});
  if(numbers.get(number).included.includes(ext))throw Error('Duplicate file format for '+number);
  numbers.get(number).included.push(ext);
 }
 const coverage=modelWarnings([...numbers.values()]);
 warnings.unshift(...coverage);
 const incomplete=new Map(coverage.filter(w=>w.rule==='model').map(w=>[w.name,new Set(w.missing.map(fmt=>'.'+fmt.replace(/^native /,'').toUpperCase()))]));
 for(const d of numbers.values()){
  if(!d.type)issues.push('Choose a file type for '+d.number);
  const missing=d.formats.filter(f=>!d.included.includes(f)&&!incomplete.get(d.number)?.has(f));
  if(missing.length)warnings.push({name:d.number,issue:'Missing '+missing.join(', '),fix:'Add the missing format(s) for the same document number and revision.'});
 }
 const {codes,stage,area,scopeId,discipline,asset}=group;
 const utility=utilityName(group,numbers.values(),selectedUtility,correctRoute?new Map():byNumber);
 const root='4.1_Issued_For_Review',tree=reviewFolders.tree[root];
 const folder=Object.keys(tree).find(k=>k.includes('_RIBA_'+stages[stage]));
 const branch=Object.keys(tree[folder]||{}).find(k=>k.endsWith('_'+(utility?'Utilities':routes[discipline])));
 if(!branch)throw Error('The M1 folder guide has no confirmed discipline path for this stage.');
 const external=scopeId.includes('-EW-');
 const aliases=utility?[]:external?[area]:[codes.contract,scopeId.split('-').at(-1),asset].filter(Boolean);
 const paths=[root,'4.2_Approved_Review'].map((side,i)=>{
  const twin=k=>i?k.replace(/^4\.1/,'4.2'):k;
  if(utility)return ['4.0_Review',side,twin(folder),twin(branch),area,utility,revision];
  const parent=Object.keys(reviewFolders.tree[side][twin(folder)]?.[twin(branch)]||{});
  const route=aliases.map(a=>parent.find(k=>eq(k,a)||k.toUpperCase().startsWith(a.toUpperCase()+'_'))).find(Boolean)||(external?area:asset);
  return ['4.0_Review',side,twin(folder),twin(branch),route,revision];
 });
 return {...group,...(correctRoute?{correctRoute:true}:{}),...(utility?{utility}:{}),aliases,paths,revision,issues,warnings,documents:[...numbers.values(),...binders],suggested:'RIBA '+stages[stage]+' · '+codes.label+' · '+discipline+' · '+revision};
}
export function reviewPayload(job){
 const options=job.workflow.copyFilesOptions;
 const result={name:job.name,workflowId:job.workflow.id,notes:job.notes,fileVersions:job.files.map(f=>({urn:f.version}))};
 if(options?.enabled){
  const targets=[...new Set(job.files.map(f=>f.target||job.target))];
  const destination=targets.length===1?targets[0]:job.plan?.sortByDC&&job.target;
  if(!destination)throw Error('Check the 4.2 destination for this mixed package.');
  if(options.allowOverride)result.workflowOptions={copyFilesOptions:{folderUrn:destination}};
  else if(options.folderUrn!==destination)throw Error('This workflow is locked to a different approved folder.');
 }
 return result;
}
export function approvalResult(job,review,versions){
 if(review.status!=='CLOSED'||review.archived||!review.approvedAt)return 'hold';
 if(versions.length!==job.files.length||!job.files.every(f=>versions.some(v=>v.urn===f.version)))return 'hold';
 if(versions.some(v=>v.approveStatus?.value==='REJECTED'))return 'returned';
 return versions.every(v=>v.approveStatus?.value==='APPROVED')?'approved':'hold';
}
