import {assetCodes} from './asset-names.mjs';
import {reviewFolders} from './acc-folders-data.mjs';
import {PROJECT} from './operations-aps.mjs';
const routes={ARCH:'Architecture',STR:'Structure',MECH:'Mechanical',ELE:'Electrical',PLU:'Plumbing',FFI:'Fire_Fighting',FLS:'Fire_&_Life_Safety',BMS:'BMS',WUT:'Utilities',CHW:'Utilities',DRT:'Roads',SWD:'Utilities',GEO:'Geotechnical',EWK:'Earthworks',LAN:'Landscaping',LAND:'Landscaping',ELV:'Low_Current_ICT_Security',MAR:'Marine',GEN:'General_Reports'};
const stages={'22':2,'32':3,'42':4,'05':5};
export const eq=(x,y)=>String(x).toUpperCase()===String(y).toUpperCase();
// Same two format aliases as submissionQuantityKey. Do not relax any other field.
export function packageKey(name){
 const p=name.toUpperCase().replace(/\.[^.]+$/,'').replace(/-R\d{2}$/,'').split('-');
 if(p.length===9&&p[0]==='M1'){
  if(p[6]==='PDF')p[6]='DWG';
  if(/^BM\d{3}$/.test(p[5])&&p[6]==='BGM')p[6]='BNM';
 }
 return p.join('-');
}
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
export function fileChecks(entries,files){
 const lookup=new Map(),similar=new Map();
 // Suggest only a change to the drawing classification digits. A suggestion never passes the check.
 const drawingKey=n=>/^M1-[A-Z0-9]{3}-SAP-[A-Z0-9]{3}-\d{2}-[A-Z]{2}\d{3}-DWG-[A-Z0-9]{2}-\d{6}$/.test(n)?n.replace(/\d{3}-DWG-/,'###-DWG-'):null;
 for(const e of entries){
  const number=packageKey(e.name);
  const k=drawingKey(number);
  if(k)similar.set(k,similar.has(k)?null:e);
  if(!lookup.has(number))lookup.set(number,[]);
  lookup.get(number).push(e);
 }
 const seen=new Set();
 return files.map(f=>{
  const name=f.name.toUpperCase(),number=packageKey(name);
  const rows=lookup.get(number)||[],row=rows[0];
  const format=name.split('.').at(-1),key=number+'.'+format;
  const issue=seen.has(key)?'Duplicate file format':!rows.length?'Not in the MIDP':rows.length!==1?'Multiple MIDP entries':!row.formats?.some(fmt=>eq(fmt.replace(/^\./,''),format))?'Format not specified in MIDP':'';
  seen.add(key);
  const candidate=!rows.length&&similar.get(drawingKey(number));
  const detail=row||candidate;
  return {name:f.name,number,issue,detail:detail?(candidate?'Check drawing code against ':'')+[detail.name,detail.description,detail.sheet,'Row '+detail.row].join(' · '):''};
 });
}
export function sourceFolder(link){
 const u=new URL(link),id=u.searchParams.get('folderUrn');
 if(u.origin!=='https://acc.autodesk.eu'||u.pathname.replace(/\/$/,'')!=='/docs/files/projects/'+PROJECT||!/^urn:adsk\.wipemea:fs\.folder:co\.[A-Za-z0-9_-]+$/.test(id)||u.searchParams.has('entityId'))throw Error('Paste the M1 ACC folder link, without a selected document.');
 return id;
}
export function packagePlan(entries,files,revision,types={}){
 if(!Array.isArray(files)||!files.length||files.length>100)throw Error('Choose 1–100 files in one package for this pilot.');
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
 const issues=[];
 let group;
 for(const file of files){
  const n=file.name?.toUpperCase()||'';
  if(names.has(n))throw Error('Duplicate file: '+n);
  names.add(n);
  const m=/^(M1-(102|121|FXX|FYY)-SAP-([A-Z0-9]{3})-(22|32|42|05)-[A-Z0-9]{5}-[A-Z0-9]{3}-[A-Z0-9]{2}-\d{6})(?:-(R\d{2}))?(\.(?:RVT|NWC|NWD|IFC|DWFX|DWG|PDF|XLSX|DOCX|PPTX|JPEG))$/.exec(n);
  if(!m)throw Error('Check the M1 document number and file type: '+n);
  const [,,parcel,asset,stage,rev,ext]=m,number=packageKey(n);
  if(rev&&rev!==revision)throw Error('Revision differs from '+revision+' on '+n);
  const hits=byNumber.get(number)||[];
  if(hits.length!==1)throw Error(number+(hits.length?' is repeated in the MIDP.':' is missing from the MIDP.'));
  const row=hits[0],codes=assetCodes(row.scopeId);
  if(!row.scopeId||!routes[row.discipline]||!codes.latest||codes.latest!==asset)throw Error('Confirm the asset and discipline routing for '+number+' before the pilot.');
  const area=row.scopeId.split('-')[0];
  if(({Island:'102',Mainland:'121',Subsea:'FYY'})[area]!==parcel)throw Error('Verify the parcel for '+number);
  const key=[row.scopeId,stage,row.discipline].join('/');
  if(group&&group.key!==key)throw Error('Separate the files by asset, stage and discipline. The pilot accepts one package.');
  group={key,asset,parcel,stage,area,scopeId:row.scopeId,discipline:row.discipline,codes};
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
  if(missing.length)issues.push(d.number+' missing '+missing.join(', '));
  if(!d.formats.length)issues.push(d.number+' has no confirmed MIDP formats.');
  else if(d.included.some(f=>!d.formats.includes(f)))issues.push(d.number+' has an unexpected format.');
 }
 const {codes,stage,area,scopeId,discipline,asset}=group;
 const root='4.1_Issued_For_Review',tree=reviewFolders.tree[root];
 const folder=Object.keys(tree).find(k=>k.includes('_RIBA_'+stages[stage]));
 const branch=Object.keys(tree[folder]||{}).find(k=>k.endsWith('_'+routes[discipline]));
 if(!branch)throw Error('The M1 folder guide has no confirmed discipline path for this stage.');
 const external=scopeId.includes('-EW-');
 const aliases=external?[area]:[codes.contract,scopeId.split('-').at(-1),asset].filter(Boolean);
 const paths=[root,'4.2_Approved_Review'].map((side,i)=>{
  const twin=k=>i?k.replace(/^4\.1/,'4.2'):k;
  const parent=Object.keys(reviewFolders.tree[side][twin(folder)]?.[twin(branch)]||{});
  const route=aliases.map(a=>parent.find(k=>eq(k,a)||k.toUpperCase().startsWith(a.toUpperCase()+'_'))).find(Boolean)||(external?area:asset);
  return ['4.0_Review',side,twin(folder),twin(branch),route,revision];
 });
 return {...group,aliases,paths,revision,issues,documents:[...numbers.values()],suggested:'RIBA '+stages[stage]+' · '+codes.label+' · '+discipline+' · '+revision};
}
export function reviewPayload(job){
 const options=job.workflow.copyFilesOptions;
 const result={name:job.name,workflowId:job.workflow.id,notes:job.notes,fileVersions:job.files.map(f=>({urn:f.version}))};
 if(options?.enabled){
  const targets=[...new Set(job.files.map(f=>f.target||job.target))];
  if(targets.length!==1)throw Error('Choose a workflow with automatic copying off for a mixed package.');
  if(options.allowOverride)result.workflowOptions={copyFilesOptions:{folderUrn:targets[0]}};
  else if(options.folderUrn!==targets[0])throw Error('This workflow is locked to a different approved folder.');
 }
 return result;
}
export function approvalResult(job,review,versions){
 if(review.status!=='CLOSED'||review.archived||!review.approvedAt)return 'hold';
 if(versions.length!==job.files.length||!job.files.every(f=>versions.some(v=>v.urn===f.version)))return 'hold';
 if(versions.some(v=>v.approveStatus?.value==='REJECTED'))return 'returned';
 return versions.every(v=>v.approveStatus?.value==='APPROVED')?'approved':'hold';
}
