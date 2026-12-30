import {ReviewAPS,accLink} from './review-pilot-aps.mjs';
import {unlistedGuide,isFederation} from './review-pilot-core.mjs';
import {isBinderPdf} from './review-file-checks.mjs';
import {verifiedRevision} from './review-utilities.mjs';
import {sourceFolder,packagePlan,reviewPayload,approvalResult,eq,fileChecks,isRfiWorkflow,rfiPlan,packageKey} from './review-pilot-core.mjs';
import {OperationsStore,body,MAX_FILE,CHUNK} from './operations.mjs';
import {tidpSnapshot} from './tidp-sync.mjs';
import {digest} from './editor-auth.mjs';
import {progressMailConfigured,graphMail} from './progress-requests.mjs';
import {PROJECT} from './operations-aps.mjs';
import {sendSenderUpdate,updateSender,trackOpenReview,senderMailEnabled} from './review-updates.mjs';
import {reviewDetails,workflowChoice} from './review-routing.mjs';
import {dasRoute,canDirect} from './review-direct.mjs';
import {trackApproval} from './review-alerts.mjs';
import {invite} from './review-invitations.mjs';
const LEGACY_KEY='review-pilot-v1',json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
const HISTORY='reviewPilotHistory';
const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const api=(env,write=false)=>new ReviewAPS(env,write);
function savedDetails(j){
 const fields=j.reviewFields;
 if(fields)return {...fields,description:j.notes};
 // Reviews created before numbered stages used the company as the first token.
 return {company:j.name?.split('_')[0],description:j.notes};
}
// Read-only summary for the package sender. Never return transfer state or storage credentials.
function recap(j){
 const route=i=>j.routes?.[i]?.actual?.join(' › ');
 return {...savedDetails(j),revision:j.plan?.revision,utility:j.plan?.utility,
  asset:j.plan?.asset,stage:j.plan?.stage,discipline:j.plan?.discipline,
  name:j.name,workflow:j.workflow.name,source:route(0),target:route(1),
  files:j.files.map(f=>({name:f.name,type:f.type,staged:!!f.version,descriptionStatus:f.descriptionStatus})),
  warnings:(j.plan?.warnings||[]).map(({name,issue,fix})=>({name,issue,fix})),
  rfi:!!j.plan?.rfi,checkedAt:j.checkedAt,reviewNumber:j.number,updates:j.updates||[],needsInitiator:!!j.needsInitiator};
}
function visible(j){
 if(!j)return null;
 return {state:j.state,invitation:j.invitation,name:j.name,recap:recap(j),manager:j.recipients,workflow:j.workflow.name,number:j.number,message:j.message,notifications:j.notifications,files:j.files.map(f=>({name:f.name,staged:!!f.version})),source:j.source&&accLink(j.source),target:j.target&&accLink(j.target),review:j.reviewId&&'https://acc.autodesk.eu/docs/reviews/projects/'+PROJECT+'/reviews/'+encodeURIComponent(j.reviewId)};
}
// Compare document numbers across revisions and file formats. An overlap is
// advisory and belongs to the same signed confirmation as other warnings.
export function checkOverlap(files,reviews){
 const ids=new Set(files.filter(f=>!isBinderPdf(f.name)).map(f=>packageKey(f.name)));
 const warnings=[];
 for(const r of reviews){
  if(r.status!=='OPEN'||r.archived)continue;
  const numbers=[...new Set((r.files||[]).map(f=>packageKey(f.name)).filter(n=>ids.has(n)))].sort();
  if(!numbers.length)continue;
  warnings.push({rule:'open-review',reviewId:r.autodeskId,reviewNumber:String(r.id),numbers,
   name:'Review #'+r.id+(r.name?' · '+r.name:''),
   issue:numbers.length+(numbers.length===1?' deliverable also appears':' deliverables also appear')+' in open review #'+r.id+'.',
   fix:'Remove the overlapping files or confirm that you intend to start another review. The existing review will stay open.'});
 }
 return warnings.sort((a,b)=>a.reviewNumber.localeCompare(b.reviewNumber,'en',{numeric:true}));
}
async function verifyOpen(env,files){
 const data=env.readProject?await env.readProject('snapshot'):await(await env.BUCKET.get('m1/shared-snapshot-v2.json'))?.json();
 if(!data?.current?.reviews?.length)throw Error('Refresh ARX reviews before submitting.');
 const hits=checkOverlap(files,data.current.reviews);
 // Check only overlapping M1 reviews against ACC. A delayed snapshot must not
 // flag a review that has already closed or been voided.
 const reader=api(env);
 const warnings=[];
 for(let i=0;i<hits.length;i+=4){
  const active=await Promise.all(hits.slice(i,i+4).map(async hit=>{
   if(!hit.reviewId)return hit;
   const live=await reader.review(hit.reviewId).catch(()=>null);
   if(live?.id===hit.reviewId&&String(live.sequenceId)===hit.reviewNumber&&
      (isVoid(live)||live.status==='CLOSED'||live.archived))return null;
   return hit;
  }));
  warnings.push(...active.filter(Boolean));
 }
 return {warnings,checkedAt:data.current.reportAt};
}
function addOpenWarnings(plan,result){
 plan.warnings.push(...result.warnings);
 return result.checkedAt;
}
export async function prepare(env,a,p,preview=null,actor=null,editing=null,freshId=null){
 const folder=p.link?sourceFolder(p.link):null;
 // Preview the sender's folder access. Only workflow definitions and the DC directory are read centrally.
 const catalog=actor?api(env):a;
 const rfi=p.rfi===true;
 const reader=preview?preview.reader:a;
 const [active,sourceInfo,snapshot]=await Promise.all([
  catalog.workflows(),folder?reader.sourceInfo(folder):{},
  rfi?null:env.readProject?env.readProject('midp'):tidpSnapshot(env)
 ]);
 if(rfi&&!active.some(isRfiWorkflow))throw Error('There is no active RFI workflow in M1.');
 if(sourceInfo.approved)throw Error('This link is in 4.2 Approved Review. Paste the 4.1 revision or file-type folder link.');
 const sourceParents=new Map();
 let files=folder?await reader.inputs(folder,rfi,sourceParents,sourceInfo.reviewRoot):p.files?.map(({name,size})=>{
  if(typeof name!=='string'||!Number.isSafeInteger(size)||size<=0||size>MAX_FILE)throw Error('Use files up to 512 MB each.');
  return {name,size};
 });
 // Never silently add neighbouring files from a shared 4.1 folder to an edited package.
 if(editing&&folder===stagedFolder(editing)&&p.useWholeFolder!==true){
  const selected=p.selectedFiles;
  if(!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length)throw Error('Select the files to include from 4.1.');
  files=selected.map(name=>{
   const saved=editing.files.find(f=>f.name===name);
   const match=saved&&files.find(f=>f.name===name&&f.sourceFolder===saved.source&&f.sourceVersion===saved.version);
   if(!match)throw Error('A selected file changed or is missing in 4.1. Check the folder and select the current files again.');
   return match;
  });
 }
 // A folder selection can only narrow the sender's freshly read ACC contents.
 if(folder&&p.sourceVersions!==undefined){
  const keep=p.sourceVersions;
  if(!Array.isArray(keep)||!keep.length||keep.length>100||new Set(keep).size!==keep.length)throw Error('Choose 1–100 different ACC files.');
  const options=new Map(files.map(f=>[f.sourceVersion,f]));
  files=keep.map(id=>{
   if(typeof id!=='string'||!options.has(id))throw Error('A selected ACC file changed. Restore the folder selection and check again.');
   return options.get(id);
  });
 }
 if(!files?.length||(!folder&&files.length>100))throw Error(folder?'No files found in this ACC folder or its subfolders.':'Select 1–100 files.');
 const listed=folder?files.map(({name,sourceVersion,sourcePath})=>({name,sourceVersion,sourcePath})):undefined;
 if(files.length>100)return {blocked:true,listed,reason:'Found '+files.length+' files. Remove files to keep up to 100 for one package or link a smaller folder.'};

 if(!rfi&&!snapshot?.entries?.length)throw Error('Refresh the MIDP before submitting.');
 const checks=rfi?[]:fileChecks(snapshot.entries,files);
 if(checks.some(c=>c.issue==='Duplicate file format'))return {blocked:true,listed,checks,reason:'Keep one file per document and format, then check again.'};
 const voided=editing?.previousState==='voided'?{reviewId:editing.reviewId,number:editing.number}:editing?.voided;
 let plan,checkedAt,generatedName,selection;
 try{
  const revision=p.revision||sourceInfo.revision;
  if(!rfi&&files.length&&(p.chooseRoute===true||checks.every(c=>c.issue==='Not in the MIDP'||isFederation(c.number))&&!p.destination)){
   const guide=unlistedGuide(snapshot.entries,files,p.chooseRoute===true);
   guide.needsRevision=!revision&&!files.some(f=>/-R\d{2}\.[^.]+$/i.test(f.name));
   if(!guide.assets.length||!Object.keys(guide.available).length)throw Error('Check the M1 project folders and the current MIDP.');
   return {listed,checks,guide,needsDestination:true};
  }
  plan=rfi?rfiPlan(files,{...p,revision}):packagePlan(snapshot.entries,files,revision,p.types,p.destination,checks,p.utility,p.correctRoute===true);
  const {name,description:notes,discipline,descriptionChoices,otherDescription}=reviewDetails(plan,p,sourceInfo);
  const reviewFields={company:p.company,descriptionChoices,otherDescription,...(rfi?{rfiParcel:p.rfiParcel}:{})};
  generatedName=name;
  const choice=workflowChoice(active,plan,p,discipline);
  selection={options:choice.options,suggested:choice.suggested,selected:choice.id||null};
  if(!choice.id)return {blocked:true,listed,checks,name,routeWarnings:plan.warnings,...selection,reason:choice.invalid?'That workflow is no longer available for this package. Choose another workflow.':choice.options.length?'Choose the approval workflow for this package.':'No suitable active approval workflow is available for this company.'};
  const workflow=await catalog.workflow(choice.id);
  if(isRfiWorkflow(workflow)!==rfi||!active.some(w=>w.id===choice.id&&w.name===workflow.name))throw Error('ACC workflow changed. Check again.');
  const types=[...new Set(files.map(f=>f.type).filter(Boolean))];
  if(workflow.copyFilesOptions.enabled&&types.length>1)plan.sortByDC=true;
  if(preview){
   try{checkedAt=rfi?null:addOpenWarnings(plan,await verifyOpen(env,files));}catch(e){plan.issues.push(e.message)}
   return {
    name,checks,checkedAt,plan,...selection,
    workflow:{name:workflow.name,steps:workflow.steps.map(s=>({name:s.name})),copyFilesOptions:{enabled:workflow.copyFilesOptions.enabled}},
    files:files.map(f=>({name:f.name,size:f.size,type:f.type,sourceVersion:f.sourceVersion?.split('version=').pop()})),
    routes:plan.paths.map(actual=>({actual,types:Object.fromEntries(types.map(name=>[name,{name}]))}))
   };
  }
 const [routes,candidates]=await Promise.all([
  Promise.all(plan.paths.map(path=>a.route(path,plan.aliases))),
  catalog.managers(),
  rfi?null:verifyOpen(env,files).then(result=>{checkedAt=addOpenWarnings(plan,result)},e=>{plan.issues.push(e.message)})
 ]);
 const [source,target]=routes;
 // Confirm the revision by ACC ID, whether the link is above or below it.
 function underRevision(id){
  if(!source.id)return false;
  if(folder===source.id||sourceInfo.ancestorIds?.includes(source.id))return true;
  for(let parent=id;parent;parent=sourceParents.get(parent))if(parent===source.id)return true;
  return false;
 }
 if(folder&&folder===target.id)throw Error('Approved files cannot be the submission source.');
 if(plan.sortByDC){
  const options=workflow.copyFilesOptions;
  if(!options.allowOverride&&(!target.id||options.folderUrn!==target.id))plan.issues.push('This workflow has a fixed destination outside the approved revision folder. Ask Document Control to check the target.');
  if(target.id){
   const root=await a.contents(target.id);
   if(files.some(f=>root.some(row=>eq(row.name,f.name))))plan.issues.push('A file with the same name already exists in the 4.2 revision folder. Check the revision.');
  }
 }
 const inspections=await Promise.all(routes.map(r=>Promise.all(types.map(async type=>{
  const dest=await a.typeFolder(r.id,type);
  return {type,dest,contents:dest?await a.contents(dest.id):[]};
 }))));
 // Apply the read results in the original order to keep the preview signature stable.
 const existing41=[];
 for(const [i,r] of routes.entries()){
  r.types={};
  for(const {type,dest,contents} of inspections[i]){
   r.types[type]=dest||{name:type};
   if(!plan.sortByDC&&i===1&&workflow.copyFilesOptions.enabled&&!workflow.copyFilesOptions.allowOverride&&workflow.copyFilesOptions.folderUrn!==dest?.id)plan.issues.push('Workflow copies to a different fixed folder. Choose a workflow with a selectable destination.');
   for(const f of files.filter(f=>f.type===type)){
    if(i===0&&f.sourceId&&dest&&f.sourceFolder===dest.id)f.inPlace=true;
    if(i===0&&sourceInfo.inReview&&!f.inPlace&&!underRevision(f.sourceFolder))throw Error('The 4.1 folder for '+f.name+' differs from its destination. '+(plan.utility?'Use '+source.actual.slice(3).concat(type).join(' › ')+'.':'Check the asset, revision and '+type+' folder before submitting.'));
    if(dest&&i===1&&dest.id===f.sourceFolder)throw Error('Approved files cannot be the submission source.');
    const collision=contents.find(row=>eq(row.name,f.name)&&(!f.sourceId||row.id!==f.sourceId||i===1));
    if(collision){
     if(i)plan.issues.push(f.name+' already exists in 4.2. Check the revision.');
     else existing41.push({name:collision.name,sourceVersion:collision.version});
    }
   }
  }
 }

 // A matching filename is not proof of matching content. Offer a separate
 // preview of the exact ACC versions only after the sender chooses them.
 const reuse41=!folder&&!editing&&source.id&&existing41.length===files.length&&
  existing41.every(f=>f.sourceVersion)&&new Set(existing41.map(f=>f.sourceVersion)).size===files.length;
 if(reuse41)plan.issues.push('All selected filenames already exist in 4.1. Check the ACC versions below or choose a new revision for changed files.');
 else for(const f of existing41)plan.issues.push(f.name+' already exists in 4.1. Use the 4.1 folder link for the existing version or check the revision.');
 const recipients=candidates.map(({options})=>{
  const match=options.length===1?options[0]:null;
  if(!match)plan.issues.push('Check the DC specialist assignment in M1.');
  return match?.email||'';
 });
 if(new Set(recipients).size!==2)plan.issues.push('The DC specialist email contacts must be distinct.');
 const summary={name,notes,reviewFields,files,folder,workflow,plan,routes,recipients,actor:actor?.id||null};
 if(reuse41)summary.reuse41={link:accLink(source.id),files:existing41};
 if(editing)summary.editId=editing.editId;
 if(freshId)summary.freshId=freshId;
 if(voided)summary.voided=voided;
 return {...summary,checks,checkedAt,...selection,signature:await digest(canonical(summary))};
 }catch(e){return {blocked:true,listed,checks,name:generatedName,...selection,destinations:e.destinations,utilities:e.utilities,reason:e.message};}
}
function actionLock(store,j){
 if(!store.claim(j.id,j.state,'busy'))throw Error('This package is already processing.');
}
// The service account can move only confirmed files to their verified 4.1 type folders.
export async function verifyTransfers(service,j,files){
 const path=j.routes?.[0]?.actual;
 if(!verifiedRevision(j.plan,path,0))throw Error('Unverified 4.1 destination.');
 const [member,revision]=await Promise.all([service.activeSender(j.actor,j.email),service.route(path,j.plan.aliases,false)]);
 if(!revision.id||revision.id!==j.source||revision.actual.join('/')!==j.routes[0].actual.join('/'))throw Error('The 4.1 revision folder changed. Check the package again.');
 const permissions=new Map(),destinations=new Map();
 async function requireAccess(id,actions,where){
  if(!permissions.has(id))permissions.set(id,service.folderActions(id,member));
  const rights=await permissions.get(id);
  if(!actions.every(action=>rights.has(action)))throw Error('ACC could not verify '+(where==='4.1'?'view, download and upload access in 4.1':'read access to the source folder')+'. Ask the project administrator to check the folder permissions.');
 }
 for(const f of files){
  if(!f.source||!j.routes[0].types[f.type])throw Error('Unverified 4.1 destination.');
  if(f.sourceId&&(!f.sourceVersion||!f.sourceFolder))throw Error('Unverified ACC source.');
  destinations.set(f.type,null);
 }
 const results=await Promise.all([...destinations.keys()].map(async type=>[type,await service.typeFolder(revision.id,type,false)]));
 for(const [type,folder] of results)destinations.set(type,folder);
 for(const f of files)if(destinations.get(f.type)?.id!==f.source)throw Error('The 4.1 file-type folder changed. Preview again.');
 for(const f of files){
  await Promise.all([f.sourceId?requireAccess(f.sourceFolder,['VIEW'],'source'):null,requireAccess(f.source,['VIEW','DOWNLOAD','PUBLISH'],'4.1')]);
 }
}
export async function stageFile(a,j,f,writer=a){
 if(!f.sourceId||!f.sourceVersion||!f.sourceFolder)throw Error('The ACC source changed. Check the package.');
 const current=await (a.sourceContents||a.contents).call(a,f.sourceFolder);
 if(!current.some(item=>item.id===f.sourceId&&item.version===f.sourceVersion&&item.name===f.name))throw Error('The ACC source changed. Check the package.');
 if(f.sourceFolder===f.source)return {version:f.sourceVersion,item:f.sourceId};
 return writer.copy(f.source,f.sourceVersion,f.name);
}
// packagePlan populates title only for a unique MIDP number. Never use the
// review description, a suggested match, or a client-provided title here.
export function stagedTitle(plan,name){
 if(plan?.rfi)return '';
 const number=packageKey(name);
 const matches=plan?.documents?.filter(d=>d.number===number)||[];
 const title=matches.length===1&&matches[0].title;
 return typeof title==='string'&&!/^(?:\s*[-–—]+\s*|\s*)$/.test(title)?title.trim():'';
}
async function describeFile(j,f,writer,env,verified=false){
 const title=stagedTitle(j.plan,f.name);
 if(!title){f.descriptionStatus='skipped';return}
 try{
  if(!verifiedRevision(j.plan,j.routes?.[0]?.actual,0)||!f.source||f.source===f.target||
     !j.routes[0].types[f.type]||f.sourceId&&f.sourceFolder!==f.source&&f.item===f.sourceId)
   throw Error('Unverified destination');
  // An item already in 4.1 did not need a transfer. Check its permissions before a metadata write.
  if(!verified&&j.actor&&f.sourceId&&f.sourceFolder===f.source){
   writer=api(env,true);
   await verifyTransfers(writer,j,[f]);
  }
  await writer.describeStaged(f,title);
  f.descriptionStatus='verified';
 }catch{
  // Keep the confirmed upload receipt even when ACC refuses the metadata change.
  f.descriptionStatus='unconfirmed';
 }
}
// A batch only advances the server's signed manifest. Preserve the receipt
// for each ACC write and re-read the sender's source version before each copy.
export async function stageLinked(a,j,request,env,save,writer=j.actor?api(env,true):a){
 const params=new URL(request.url).searchParams;
 const start=j.files.findIndex(f=>!f.version);
 const batch=params.get('batch')==='1';
 if(start<0||batch&&params.get('index')!==String(start))throw Error('Package progress changed. Refresh before continuing.');
 const files=j.files.slice(start,start+(batch?4:1));
 if(files.some(f=>!f.sourceId||f.version))throw Error('Check the selected ACC files.');
 const transfers=files.filter(f=>f.sourceFolder!==f.source);
 const writes=files.filter(f=>f.sourceFolder!==f.source||stagedTitle(j.plan,f.name));
 let verified=false;
 if(j.actor&&writes.length){
  try{await verifyTransfers(writer,j,writes);verified=true}
  catch(e){
   // In-place files can still be reviewed with read-only metadata.
   if(writes.length===transfers.length)throw e;
   if(transfers.length)await verifyTransfers(writer,j,transfers);
  }
 }
 for(const file of files){
  Object.assign(file,await stageFile(a,j,file,writer));
  save();
  await describeFile(j,file,writer,env,verified);
 }
}
async function advance(a,j,p,request,env,save=()=>{}){
 const f=j.files.find(f=>!f.version);
 if(p==='stage'&&f?.sourceId){
  await stageLinked(a,j,request,env,save);
 }
 else if((p==='upload-urls'||p==='upload-finish')&&f&&!f.sourceId){
  const query=new URL(request.url).searchParams;
  if(query.get('index')!==String(j.files.indexOf(f)))throw Error('Upload files in the checked order.');
  const writer=j.actor?api(env,true):a;
  const parts=Math.ceil(f.size/CHUNK);
  if(p==='upload-urls'){
   const first=Number(query.get('first'));
   if(!Number.isSafeInteger(first)||first<1||first>parts||first>(f.issued||0)+1)throw Error('Check the next upload part.');
   if(j.actor)await verifyTransfers(writer,j,[f]);
   if(!f.storage)f.storage=await writer.storage(f.source,f.name);
   const count=Math.min(8,parts-first+1);
   const grant=await writer.directParts(f.storage,first,count,f.uploadKey);
   f.uploadKey=grant.uploadKey;
   f.issued=Math.max(f.issued||0,first+count-1);
   return {urls:grant.urls,chunkSize:CHUNK};
  }
  if(!f.storage||!f.uploadKey||f.issued!==parts)throw Error('Finish uploading this file to Autodesk before saving.');
  if(j.actor)await verifyTransfers(writer,j,[f]);
  await writer.completeDirect(f.storage,f.uploadKey,f.size);
  if(await writer.findFile(f.source,f.name))throw Error('File already present in 4.1. No overwrite attempted.');
  Object.assign(f,await writer.committed(await writer.commit(f.source,f.name,f.storage)));
  delete f.storage;delete f.uploadKey;delete f.issued;
  save();
  await describeFile(j,f,writer,env);
 }else if(p==='submit'&&!f){
  if(!j.plan.rfi){
   const [snapshot,current]=await Promise.all([env.readProject?env.readProject('midp'):tidpSnapshot(env),verifyOpen(env,j.files)]);
   const plan=packagePlan(snapshot.entries,j.files.map(f=>({...f})),j.plan.revision,Object.fromEntries(j.plan.documents.map(d=>[d.number,d.type])),j.plan.key,undefined,j.plan.utility,j.plan.correctRoute===true);
   const accepted=j.plan.warnings||[];
   const other=accepted.filter(w=>w.rule!=='open-review');
   // A previously acknowledged review can close during upload. A new overlap
   // or a changed document set still needs the sender's confirmation.
   const changed=current.warnings.some(w=>!accepted.some(old=>old.rule==='open-review'&&old.reviewId===w.reviewId&&
    old.reviewNumber===w.reviewNumber&&w.numbers.every(n=>old.numbers.includes(n))));
   if(changed||plan.issues.length||plan.key!==j.plan.key||plan.utility!==j.plan.utility||canonical(plan.documents)!==canonical(j.plan.documents)||canonical(plan.warnings)!==canonical(other)||
      (accepted.length&&j.warningAcceptance?.signature!==j.signature))throw Error('The MIDP or warnings changed. Recheck the package.');
  }
  const catalog=j.actor?api(env):a;
  const [workflow]=await Promise.all([catalog.workflow(j.workflow.id),j.actor?catalog.activeSender(j.actor,j.email):null]);
  if(canonical(workflow)!==canonical(j.workflow))throw Error('The workflow changed after preview.');
  if(j.plan.sortByDC){
   const path=j.routes[1].actual;
   const dest=await a.route(path,j.plan.aliases,false);
   if(!dest.id||dest.id!==j.target||dest.actual.join('/')!==path.join('/'))throw Error('The approved revision folder changed.');
   const root=await a.contents(dest.id);
   if(j.files.some(f=>root.some(x=>eq(x.name,f.name))))throw Error('A file already exists in the approved revision folder. Check 4.2.');
  }
  const ids=new Set(j.files.flatMap(f=>[f.source,f.target]));
  const folders=new Map(await Promise.all([...ids].map(async id=>[id,await a.contents(id)])));
  for(const file of j.files){
   const current=folders.get(file.source),targets=folders.get(file.target);
   if(!current.some(r=>r.version===file.version&&eq(r.name,file.name))||targets.some(r=>eq(r.name,file.name)))throw Error('Destination or file version changed after preview.');
  }
  // Team reviews require a separate personal Autodesk confirmation after staging.
  // Never post a team review using the service account.
  if(j.actor){
   j.state='awaitingACC';
   j.message='Files ready in 4.1. Open ACC to start your review, then link the review number here.';
   return;
  }
  const r=await a.createReview(reviewPayload(j));
  if(!r.id)throw Error('Review ID missing. Verify the review in ACC.');
  j.reviewId=r.id;j.number=r.sequenceId;j.state='review';j.message='Awaiting the final decision in ACC.';
  await invite(env,j,r);
 }else throw Error('Complete each file before starting the review.');
}
// Give the workflow one polling interval to finish. If ACC hasn't copied a file,
// verify the actual project tree and the approved version before writing to 4.2.
async function fillMissingCopies(j,a,r,missing,save){
 const approvedAt=Date.parse(r.finishedAt||r.approvedAt);
 j.waitStarted??=Number.isFinite(approvedAt)&&approvedAt<=Date.now()?approvedAt:Date.now();
 if(Date.now()-j.waitStarted<120000)return;
 const route=j.routes?.[1],path=route?.actual;
 if(!r.id||r.id!==j.reviewId||r.sequenceId!==j.number||r.workflowId!==j.workflow.id||
    !verifiedRevision(j.plan,path,1)||
    new Set(j.files.map(f=>f.target)).size!==1)throw Error('Review or approved destination could not be confirmed.');
 const dest=await a.route(path,j.plan.aliases,false);
 if(!dest.id||dest.id!==j.target||dest.actual.join('/')!==path.join('/'))throw Error('The approved revision folder changed.');
 const first=missing[0];
 const type=await a.typeFolder(dest.id,first.type,false);
 if(!type?.id||!first.target||type.id!==first.target||!j.files.every(f=>f.type===first.type&&f.source===first.source))throw Error('The approved file-type folder changed.');
 const source=await a.contents(first.source);
 for(const f of missing.slice(0,5)){
  if(f.copied)continue;
  if(!source.some(x=>x.version===f.version&&eq(x.name,f.name)))throw Error('The 4.1 version changed. Check the approved version in ACC.');
  // copy() checks for a name conflict immediately before creating an item.
  const result=await a.copy(type.id,f.version,f.name);
  if(!result?.version)throw Error('ACC did not return a destination version.');
  f.copied=result.version;save();
 }
}
// ACC places a mixed workflow's copies in the revision folder. Only the review's
// receipt IDs may be filed, even if that folder also contains unrelated packages.
async function sortApproved(j,a,grouped,receipts,missing){
 const path=j.routes?.[1]?.actual;
 if(!verifiedRevision(j.plan,path,1))
  throw Error('The 4.2 revision path cannot be verified.');
 const revision=await a.route(path,j.plan.aliases,false);
 if(!revision.id||revision.id!==j.target||revision.actual.join('/')!==path.join('/'))
  throw Error('The approved revision folder changed. Check 4.2.');
 const root=await a.contents(revision.id),moves=[];
 for(const f of missing){
  const receipt=receipts.get(f.version);
  if(!receipt)continue;
  if(j.files.some(other=>other.version===receipt))throw Error('The receipt points to an original review file.');
  const names=root.filter(x=>eq(x.name,f.name));
  if(!names.length)continue;
  const folders=root.filter(x=>x.type==='folders'&&(eq(x.name,f.type)||eq(x.name+'s',f.type)));
  if(!j.routes[1].types?.[f.type]||folders.length!==1||folders[0].id!==f.target||f.target===revision.id)
   throw Error('The 4.2 '+f.type+' folder changed. Check the destination.');
  if(names.length!==1||names[0].version!==receipt||grouped.get(f.target).some(x=>eq(x.name,f.name)))
   throw Error('A different version or duplicate exists in 4.2 for '+f.name+'. No overwrite attempted.');
  moves.push({f,receipt,item:names[0]});
 }
 for(const {f,receipt,item} of moves.slice(0,10)){
  await a.moveApproved(item,revision.id,f.target,receipt,f.name);
 }
}
export async function checkDecision(j,a,save){
 const r=await a.review(j.reviewId);
 if(j.invitation?.state==='pending')await invite(a.env,j,r);
 if(r.status==='OPEN'&&!r.archived){
  if(j.actor&&r.currentStepId){
   const w=j.workflow.steps.some(s=>s.id===r.currentStepId)?j.workflow:await a.call('/construction/reviews/v1/projects/'+PROJECT+'/reviews/'+encodeURIComponent(j.reviewId)+'/workflow');
   trackOpenReview(j,r,w);
  }
  return;
 }
 j.needsInitiator=false;
 if(isVoid(r)){markVoided(j);updateSender(j,'stopped');return;}
 if(r.status!=='CLOSED'||r.archived){j.state='attention';j.message='Review archived or void. No handover.';updateSender(j,'stopped');return;}
 const versions=await a.versions(j.reviewId),decision=approvalResult(j,r,versions);
 if(decision!=='approved'){
  j.state=decision==='returned'?'returned':'attention';updateSender(j,j.state);
  j.message=decision==='returned'?'Package returned. Check individual decisions in ACC.':'Verify the final decision and file versions in ACC.';
  return;
 }
 j.approvalConfirmed=true;
 j.approvedAt=r.approvedAt;
 updateSender(j,'approved');
 const grouped=new Map();
 for(const id of new Set(j.files.map(f=>f.target||j.target)))grouped.set(id,await a.contents(id));
 const native=j.workflow.copyFilesOptions.enabled;
 const receipts=new Map(versions.filter(v=>v.copiedFileVersionUrn).map(v=>[v.urn,v.copiedFileVersionUrn]));
 const expected=f=>f.copied||receipts.get(f.version);
 const matches=f=>(!j.plan?.sortByDC||receipts.has(f.version))&&grouped.get(f.target||j.target).some(x=>x.version&&eq(x.name,f.name)&&(!expected(f)||expected(f)===x.version));
 if(native){
  const missing=j.files.filter(f=>!matches(f));
  j.missingCopies=missing.map(f=>f.name);
  if(missing.length){
   if(j.plan?.sortByDC){
    await sortApproved(j,a,grouped,receipts,missing);
   }else{
    // A receipt proves that a copy was made. Do not recreate removed, superseded or moved files.
    const recorded=missing.filter(expected);
    if(recorded.length){
     const removed=[];
     for(const f of recorded.slice(0,6)){
      const status=await a.copyStatus(expected(f),f.target||j.target,f.name);
      if(status==='removed')removed.push(f.name);
      else if(status!=='present')throw Error('An approved copy was moved or changed. Check its location and version in 4.2.');
     }
     if(removed.length){
      j.state='removed';
      j.message=removed.length===j.files.length?
       'ACC copied all '+removed.length+' approved files to 4.2. They were later removed. No files were recreated.':
       'Approved files were copied and later removed from 4.2. Check the missing files before handover.';
      return;
     }
    }
    const outstanding=missing.filter(f=>!expected(f));
    if(outstanding.length)await fillMissingCopies(j,a,r,outstanding,save);
   }
  }
 }else{
  // Recheck the actual ACC hierarchy before writing approved versions to different folders.
  if(j.routes?.[1]&&j.files.some(f=>!f.copied)){
   const path=j.routes[1].actual;
   if(!verifiedRevision(j.plan,path,1))
    throw Error('The approved revision path cannot be verified.');
   const revision=await a.route(path,j.plan.aliases,false);
   if(!revision.id||revision.id!==j.target||revision.actual.join('/')!==path.join('/'))
    throw Error('The approved revision folder changed. Check 4.2 before handover.');
   for(const type of new Set(j.files.map(f=>f.type))){
    const folder=await a.typeFolder(revision.id,type,false);
    if(!folder?.id||!j.routes[1].types[type]||j.files.some(f=>f.type===type&&f.target!==folder.id))
     throw Error('The '+type+' folder changed. Check 4.2 before handover.');
   }
  }
  if(j.files.some(f=>!f.copied&&grouped.get(f.target||j.target).some(x=>eq(x.name,f.name))))
   throw Error('Destination has changed. Check 4.2 before handover.');
  let copied=0;
  for(const f of j.files){
   if(f.copied)continue;
   if(copied>=5){j.message='Copying approved versions to their type folders.';return;}
   f.copied=(await a.copy(f.target||j.target,f.version,f.name)).version;copied++;save();
  }
 }
 for(const id of grouped.keys())grouped.set(id,await a.contents(id));
 j.missingCopies=j.files.filter(f=>!matches(f)).map(f=>f.name);
 if(j.missingCopies.length){
  j.message='Approved in ACC. '+(j.files.length-j.missingCopies.length)+' of '+j.files.length+' files verified in 4.2. Automatic checks continue.';
  return;
 }
 j.state='approved';j.message='Approved package verified in 4.2. Ready for Document Control.';updateSender(j,'verified');
 j.notifications=j.recipients.map(email=>({email,status:'pending'}));
}
function dueForCheck(env,j,force=false){
 if(!j||!force&&Date.now()-(j.checked||0)<50000)return false;
 const pending=senderMailEnabled(env)&&j.updates?.some(x=>x.mail==='pending');
 if(force&&j.state==='attention'&&j.plan?.sortByDC&&j.reviewId&&!j.notifications)return true;
 if(!force&&j.state==='approved'&&!progressMailConfigured(env)&&!pending)return false;
 return force&&j.state==='removed'||['review','approved'].includes(j.state)||!!(pending&&['complete','attention','returned','voided'].includes(j.state));
}
export async function pilotTick(env,force=false){
 const store=new OperationsStore(env.SQL);
 if(force)return checkStored(env,store,LEGACY_KEY,true);
 // A new package must not stop approval checks for any sender or archived review.
 const queue=store.sql.exec("SELECT body,state FROM operations WHERE kind IN (?,?) AND state IN ('review','approved','attention','returned','voided','complete') ORDER BY updated ASC",'reviewPilot',HISTORY)
  .toArray().map(r=>({...JSON.parse(r.body),state:r.state})).filter(j=>dueForCheck(env,j))
  .sort((a,b)=>(a.checked||0)-(b.checked||0));
 for(const item of queue.slice(0,12))await checkStored(env,store,item.id);
}
async function checkStored(env,store,id,force=false){
 const j=store.get(id);
 if(!dueForCheck(env,j,force)||!store.claim(id,j.state,'checking'))return;
 j.checked=Date.now();
 const save=()=>store.put({...j,state:'checking'});
 try{
  if(j.state==='review'||j.state==='removed'||(force&&j.state==='attention'&&j.plan?.sortByDC&&j.reviewId&&!j.notifications))await checkDecision(j,api(env,true),save);
  await sendSenderUpdate(env,j,save);
  if(j.state==='approved'){
   if(!progressMailConfigured(env)){j.message='Verified in 4.2. Email pending until the ARX mailbox is connected.';return;}
   for(const n of j.notifications){
    if(n.status!=='pending')continue;
    n.status='sending';save();
    await graphMail(env,'eslam.mansour@arx.ing',n.email,'M1 · Approved for Document Control · '+j.name,
     ['M1 review #'+j.number+' · '+j.name,j.workflow.name,j.files.length+' files verified in 4.2.',accLink(j.target),visible(j).review,'',...j.files.map(f=>f.name)].join('\n'));
    n.status='accepted';save();
   }
   j.state='complete';j.message='4.2 verified. Both notifications accepted by the mail service.';
  }
 }catch(e){
  if(j.plan?.sortByDC&&j.state==='review'&&!j.notifications){
   const temporary=e.status===429||e.status>=500||['TimeoutError','AbortError','TypeError'].includes(e.name);
   j.state=temporary?'review':'attention';
   j.message=e.message+(temporary?' Automatic checks continue.':' Check ACC, then use Sort now.');
  }else{j.state='attention';j.message=e.message+' Check ACC and the mail log before retrying.';}
 }
 finally{
  store.put(j);
  if(j.approvalConfirmed)trackApproval(store.sql,j);
 }
}

