import {assetCodes} from './asset-names.mjs';
import {networks,utilityName} from './review-utilities.mjs';
import {reviewFolders} from './acc-folders-data.mjs';
import {PROJECT} from './operations-aps.mjs';
const routes={ARCH:'Architecture',STR:'Structure',MECH:'Mechanical',ELE:'Electrical',PLU:'Plumbing',FFI:'Fire_Fighting',FLS:'Fire_&_Life_Safety',BMS:'BMS',WUT:'Utilities',CHW:'Utilities',DRT:'Roads',DUT:'Utilities',SWD:'Utilities',GEO:'Geotechnical',EWK:'Earthworks',LAN:'Landscaping',LAND:'Landscaping',ELV:'Low_Current_ICT_Security',MAR:'Marine',GEN:'General_Reports'};
const stages={'22':2,'32':3,'42':4,'05':5};
export const eq=(x,y)=>String(x).toUpperCase()===String(y).toUpperCase();
import {packageKey,fileChecks} from './review-file-checks.mjs';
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
 if(!stage||!codes.latest||!parcels[area]||!Object.hasOwn(routes,row.discipline))return null;
 return {key:[row.scopeId,stage,row.discipline].join('/'),asset:codes.latest,parcel:parcels[area],stage,area,scopeId:row.scopeId,discipline:row.discipline,codes};
}
// An exception may use a real package destination, never an invented MIDP match.
function resolveDestination(entries,byNumber,files,selected){
 let choices=null;
 const hints=new Set();
 for(const {name} of files){
  const n=packageKey(name),hits=byNumber.get(n)||[];
  if(/^M1-[A-Z0-9]{3}-[A-Z0-9]{3}-ESU-\d{2}-/.test(n)&&!prefix.test(n))throw Error('Invalid utility stage '+n.split('-')[4]+'. Check the document number against the MIDP before submitting.');
  const parts=prefix.exec(n);
  if(parts)hints.add(parts[1]+'/'+parts[2]+'/'+parts[3]);
  if(!hits.length)continue;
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
  choices=new Map();
  for(const entry of entries){
   const route=destination(entry);
   if(route)choices.set(route.key,route);
  }
 }
 const hint=[...hints][0],all=[...choices.values()];
 let matches=all.filter(r=>!hint||hint===[r.parcel,r.asset,r.stage].join('/'));
 if(matches.length===1&&(!unmatched||hint))return matches[0];
 // A legacy or incorrect asset code must never silently pick a destination.
 if(!matches.length&&unmatched&&hint)matches=all.filter(r=>r.stage===hint.split('/')[2]);
 if(!matches.length)throw Error('No matching M1 folder for this parcel, asset and stage. Check the file codes and split mixed packages.');
 if(selected&&matches.some(r=>r.key===selected))return choices.get(selected);
 const error=Error('Select the package destination and check again.');
 error.destinations=matches.map(r=>({key:r.key,label:[r.area,r.codes.label,'RIBA '+stages[r.stage],networks(r)?(['DRT','DUT'].includes(r.discipline)?'Dry utilities':'Wet utilities'):routes[r.discipline]+' ('+r.discipline+')'].join(' · ')})).sort((a,b)=>a.label.localeCompare(b.label));
 throw error;
}
export function packagePlan(entries,files,revision,types={},selected='',checks=fileChecks(entries,files),selectedUtility){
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
 const group=resolveDestination(entries,byNumber,files,selected);
 for(const file of files){
  const n=file.name?.toUpperCase()||'';
  if(names.has(n))throw Error('Duplicate file: '+n);
  names.add(n);
  const ext=n.match(/\.(RVT|NWC|NWD|IFC|DWFX|DWG|PDF|XLSX|DOCX|PPTX|JPEG|JPG|PNG|DWF|XLSM|RTE|MP4)$/)?.[0];
  if(!ext||n.length>240||/[\\/:*?"<>|\x00-\x1f]/.test(n)||!packageKey(n))throw Error('Unsupported file type or invalid ACC file name. Check '+n);
  const rev=n.match(/-(R\d{2})\.[^.]+$/)?.[1],number=packageKey(n);
  if(!standard.test(n))warnings.push({name:file.name,issue:'File name differs from the M1 convention',fix:'Check the parcel, SAP originator, asset, stage and six-digit sequence against the TIDP. Verify the selected destination.'});
  const parts=prefix.exec(number);
  if(parts&&(parts[1]!==group.parcel||parts[2]!==group.asset))warnings.push({name:file.name,issue:'The file codes differ from the selected folder',fix:'Verify parcel '+group.parcel+' and asset '+group.asset+' before submitting.'});
  if(rev&&rev!==revision)throw Error('Revision differs from '+revision+' on '+n);
  const hits=byNumber.get(number)||[];
  const row=hits.length===1?hits[0]:{};
  const kind=({DWG:'Drawings',BNM:'Models',BGM:'Models',BFM:'Models',RPR:'Reports',DCR:'Reports',CAL:'Calculations',SPC:'Specifications',BOQ:'Quantities',PRS:'Presentations',LOD:'Lists'})[number.split('-')[6]];
  const type=kind||(['Drawings','Models','Reports','Specifications','Calculations'].includes(row.category)?row.category:types[number]);
  file.type=['Drawings','Models','Reports','Calculations','Specifications','Lists','Presentations','Quantities','Other'].includes(type)?type:null;
  if(!numbers.has(number))numbers.set(number,{number,type:file.type,title:row.description,formats:(row.formats||[]).map(f=>f.toUpperCase().replace(/^\.?/,'.')),included:[]});
  if(numbers.get(number).included.includes(ext))throw Error('Duplicate file format for '+number);
  numbers.get(number).included.push(ext);
 }
 for(const d of numbers.values()){
  if(!d.type)issues.push('Choose a file type for '+d.number);
  const missing=d.formats.filter(f=>!d.included.includes(f));
  if(missing.length)warnings.push({name:d.number,issue:'Missing '+missing.join(', '),fix:'Add the missing format(s) for the same document number and revision.'});
 }
 const {codes,stage,area,scopeId,discipline,asset}=group;
 const utility=utilityName(group,numbers.values(),selectedUtility,byNumber);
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
 return {...group,...(utility?{utility}:{}),aliases,paths,revision,issues,warnings,documents:[...numbers.values()],suggested:'RIBA '+stages[stage]+' · '+codes.label+' · '+discipline+' · '+revision};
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
