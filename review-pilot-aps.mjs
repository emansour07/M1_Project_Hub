import {OperationsAPS,PROJECT,ROOTS} from './operations-aps.mjs';
import {eq} from './review-pilot-core.mjs';
import {folderInfo} from './review-routing.mjs';
const q=encodeURIComponent,reviewBase='/construction/reviews/v1/projects/'+PROJECT;
// M1's project files root is shared with the sender's folder navigator.
export const M1_ROOT='urn:adsk.wipemea:fs.folder:co.mjQFwmQtRq64fvjNfeoVfg';
const nameOf=r=>r.type==='folders'&&r.attributes?.name||r.attributes?.displayName||r.attributes?.name||'';
const tip=r=>r.relationships?.tip?.data?.id;
export const accLink=folder=>'https://acc.autodesk.eu/docs/files/projects/'+PROJECT+'?folderUrn='+q(folder);
export class ReviewAPS extends OperationsAPS {
 constructor(env,write=false,transport){super(env,write?['data:read','data:write','data:create']:['data:read'],transport);this.callLimit=96;}
 // Tree reads are bounded by the selected M1 hierarchy, not the operation
 // budget. Writes and all other operations keep their existing limits.
 withinBudget(path,method){
  const prefix=this.base+'/folders/';
  if(method==='GET'&&path.startsWith(prefix)&&/^[^/?]+(?:\/contents\?page\[limit\]=200&page\[number\]=\d+)?$/.test(path.slice(prefix.length)))return true;
  // Up to 100 distinct source folders, plus 4.1 destinations.
  if(method==='GET'&&path.startsWith('/bim360/docs/v1/projects/'+PROJECT+'/folders/')&&path.endsWith('/permissions')){
   this.permissionReads=(this.permissionReads||0)+1;
   return this.permissionReads<=200;
  }
  return super.withinBudget(path,method);
 }
 // Readers are scoped to one request and one identity. Share concurrent reads
 // only, never a completed folder listing or a response across a mutation.
 async token(){
  if(this.pendingToken)return this.pendingToken;
  try{return await (this.pendingToken=super.token())}finally{delete this.pendingToken}
 }
 async call(path,method='GET',body){
  if(method!=='GET'){this.reads?.clear();return this.request(path,method,body)}
  const reads=this.reads??=new Map();
  if(reads.has(path))return reads.get(path);
  const pending=this.request(path,method,body);
  reads.set(path,pending);
  try{return await pending}finally{if(reads.get(path)===pending)reads.delete(path)}
 }
 async request(path,method,body){
  try{return await super.call(path,method,body)}
  catch(e){
   if(e.status===403){
    e.operation=path.includes('/items?copyFrom=')?'copying a linked file in ACC':
     path.includes('/signeds3upload')?'authorizing the file transfer':
     path.endsWith('/storage')?'preparing the upload in 4.1':
     path.includes('/folders/')?'reading folder contents':
     path.endsWith('/items')?'saving the uploaded file':
     path.endsWith('/reviews')&&method==='POST'?'starting the ACC review':undefined;
   }
   throw e;
  }
 }
 // Only Autodesk supplies the destinations. The upload key stays server-side.
 async directParts(storage,first,count,key){
  const query=new URLSearchParams({parts:String(count),firstPart:String(first),minutesExpiration:'10'});
  if(key)query.set('uploadKey',key);
  const grant=await this.call(OperationsAPS.storagePath(storage)+'/signeds3upload?'+query);
  if(!Array.isArray(grant.urls)||grant.urls.length!==count||!grant.uploadKey||key&&grant.uploadKey!==key)throw Error('Autodesk did not confirm this upload session.');
  for(const [i,raw] of grant.urls.entries()){
   const u=new URL(raw);
   if(u.protocol!=='https:'||!u.hostname.endsWith('.amazonaws.com')||u.username||u.password||u.port||
      u.searchParams.get('partNumber')!==String(first+i)||!u.searchParams.has('X-Amz-Signature'))throw Error('Unexpected Autodesk upload destination.');
  }
  return {urls:grant.urls,uploadKey:grant.uploadKey};
 }
 async completeDirect(storage,uploadKey,size){
  const result=await this.call(OperationsAPS.storagePath(storage)+'/signeds3upload','POST',{uploadKey,size});
  if(result.objectId!==storage||result.size!==size)throw Error('Autodesk could not verify the full file size. No version was saved in 4.1.');
 }
 async list(path,limit=50){
  const out=[];
  for(let i=0;i<15;i++){
   const page=await this.call(reviewBase+path+(path.includes('?')?'&':'?')+'limit='+limit+'&offset='+out.length);
   if(!Array.isArray(page.results))throw Error('Incomplete ACC results.');
   out.push(...page.results);
   if(page.pagination?.totalResults!=null?out.length===page.pagination.totalResults:page.results.length<limit)return out;
   if(!page.results.length)break;
  }
  throw Error('ACC list is incomplete. Refresh the preview.');
 }
 workflows(){return this.list('/workflows?filter%5Bstatus%5D=ACTIVE');}
 async workflow(id){
  if(!/^[\da-f-]{36}$/i.test(id))throw Error('Select an ACC workflow.');
  const w=await this.call(reviewBase+'/workflows/'+q(id));
  if(w.id!==id||w.status!=='ACTIVE'||!w.steps?.some(s=>s.type==='APPROVER')||typeof w.copyFilesOptions?.enabled!=='boolean')throw Error('ACC must confirm an active workflow, final approver and copy settings.');
  return w;
 }
 async activeSender(actor,email){
  const members=await new OperationsAPS(this.env,['account:read'],this.transport).members();
  const member=members.find(m=>m.status?.toLowerCase()==='active'&&
    (m.autodeskId?m.autodeskId===actor:email&&m.email?.trim().toLowerCase()===email));
  if(!member)throw Object.assign(Error('Sign in with an active M1 project account.'),{code:'M1_INACTIVE'});
  return {...member,autodeskId:actor};
 }
 async folderActions(folder,member){
  const rows=await this.call('/bim360/docs/v1/projects/'+PROJECT+'/folders/'+q(folder)+'/permissions');
  if(!Array.isArray(rows))throw Error('ACC folder permissions could not be verified.');
  const roles=new Set([...(member.roleIds||[]),...(member.roles||[]).map(r=>r.id)].filter(Boolean));
  // ACC grants project administrators Manage on all project folders. Their
  // discipline role need not appear in the explicit folder assignments.
  const actions=new Set(member.accessLevels?.projectAdmin===true?['VIEW','DOWNLOAD','PUBLISH']:[]);
  for(const r of rows){
   if(r.subjectStatus!=='ACTIVE')continue;
   const eligible=r.subjectType==='USER'&&(r.autodeskId?r.autodeskId===member.autodeskId:!!member.id&&r.subjectId===member.id)||
    r.subjectType==='ROLE'&&roles.has(r.subjectId)||
    r.subjectType==='COMPANY'&&!!member.companyId&&member.companyId===r.subjectId;
   if(eligible)for(const action of [...r.actions||[],...r.inheritActions||[]])actions.add(action);
  }
  return actions;
 }
 async managers(){
  const members=(await new OperationsAPS(this.env,['account:read'],this.transport).members()).filter(u=>/@arx\.ing$/i.test(u.email));
  return ['Kamran Shabbir','Swarnava Das'].map(key=>{
   const options=members.filter(u=>u.status?.toLowerCase()==='active'&&/^[^\s@]+@arx\.ing$/i.test(u.email)&&[u.name,[u.firstName,u.lastName].join(' ')].some(name=>eq(name?.trim(),key)));
   return {key,options:options.map(u=>({id:u.autodeskId,name:u.name||[u.firstName,u.lastName].join(' '),email:u.email.toLowerCase()}))};
  });
 }
 async contents(folder){
  const results=[],pages=new Set();
  for(let page=0;;page++){
   const d=await this.call(this.base+'/folders/'+q(folder)+'/contents?page[limit]=200&page[number]='+page);
   if(!Array.isArray(d.data))throw Error('Could not read the ACC folder.');
   const first=d.data[0]?.id;
   if((d.links?.next&&!first)||(first&&pages.has(first)))throw Error('ACC returned an incomplete folder listing. Check the folder again.');
   pages.add(first);
   results.push(...d.data.map(r=>({id:r.id,name:nameOf(r),type:r.type,version:tip(r)})));
   if(!d.links?.next)return results;
  }
 }
 async projectFiles(){
  if(this.root)return this.root;
  if(this.env.ACC_PROJECT_ID===PROJECT)return M1_ROOT;
  let id=ROOTS.progress1;
  for(let i=0;i<8;i++){
   const d=(await this.call(this.base+'/folders/'+q(id)+'/parent')).data;
   if(!d?.id)break;
   if(nameOf(d)==='Project Files')return this.root=d.id;
   id=d.id;
  }
  throw Error('Cannot verify the M1 Project Files folder.');
 }
 async sourceInfo(folder){
  const path=[],ancestors=new Set();
  let id=folder;
  while(id&&id!==this.root){
   if(ancestors.has(id))throw Error('ACC returned a circular source folder path.');
   ancestors.add(id);
   const d=(await this.call(this.base+'/folders/'+q(id))).data;
   if(d?.id!==id)throw Error('Could not confirm the M1 source folder.');
   const name=nameOf(d);
   if(name==='Project Files')break;
   path.push(name);
   if(/^4\.[12]\.\d+[_ ]RIBA/i.test(name))break;
   id=d.relationships?.parent?.data?.id;
  }
  const inReview=path.some(name=>/^4\.1(?:\.\d+[_ ]RIBA|[_ ]Issued)/i.test(name));
  const approved=path.some(name=>/^4\.2(?:\.\d+[_ ]RIBA|[_ ]Approved)/i.test(name));
  // The sender may link a folder below R00. Its own labels are not routing instructions.
  const revision=inReview?path.findLastIndex(name=>/^R\d{2}$/i.test(name)):-1;
  return {...folderInfo(revision<0?path:path.slice(revision)),inReview,approved,ancestorIds:[...ancestors],reviewRoot:path[0]==='4.0_Review'};
 }
 // The sender's own source folder. A team client reads it with the sender's
 // Autodesk sign-in, so a member can only submit files they can open in ACC.
 sourceContents(folder){return this.contents(folder);}
 async inputs(folder,rfi=false,parents=new Map(),reviewRoot=false){
  // RFI and standard packages use the same sender-only scan. Names are for
  // display only. Record real parents separately from the signed file data.
  const queue=[{id:folder,path:'',reviewRoot}],seen=new Set([folder]),files=[];
  for(let cursor=0;cursor<queue.length;){
   const batch=queue.slice(cursor,cursor+4);
   cursor+=batch.length;
   const pages=await Promise.all(batch.map(async dir=>{
    try{return await this.sourceContents(dir.id)}
    catch(error){
     if(!dir.path||error.status===401||error.code==='M1_SIGNIN')throw error;
     const advice=error.status===403?'Check your ACC access to this folder.':'Check the folder and try again.';
     throw Object.assign(Error('Could not read ACC subfolder “'+dir.path+'”. '+advice+' No partial package was accepted.'),{status:error.status,code:error.code});
    }
   }));
   for(const [index,list] of pages.entries()){
    const dir=batch[index];
    for(const f of list){
     if(f.type==='folders'){
      if(!f.id||seen.has(f.id))throw Error('ACC returned an invalid or repeated folder. Check the source link.');
      if(dir.reviewRoot&&f.name==='4.2_Approved_Review')throw Error('The selection includes 4.2 Approved Review. Link a source package folder instead.');
      seen.add(f.id);
      parents.set(f.id,dir.id);
      const path=dir.path?dir.path+' / '+f.name:f.name;
      queue.push({id:f.id,reviewRoot:dir.id===(this.root||M1_ROOT)&&f.name==='4.0_Review',path:path.length>500?'…'+path.slice(-496):path});
     }else if(f.type==='items'&&f.id&&f.name&&f.version){
      files.push({name:f.name,sourceId:f.id,sourceVersion:f.version,sourceFolder:dir.id,...dir.path&&{sourcePath:dir.path}});
     }else throw Error('ACC could not verify a file or version in '+(dir.path||'the linked folder')+'. Check the source before continuing.');
    }
   }
  }
  return files.sort((a,b)=>a.name.localeCompare(b.name)||a.sourceVersion.localeCompare(b.sourceVersion));
 }
 async typeFolder(parent,type,create=false){
  if(!type||!parent)return null;
  const options=(await this.contents(parent)).filter(f=>eq(f.name,type)||eq(f.name+'s',type));
  if(options.length>1||options[0]&&options[0].type!=='folders')throw Error('Ambiguous folder for '+type);
  if(options.length)return options[0];
  if(!create)return null;
  const d=await this.call(this.base+'/folders','POST',{jsonapi:{version:'1.0'},data:{type:'folders',attributes:{name:type,extension:{type:'folders:autodesk.bim360:Folder',version:'1.0'}},relationships:{parent:{data:{type:'folders',id:parent}}}}});
  if(!d.data?.id)throw Error('ACC did not confirm the '+type+' folder.');
  return {name:type,id:d.data.id};
 }
 async route(parts,aliases,create=false,expected=null){
  let id=await this.projectFiles();
  const actual=[],missing=[],ids=[];
  for(const [i,name] of parts.entries()){
   if(!id){missing.push(name);actual.push(name);continue;}
   const list=await this.contents(id);
   let matches=list.filter(f=>eq(f.name,name));
   if(!matches.length&&i===4)matches=list.filter(f=>aliases.some(a=>eq(f.name,a)||f.name.toUpperCase().startsWith(a.toUpperCase()+'_')));
   if(matches.length>1||matches[0]&&matches[0].type!=='folders')throw Error('Ambiguous ACC destination: '+name);
   if(matches.length){
    id=matches[0].id;
    if(expected&&(matches[0].name!==name||expected.ids?.[i]&&expected.ids[i]!==id))throw Error('The ACC folder changed. Check the package again.');
    ids.push(id);actual.push(matches[0].name);continue;
   }
   if(i<2)throw Error('The required review root is missing: '+name);
   if(expected&&(expected.ids?.[i]||i<parts.length-expected.missing.length||expected.missing[i-parts.length+expected.missing.length]!==name))throw Error('A previously verified folder is no longer visible. Check the package again.');
   actual.push(name);missing.push(name);
   if(!create){id=null;continue;}
   const d=await this.call(this.base+'/folders','POST',{jsonapi:{version:'1.0'},data:{type:'folders',attributes:{name,extension:{type:'folders:autodesk.bim360:Folder',version:'1.0'}},relationships:{parent:{data:{type:'folders',id}}}}});
   if(!d.data?.id)throw Error('ACC did not confirm folder creation.');
   id=d.data.id;ids.push(id);
  }
  return {id,actual,missing,ids};
 }
 // Resolve the immutable copy receipt before interpreting an empty folder as a failed transfer.
 async copyStatus(urn,folder,name){
  const version=(await this.call(this.base+'/versions/'+q(urn))).data;
  const itemId=version?.relationships?.item?.data?.id;
  if(!itemId||version.id!==urn)throw Error('The approved copy receipt could not be verified.');
  const item=(await this.call(this.base+'/items/'+q(itemId))).data;
  if(item?.id!==itemId)throw Error('ACC did not return the approved item.');
  if(item.relationships?.parent?.data?.id!==folder)return 'moved';
  if(item.attributes?.hidden===true)return 'removed';
  if(tip(item)!==urn||!eq(nameOf(item),name))return 'changed';
  return 'present';
 }
 // Move only a new native ACC copy. Never move a 4.1 original, a newer tip or a file with earlier versions.
 async moveApproved(item,revision,destination,receipt,name){
  if(!revision||!destination||destination===revision||item?.type!=='items'||!item.id||!eq(item.name,name)||
     !receipt||item.version!==receipt||!/[?&]version=1$/.test(receipt))
   throw Error('Unverified or versioned ACC copy. Check '+name+' in 4.2.');
  const path=this.base+'/items/'+q(item.id);
  const verify=async folder=>{
   const file=(await this.call(path)).data;
   return file?.id===item.id&&file.type==='items'&&file.attributes?.hidden!==true&&eq(nameOf(file),name)&&
    tip(file)===receipt&&file.relationships?.parent?.data?.id===folder;
  };
  if(await this.findFile(destination,name))throw Error('A file already exists in the destination for '+name+'.');
  if(!await verify(revision))throw Error('The approved copy changed. Check '+name+' in the revision folder.');
  let failed;
  try{
   await this.call(path,'PATCH',{jsonapi:{version:'1.0'},data:{type:'items',id:item.id,
    relationships:{parent:{data:{type:'folders',id:destination}}}}});
  }catch(e){failed=e}
  // A timeout or a 200 response alone cannot tell us where the item is.
  if(!await verify(destination)){
   const err=Error('ACC did not confirm moving '+name+(failed?.status?' ('+failed.status+')':'')+'. Check the 4.2 revision folder and use Sort now after resolving the issue.');
   err.status=failed?.status;throw err;
  }
 }
 // ACC Description belongs to the file item. Only touch the same staged tip in its 4.1 folder.
 async describeStaged(f,title){
  if(!f.item||!f.source||!f.version||!title?.trim())throw Error('Missing staged file or title.');
  const path=this.base+'/items/'+q(f.item);
  const read=async()=>{
   const file=(await this.call(path)).data;
   if(!file||file.id!==f.item||file.type!=='items'||file.attributes?.hidden===true||
      !eq(nameOf(file),f.name)||tip(file)!==f.version||file.relationships?.parent?.data?.id!==f.source)
    throw Error('The staged file changed in ACC.');
   return file.attributes?.extension?.data?.description;
  };
  if(await read()===title)return;
  try{
   await this.call(path,'PATCH',{jsonapi:{version:'1.0'},data:{type:'items',id:f.item,
    attributes:{extension:{data:{description:title}}}}});
  }catch(e){
   // A lost response may still have committed the patch. Check the same item, never upload a new version.
   if(e.status&&e.status<500)throw e;
  }
  if(await read()!==title)throw Error('Description was not confirmed by ACC.');
 }
 async copy(folder,version,name){
  if(await this.findFile(folder,name))throw Error('A file already exists in the destination. Check ACC before proceeding.');
  const result=await this.call(this.base+'/items?copyFrom='+q(version),'POST',{jsonapi:{version:'1.0'},data:{type:'items',relationships:{tip:{data:{type:'versions',id:'1'}},parent:{data:{type:'folders',id:folder}}}},included:[{type:'versions',id:'1',attributes:{name}}]});
  return this.committed(result);
 }
 async committed(result){
  const item=result.data,version=tip(item)||result.included?.find(r=>r.type==='versions')?.id;
  if(!item?.id||!version)throw Error('Verify the new item and version in ACC.');
  return {item:item.id,version};
 }
 createReview(body){return this.call(reviewBase+'/reviews','POST',body);}
 async review(id){return this.call(reviewBase+'/reviews/'+q(id));}
 versions(id){return this.list('/reviews/'+q(id)+'/versions');}
}