export async function pilotRoute(app,request,owner){
 const url=new URL(request.url),path=url.pathname,env=app.env;
 if(path!=='/admin/review-pilot'&&!path.startsWith('/api/review-pilot/'))return null;
 if(!owner)return path.startsWith('/admin/')?Response.redirect(url.origin+'/admin/login?pilot=1',303):json({error:'Sign in as the M1 owner.'},403);
 if(path==='/admin/review-pilot')return new Response(app.templates.reviewPilotHtml,{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' https://*.amazonaws.com; frame-ancestors 'none'; base-uri 'none'"}});
 return packageRoute(env,request);
}
// Only server-derived, previewed paths are eligible for folder creation.
export async function ensureReviewFolders(service,plan,index,expected){
 const path=expected.actual;
 const side=['4.1_Issued_For_Review','4.2_Approved_Review'][index];
 if(!side||!verifiedRevision(plan,path,index)||
    path.some((name,i)=>!name||!eq(name,plan.paths[index][i])&&!(i===4&&plan.aliases.some(a=>eq(a,name)||name.toUpperCase().startsWith(a.toUpperCase()+'_'))))||
    expected.missing.length>path.length-2||expected.missing.some((name,i)=>path[path.length-expected.missing.length+i]!==name))
  throw Error('Unverified M1 review folder. Check the package again.');
 const types=Object.entries(expected.types);
 for(const [type,entry] of types){
  if(!(plan.rfi?type==='Attachments':plan.documents.some(d=>d.type===type))||
     (!entry.id&&entry.name!==type))throw Error('Unverified file-type folder.');
 }
 const r=await service.route(path,plan.aliases,expected.missing.length>0,expected);
 if(!r.id||r.actual.join('/')!==path.join('/')||expected.id&&expected.id!==r.id)throw Error('The ACC revision folder changed. Check the package again.');
 const result={id:r.id,types:{}};
 for(const [type,entry] of types){
  const dest=await service.typeFolder(r.id,type,!entry.id);
  if(!dest?.id||entry.id&&dest.id!==entry.id||!eq(dest.name,entry.name))throw Error('The '+type+' folder changed. Check the package again.');
  result.types[type]=dest.id;
 }
 return result;
}
// Release a failed slot only if there is no pending upload or potentially live review.
function verifiedCopy(j){
 return j?.state==='attention'&&!j.reviewId&&j.transferCheck?.phase==='verified'&&
  j.transferCheck.verified===j.files.length&&j.files.length>0&&j.files.every(f=>f.source&&f.source===j.files[0].source);
}
// Old confirmed 403s and newly prepared packages use the same handoff.
function awaitingACC(j){
 return (j?.state==='awaitingACC'||(j?.state==='attention'&&j.failure==='reviewDenied'))&&
  !j.reviewId&&j.actor&&j.source&&j.files.length>0&&j.files.every(f=>f.source&&f.target&&f.version&&!f.storage);
}
// Verify a review started directly by the sender in ACC.
// Only link a new review by this same member, for the exact staged versions.
export async function findNativeReview(a,j,number){
 if(!Number.isSafeInteger(number)||number<1)throw Error('Enter the ACC review number.');
 const rows=await a.list('/reviews?filter%5BsequenceId%5D='+number);
 const matches=rows.filter(r=>r.sequenceId===number);
 if(matches.length!==1)throw Error('ACC could not find that review number in M1.');
 const r=await a.review(matches[0].id);
 if(!r.id||r.id!==matches[0].id||r.sequenceId!==number||r.archived||
    !['OPEN','CLOSED'].includes(r.status)||r.createdBy?.autodeskId!==j.actor||
    r.workflowId!==j.workflow.id||r.name!==j.name||!(Date.parse(r.createdAt)>=j.created))
  throw Error('Check the review number, sender, name and workflow against this package.');
 const versions=await a.versions(r.id);
 const actual=new Set(versions.map(v=>v.urn));
 if(versions.length!==j.files.length||actual.size!==j.files.length||!j.files.every(f=>actual.has(f.version)))
  throw Error('The review must contain exactly the same 4.1 file versions as the checked package.');
 const config=await a.call('/construction/reviews/v1/projects/'+PROJECT+'/reviews/'+encodeURIComponent(r.id)+'/workflow');
 if(config.copyFilesOptions?.enabled!==j.workflow.copyFilesOptions.enabled||
    (config.copyFilesOptions.enabled&&(j.plan?.sortByDC?j.target!==config.copyFilesOptions.folderUrn:!j.files.every(f=>f.target===config.copyFilesOptions.folderUrn))))
  throw Error('The approved folder differs from the checked 4.2 destination. Check the review in ACC.');
 return r;
}
function unstarted(j){
 if(verifiedCopy(j))return true;
 return j?.state==='attention'&&!j.reviewId&&!j.transferCheck&&!j.files.some(f=>f.version||f.storage)&&
  (j.failure==='folders'||j.failure==='stageDenied'||(!j.source&&!j.target&&j.message?.includes('(403)')));
}
const stagedFolder=j=>j.files.every(f=>f.source===j.files[0].source)?j.files[0].source:j.source;
const isVoid=r=>['VOID','VOIDED'].includes(r.status);
function markVoided(j){
 j.state='voided';
 j.needsInitiator=false;
 j.message='Review #'+j.number+' was voided. Files remain in 4.1. Nothing was handed over to 4.2.';
}
const legacyStop=j=>j?.state==='attention'&&j.reviewId&&j.message==='Review archived or void. No handover.';
async function confirmedVoid(j,reader){
 const r=await reader.review(j.reviewId);
 return r.id===j.reviewId&&r.sequenceId===j.number&&isVoid(r);
}
async function jobView(j,actor,env){
 if(actor&&j?.actor===actor.id&&legacyStop(j)){
  try{if(await confirmedVoid(j,api(env)))markVoided(j)}
  catch{j.message='Could not verify the review status. Use Check ACC before creating a new draft.'}
 }
 const view=visible(j);
 if(j&&hasApproval(j)){view.approved=true;view.missing=j.missingCopies}
 if(j?.plan?.sortByDC&&j.reviewId)view.mixed=true;
 if(actor&&j?.actor===actor.id&&j.state==='voided')view.newDraft=j.created;
 return view;
}
function draftView(j){
 const d=recap(j);
 return {editId:j.editId,...savedDetails(j),revision:d.revision,utility:d.utility,
  asset:d.asset,stage:d.stage,rfi:d.rfi,files:d.files,workflow:j.workflow.name,workflowId:j.workflow.id,
  link:accLink(stagedFolder(j)),review:visible(j).review,number:j.number};
}
function originalPackage(j){
 const {editId,previousState,...original}=j;
 return {...original,state:previousState};
}
function ownsDraft(j,actor,p){
 return !!actor&&j?.actor===actor.id&&j.state==='editing'&&!!j.editId&&p.editId===j.editId;
}
function readyPackage(j,actor){
 if(!actor||j?.actor!==actor.id||!(verifiedCopy(j)||awaitingACC(j)))return;
 const folder=stagedFolder(j);
 return {...savedDetails(j),revision:j.plan.revision,
  ...(j.plan.rfi?{rfi:true,asset:j.plan.asset,stage:j.plan.stage}:{}),
  name:j.name,link:accLink(folder),count:j.files.length,workflow:j.workflow.name,
  native:!!awaitingACC(j),denied:j.failure==='reviewDenied',
  ...(awaitingACC(j)?{attempt:j.created,editable:!j.directUncertain,recap:recap(j),files:j.files.map(f=>f.name),
   approved:j.workflow.copyFilesOptions.enabled?accLink(j.plan.sortByDC?j.target:j.files[0].target):null,
   targetPath:j.workflow.copyFilesOptions.enabled?j.routes[1].actual.concat(j.plan.sortByDC?[]:j.files[0].type).join(' › '):null}:{} )};
}
function submissionKey(store,env,actor){
 if(!actor||env.M1_TEAM_REVIEWS!=='enabled')return LEGACY_KEY;
 // Keep the original sender's in-flight job and outstanding OAuth callback intact.
 if(store.get(LEGACY_KEY)?.actor===actor.id)return LEGACY_KEY;
 return 'review-member-v1:'+encodeURIComponent(actor.id);
}
function reservedJob(store,KEY){
 const job=store.get(KEY);
 return unstarted(job)?null:job;
}
function nextAction(j){
 if(!j?.created||(j.directUncertain&&!j.reviewId)||['busy','checking','fresh'].includes(j.state))return;
 if(j.state==='editing')return {action:'discard',attempt:j.created,editId:j.editId};
 if(j.reviewId)return {action:'next',attempt:j.created};
 if(awaitingACC(j)||['attention','staging'].includes(j.state))return {action:'discard',attempt:j.created};
}
function ownedHistory(store,actor){
 return store.sql.exec("SELECT body,state FROM operations WHERE kind=? AND json_extract(body,'$.actor')=? ORDER BY updated DESC LIMIT 500",HISTORY,actor.id)
  .toArray().map(r=>({...JSON.parse(r.body),state:r.state})).filter(j=>j.actor===actor.id&&j.reviewId).sort((a,b)=>b.created-a.created);
}
function historyItem(j){
 const view=visible(j);
 return {id:j.id,number:j.number,name:j.name,state:j.state,workflow:j.workflow.name,
  review:view.review,source:view.source,target:view.target,message:j.message,created:j.created,invitation:j.invitation,
  mixed:!!j.plan?.sortByDC,approved:hasApproval(j),missing:j.missingCopies,files:j.files.map(f=>f.name)};
}
function hasApproval(j){
 return !!(j.approvalConfirmed||j.updates?.some(u=>u.event==='approved')||j.message?.startsWith('Approved. Waiting for the ACC copy'));
}
function ownsFresh(j,actor,p,env){
 return j?.state==='fresh'&&canDirect(env,actor)&&j.actor===actor.id&&!!j.freshId&&j.freshId===p.freshId;
}
export async function packageRoute(env,request,actor=null){
 const url=new URL(request.url);
 const client=write=>actor?actor.client():api(env,write);
 const action=url.pathname.split('/').at(-1);
 const op=actor&&action==='handoff'?'submit':action;
 if(request.method!=='GET'&&(request.method!=='POST'||request.headers.get('Origin')!==url.origin))return json({error:'Request refused.'},403);
 const store=new OperationsStore(env.SQL);
 try{
  const KEY=submissionKey(store,env,actor);
  const prior=reservedJob(store,KEY);
  if(actor&&prior&&prior.actor!==actor.id){
   if(op==='status')return json({connected:true,account:actor.name,reserved:true});
   return json({error:'This package belongs to another account.'},409);
  }
  if(actor&&['das-start','das-callback'].includes(op)){
   return await dasRoute({request,actor,env,store,key:KEY,awaiting:awaitingACC,reader:api(env),verify:findNativeReview,
    validate:async j=>{
     await verifyTransfers(api(env),j,j.files);
     await advance(client(false),{...j},'submit',request,env);
    }});
  }
  if(request.method==='GET'){
   if(op==='status'){
    const personalPilot=canDirect(env,actor);
    const context={personalPilot,mail:progressMailConfigured(env),senderMail:senderMailEnabled(env),connected:!!actor,account:actor?.name};
    if(actor?.dc)context.dc=true;
    if(personalPilot){
     context.earlier=ownedHistory(store,actor).map(historyItem);
     context.next=nextAction(prior);
    }
    if(prior?.state==='fresh')return json({...context,job:null,freshId:personalPilot?prior.freshId:undefined,reserved:!personalPilot});
    if(actor&&prior?.state==='editing')return json({...context,job:null,draft:draftView(prior)});
    const ready=readyPackage(store.get(KEY),actor);
    if(ready?.native&&canDirect(env,actor)){
     ready.direct=!prior.directUncertain;ready.directMessage=prior.directMessage;
     ready.directNumber=prior.directNumber;
    }
    return json({...context,job:ready?.native?null:await jobView(prior,actor,env),ready});
   }
   if(op==='workflows')return json((await api(env).workflows()).filter(w=>w.status==='ACTIVE'&&!/_REVIEW_MIXED$/i.test(w.name)).map(w=>({id:w.id,name:w.name,rfi:isRfiWorkflow(w)})));
   if(op==='members')return json(await api(env).managers());
   return json({error:'Unknown operation.'},404);
  }
  if(op==='new-package'||op==='check-previous'){
   if(!canDirect(env,actor))return json({error:'Sign in as the package sender.'},403);
   const p=JSON.parse(new TextDecoder().decode(await body(request,1024)));
   if(op==='check-previous'){
    const record=ownedHistory(store,actor).find(r=>r.id===p.id);
    if(!record)return json({error:'Review unavailable.'},404);
    await checkStored(env,store,record.id,true);
    return json({previous:historyItem(store.get(record.id))});
   }
   const current=store.get(KEY);
   const next=nextAction(current);
   if(!next||current.actor!==actor.id||p.action!==next.action||p.attempt!==next.attempt||
      p.editId!==next.editId||p.confirm!==true)return json({error:'This package changed or is still processing. Refresh before starting another.'},409);
   const old=current.state==='editing'?originalPackage(current):current;
   delete old.directAuth;
   const freshId=crypto.randomUUID();
   // Keep ACC reviews alive, and leave any staged files untouched when abandoning a draft.
   store.put({...old,id:KEY+'-past-'+freshId,kind:old.reviewId?HISTORY:'reviewPilotAttempt',state:old.reviewId?old.state:'cancelled'});
   store.put({id:KEY,kind:'reviewPilot',email:actor.email,actor:actor.id,state:'fresh',freshId});
   return json({started:true});
  }
  if(op==='check'){
   await checkStored(env,store,KEY,true);
   const latest=reservedJob(store,KEY);
   if(actor&&latest&&latest.actor!==actor.id)return json({error:'Reload the current package.'},409);
   if(latest?.state==='fresh'||latest?.state==='editing')return json({error:'Open the latest draft.'},409);
   return json({job:await jobView(latest,actor,env),next:canDirect(env,actor)?nextAction(latest):undefined});
  }
  if(actor&&(op==='edit-package'||op==='cancel-edit')){
   const p=JSON.parse(new TextDecoder().decode(await body(request,1024)));
   const stale=()=>json({error:'This package has changed or cannot be edited. Reload to check its status.'},409);
   const j=store.get(KEY);
   if(!j||j.actor!==actor.id)return stale();
   if(op==='cancel-edit'){
    if(!ownsDraft(j,actor,p))return stale();
    store.put(originalPackage(j));
    return json({cancelled:true});
   }
   if(!j.created||j.created!==p.attempt||j.directUncertain)return stale();
   if(!awaitingACC(j)){
    if(!(legacyStop(j)||j.state==='voided')||!j.reviewId||!j.files.every(f=>f.version&&f.source))return stale();
    if(!await confirmedVoid(j,api(env)))return json({error:'ACC has not confirmed this review as voided. Check ACC before starting another review.'},409);
    const latest=store.get(KEY);
    if(latest?.actor!==actor.id||latest.created!==j.created||latest.state!==j.state||latest.reviewId!==j.reviewId||latest.signature!==j.signature)return stale();
    markVoided(j);
   }
   // Retire any outstanding sign-in callback. A draft cannot submit or link the old package.
   delete j.directAuth;
   j.previousState=j.state;j.state='editing';j.editId=crypto.randomUUID();
   store.put(j);
   return json({draft:draftView(j)});
  }
  if(op==='link-review'&&actor){
   const p=JSON.parse(new TextDecoder().decode(await body(request)));
   const j=store.get(KEY);
   if(!awaitingACC(j)||j.actor!==actor.id||j.created!==p.attempt)return json({error:'Reopen your own pending package.'},409);
   const reader=api(env);
   await reader.activeSender(actor.id,actor.email);
   const r=await findNativeReview(reader,j,p.number);
   const latest=store.get(KEY);
   if(!awaitingACC(latest)||latest.actor!==actor.id||latest.created!==j.created||latest.signature!==j.signature)
    return json({error:'The package has changed. Refresh before linking.'},409);
   actionLock(store,latest);
   delete latest.failure;delete latest.directAuth;delete latest.directUncertain;
   Object.assign(latest,{reviewId:r.id,number:r.sequenceId,state:'review',linkedInACC:true,message:'Linked to the review started in ACC. Awaiting the final decision.'});
   updateSender(latest,'submitted');
   await invite(env,latest,r);
   store.put(latest);
   return json({job:visible(latest),next:canDirect(env,actor)?nextAction(latest):undefined});
  }
  if(op==='preview'||op==='begin'){
   const p=JSON.parse(new TextDecoder().decode(await body(request)));
   const slot=reservedJob(store,KEY);
   const editing=ownsDraft(slot,actor,p)?slot:null;
   const fresh=ownsFresh(slot,actor,p,env);
   if((slot||p.editId||p.freshId)&&!editing&&!fresh)throw Error('Your package changed or is already active. Reload before continuing.');
   const plan=await prepare(env,client(false),p,null,actor,editing,fresh?slot.freshId:null);
   if(op==='preview'){
    if(!actor||plan.blocked||plan.needsDestination)return json(plan);
    const {workflow,recipients,files,folder,actor:identity,...display}=plan;
    return json({...display,recipients:['DC specialist'],files:files.map(({name,type,size,sourceVersion,sourcePath,inPlace})=>({name,type,size,sourceVersion,sourcePath,inPlace,midpTitle:stagedTitle(plan.plan,name)})),
     workflow:{name:workflow.name,steps:workflow.steps.map(s=>({name:s.name})),copyFilesOptions:{enabled:workflow.copyFilesOptions.enabled,condition:workflow.copyFilesOptions.condition}}});
   }
   if(actor&&env.M1_TEAM_REVIEWS==='enabled')await api(env).activeSender(actor.id,actor.email);
   const previous=store.get(KEY);
   const stale=editing?!ownsDraft(previous,actor,p):fresh?!ownsFresh(previous,actor,p,env):previous&&!unstarted(previous);
   if(plan.blocked||plan.needsDestination||p.confirm!==true||!plan.signature||p.signature!==plan.signature||plan.plan.issues.length||stale)throw Error('The package changed or needs attention. Review it again.');
   const hasWarnings=!!plan.plan.warnings?.length;
    if(hasWarnings&&p.acknowledgeWarnings!==plan.signature)return json({error:'Read the package warnings and confirm this package again before submitting.'},409);
   const warningAcceptance=hasWarnings?{signature:plan.signature,actor:plan.actor||'owner',at:Date.now()}:null;
   const j={...plan,warningAcceptance,id:KEY,email:actor?.email||env.M1_UPLOADER_EMAIL||'owner',kind:'reviewPilot',state:'busy',created:Date.now()};
   if(editing){
    store.put({...originalPackage(previous),id:KEY+'-history-'+editing.editId,kind:previous.reviewId?HISTORY:'reviewPilotAttempt'});
    delete j.editId;
    j.previousAttempt=editing.created;
   }else if(previous&&!fresh)store.put({...previous,id:KEY+'-failed-'+crypto.randomUUID(),kind:'reviewPilotAttempt'});
   delete j.freshId;
   store.put(j);
   let location='4.1';
   try{
    const a=client(false);
    for(const [i,side] of ['source','target'].entries()){
     const reviewed=j.routes[i];
     location=reviewed.actual.join(' › ');
     const missing=reviewed.missing.length||Object.values(reviewed.types).some(d=>!d.id);
     const prepared=missing?await ensureReviewFolders(api(env,true),j.plan,i,reviewed):null;
     const r=await a.route(reviewed.actual,j.plan.aliases,false);
     if(!r.id||r.actual.join('/')!==reviewed.actual.join('/')||r.id!==(prepared?.id||reviewed.id))throw Error('The sender cannot verify this ACC folder. Check access and preview again.');
     j[side]=r.id;store.put(j);
     for(const [type,expected] of Object.entries(j.routes[i].types)){
      location=j.routes[i].actual.concat(type).join(' › ');
      const dest=await a.typeFolder(r.id,type,false);
      if(!dest?.id||dest.id!==(prepared?.types[type]||expected.id)||!eq(dest.name,expected.name))throw Error('The sender cannot verify the '+type+' destination. Check access and preview again.');
      for(const f of j.files)if(f.type===type){
       if(side==='source'&&f.inPlace&&f.sourceFolder!==dest.id)throw Error('The 4.1 source folder changed. Check the link again.');
       f[side]=dest.id;
      }
      store.put(j);
     }
    }
    const transfers=j.files.filter(f=>!f.inPlace);
    if(actor&&transfers.length){
     location=j.routes[0].actual.join(' › ');
     await verifyTransfers(api(env),j,transfers);
    }
    j.state='staging';store.put(j);return json({job:visible(j)});
   }catch(e){
    j.state='attention';j.failure='folders';
    j.message=(e.message.includes('403')?'ACC denied folder access (403). Ask the project administrator to check folder permissions.':e.message)+' Folder: '+location+'. No files staged. Check the package again to retry.';
    store.put(j);throw Error(j.message);
   }
  }
  if(['stage','upload-urls','upload-finish','submit'].includes(op)){
   const j=store.get(KEY);
   if(j?.actor&&!actor)return json({error:'This package must be submitted by its Autodesk initiator.'},403);
   if(actor&&j?.actor!==actor.id)return json({error:'Sign in as the package initiator.'},403);
   if(j?.state!=='staging'||url.searchParams.get('signature')!==j.signature)throw Error('The package is not ready or has already been sent.');
   // Check the sender's sign-in before locking, so an expired session asks for sign-in without marking the package for attention.
   const writer=client(true);
   actionLock(store,j);
    try{
     const grant=await advance(writer,j,op,request,env,()=>store.put({...j,state:'busy'}));
     if(op==='upload-urls')return json(grant);
    }
   catch(e){
    j.state='attention';
    const forbidden=e.status===403||e.message.includes('(403)');
    if(forbidden&&op==='stage')j.failure='stageDenied';
    if(!actor&&op==='submit'&&e.status===403&&e.operation==='starting the ACC review'&&!j.reviewId)j.failure='reviewDenied';
    const tip={initiator:'Ask a project admin to add you as an initiator on '+j.workflow.name+'.',
     app:'Ask the ACC administrator to check the M1 application’s integration and review permissions.',
     files:'Check the review participants’ access to the 4.1 files and approved destination.'};
    const reason=tip[e.reviewAccess]||(op==='submit'&&!actor?'Check workflow initiator access for '+j.workflow.name+' and the M1 app’s review permissions.':
     'Check the M1 app’s access or choose the 4.1 folder link if the files are already there.');
    j.message=forbidden?'ACC denied access (403) while '+(e.operation||({submit:actor?'checking the staged package':'starting the review',stage:'preparing linked files','upload-urls':'preparing a direct upload','upload-finish':'verifying the uploaded file'})[op])+'. '+reason+(e.reference?' Autodesk reference '+e.reference+'.':''):e.message;
    throw Error(j.message);
   }
   finally{store.put(j);}
   return json({job:visible(j)});
  }
  return json({error:'Unknown operation.'},404);
 }catch(e){return json({error:e.message},e.code==='M1_SIGNIN'?401:400);}
}
