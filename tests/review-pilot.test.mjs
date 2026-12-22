import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceFolder,packagePlan,reviewPayload,approvalResult,isRfiWorkflow,fileChecks,rfiPlan} from '../review-pilot-core.mjs';
import {ReviewAPS,accLink} from '../review-pilot-aps.mjs';
import {checkDecision,stageFile,checkOverlap,pilotRoute,ensureReviewFolders} from '../review-pilot.mjs';
const name='M1-102-SAP-USA-42-ST200-DWG-XX-000001';
const entries=[{name,scopeId:'Island-A33',discipline:'STR',formats:['.pdf','.dwg']}];
const files=['pdf','dwg'].map((ext,i)=>({name:name+'-R00.'+ext,version:'v'+i}));
const job={name:'Test',workflow:{id:'abc',copyFilesOptions:{enabled:true,allowOverride:true}},target:'4.2',source:'4.1',recipients:['k','d'],files};
test('a drawing code discrepancy stays unmatched, with a suggestion only when unique',()=>{
 const wrong=[{name:name.replace('ST200','ST203')+'-R00.pdf'}];
 const [c]=fileChecks(entries,wrong);
 assert.equal(c.issue,'Not in the MIDP');
 assert.ok(c.detail.includes(name));
 assert.equal(fileChecks([...entries,{...entries[0],name:name.replace('ST200','ST202')}],wrong)[0].detail,'');
 assert.equal(fileChecks(entries,[{name:wrong[0].name.replace('USA','USB')}])[0].detail,'');
});
test('unmatched files use a verified destination without taking the suggested MIDP identity',()=>{
 const wrong=name.replace('ST200','ST203');
 const rows=[...entries,{...entries[0],name:name.replace('ST200','AR001'),discipline:'ARCH'}];
 const input=[{name:wrong+'-R00.pdf'}];
 assert.throws(()=>packagePlan(rows,input),e=>e.destinations?.length===2);
 assert.throws(()=>packagePlan(rows,input,'R00',{},'Island-A36/42/STR'),/destination/);
 const p=packagePlan(rows,input,'R00',{},'Island-A33/42/STR');
 assert.equal(p.documents[0].number,wrong);
 assert.match(p.warnings[0].fix,/ST200/);
 assert.deepEqual(p.issues,[]);
 assert.throws(()=>packagePlan(rows,[...input,{name:name.replace('USA','USB')+'-R00.pdf'}]),/Separate/);
 const old=[{name:wrong.replace('USA','US1')+'-R00.pdf'}];
 assert.throws(()=>packagePlan(rows,old),/destination/);
 assert.match(packagePlan(rows,old,'R00',{},p.key).warnings.at(-1).fix,/USA/);
 const other=packagePlan(rows,[{name:'My document.pdf'}],'R00',{'MY DOCUMENT':'Reports'},p.key);
 assert.equal(other.documents[0].type,'Reports');
 assert.match(other.warnings.at(-1).issue,/convention/);
 const extra=packagePlan(entries,[{name:name+'-R00.docx'}]);
 assert.match(extra.warnings[0].fix,/pdf/);
 assert.match(extra.warnings[1].issue,/DWG/);
});
test('unlisted files can use a valid folder even without any scheduled rows for that stage and discipline',()=>{
 const file={name:'New report.pdf'};
 const plan=packagePlan(entries,[file],'R02',{'NEW REPORT':'Reports'},'Island-A33/32/ARCH');
 assert.equal(plan.documents[0].title,undefined);
 assert.deepEqual(plan.issues,[]);
 assert.equal(plan.warnings[0].issue,'Not in the MIDP');
 assert.equal(plan.stage,'32');
 assert.equal(plan.discipline,'ARCH');
 assert.throws(()=>packagePlan(entries,[file],'R02',{},'Island-A33/32/INVALID'),/destination/);
});
test('direct upload grants are scoped to the Autodesk object and check part order and completion size',async()=>{
 const a=new ReviewAPS({},true),s='urn:adsk.objects:os.object:wip.dm.prod/file.dwg';
 const grant={urls:['https://example.s3-accelerate.amazonaws.com/f?partNumber=2&X-Amz-Signature=test'],uploadKey:'session'};
 let reply={objectId:s,size:7};
 a.call=async (path,verb,body)=>{
  assert.ok(path.startsWith('/oss/v2/buckets/wip.dm.prod/objects/file.dwg/signeds3upload'));
  if(verb==='POST'){assert.deepEqual(body,{uploadKey:'session',size:7});return reply}
  assert.match(path,/parts=1&firstPart=2&minutesExpiration=10&uploadKey=session/);return grant;
 };
 assert.equal((await a.directParts(s,2,1,'session')).urls.length,1);
 for(const url of ['https://other.test/x?partNumber=2&X-Amz-Signature=a','https://test.s3.amazonaws.com/x?partNumber=1&X-Amz-Signature=a']){
  grant.urls[0]=url;
  await assert.rejects(a.directParts(s,2,1,'session'),/destination/);
 }
 await a.completeDirect(s,'session',7);
 reply.size=6;await assert.rejects(a.completeDirect(s,'session',7),/size/);
 reply={size:7,objectId:'another'};await assert.rejects(a.completeDirect(s,'session',7),/verify/);
});
test('model coverage is advisory, grouped by number and distinct from drawing formats',()=>{
 const base=name.replace('ST200-DWG','BM012-BNM').replace('000001','900001');
 const next=base.replace('900001','900002');
 const fed=base.replace('BM012-BNM','BM100-BFM');
 const doc=(number,formats,discipline='STR')=>({...entries[0],name:number,formats,discipline});
 const formats=['.rvt','.ifc','.nwc','.dwfx'];
 const rows=[...entries,doc(base,formats),doc(next,formats),doc(fed,['.nwd'],'GBD')];
 const of=(number,...exts)=>exts.map(ext=>({name:number+'-R00.'+ext}));
 const plan=(...files)=>packagePlan(rows,files);
 assert.deepEqual(plan(...of(name,'pdf','dwg')).warnings,[]);
 const partial=plan(...of(base,'rvt','dwg'),...of(next,'nwc','ifc','dwfx'),...of(name,'pdf','dwg'));
 assert.deepEqual(partial.issues,[]);
 assert.deepEqual(partial.warnings.filter(w=>w.rule==='model').map(w=>[w.name,w.missing]),[[base,['NWC','IFC','DWFx']],[next,['native RVT']]]);
 assert.equal(partial.warnings.filter(w=>w.rule==='federation').length,1);
 const complete=plan(...of(base.replace('BNM','BGM'),'rvt'),...of(base,'nwc','IFC','DWFx'),...of(next,'rvt','nwc','IFC','dwfx'),...of(fed,'nwd'));
 assert.deepEqual(complete.warnings,[]);
 assert.equal(complete.discipline,'STR');
 assert.equal(complete.documents.length,3);
 assert.throws(()=>plan(...of(base,'rvt'),...of(fed.replace('USA','USB'),'nwd')),/Separate/);
 assert.throws(()=>plan(...of(base,'rvt'),{name:fed+'-R01.nwd'}),/revisions/);
 const civil=(...exts)=>packagePlan([doc(base,['.dwg','.nwc','.ifc','.dwfx'],'EWK')],of(base,...exts));
 assert.deepEqual(civil('dwg','nwc','ifc','dwfx').warnings.map(w=>w.rule),['federation']);
 const noExport=civil('dwg','nwc','ifc');
 assert.deepEqual(noExport.issues,[]);
 assert.deepEqual(noExport.warnings.map(w=>w.issue),['Missing DWFx','Missing federated model']);
 assert.deepEqual(civil('dwfx','nwc','ifc').warnings[0].missing,['native DWG']);
 const unlisted=packagePlan(entries,of(base,'dwg','nwc','ifc','dwfx'),'R00',{},'Island-A33/42/EWK');
 assert.ok(!unlisted.warnings.some(w=>w.rule==='model'));
});
test('the Roads C3D exports have separate MIDP numbers and share one model check',()=>{
 const rows=['C3D','NWC','IFC','DWFx'].map((part,i)=>({
  name:'M1-102-SAP-ERF-42-BM015-'+(i?'BGM':'BNM')+'-XX-90000'+(i+1),
  description:part+' MODEL FOR ROADS',formats:['.'+['dwg','nwc','ifc','dwfx'][i]],
  scopeId:'Island-EW-ROD',discipline:'CVL'
 }));
 const files=rows.map(r=>({name:r.name+'-R00'+r.formats[0]}));
 const plan=packagePlan(rows,files);
 assert.equal(plan.documents.length,4);
 assert.match(plan.paths[0][3],/_Roads$/);
 assert.deepEqual(plan.warnings.map(w=>w.rule),['federation']);
 assert.deepEqual(packagePlan(rows,files.slice(1)).warnings[0].missing,['native DWG']);
 assert.deepEqual(packagePlan(rows,files.slice(0,3)).warnings[0].missing,['DWFx']);
});
test('ES2 models use the discipline named by the MEP schedule',()=>{
 for(const [title,discipline] of [['ARCHITECTURAL','ARCH'],['LIGHTING','ELE'],['ELECTRICAL','ELE'],['PLUMBING & DRAINAGE','PLU'],['HVAC','MECH']]){
  const name='M1-102-SAP-ES2-05-BM017-BNM-ZZ-900001';
  const plan=packagePlan([{name,description:'ES2 SUBSTATION '+title+' MODEL',discipline:'MEP',scopeId:'Island-A52'}],[{name:name+'-R00.rvt'}]);
  assert.equal(plan.discipline,discipline);
  assert.deepEqual(plan.issues,[]);
 }
});
test('4.1 revision link reads the correct ACC stage and versions across type folders',async()=>{
 const a=new ReviewAPS({});
 const chain=['R00','USA','4.1.2.2_Structure','4.1.2_RIBA_4_Technical_Design'];
 a.call=async path=>{
  const id=path.split('/').at(-1);
  return {data:{id,type:'folders',attributes:{name:chain[id]},relationships:{parent:{data:{id:String(+id+1)}}}}};
 };
 const info=await a.sourceInfo('0');
 assert.equal(info.inReview,true);assert.equal(info.discipline,'STR');assert.equal(info.revision,'R00');
 chain[3]='4.2.2_RIBA_4_Technical_Design';
 assert.equal((await a.sourceInfo('0')).approved,true);
 a.contents=async id=>id==='0'?['Drawings','Models'].map(name=>({name,id:name,type:'folders'})):[{type:'items',name:id+'.pdf',version:'v1',id:'file-'+id}];
 assert.deepEqual((await a.inputs('0')).map(f=>f.sourceFolder),['Drawings','Models']);
});
test('only active ACC RFI workflows exempt arbitrary attachments',async()=>{
 assert.equal(isRfiWorkflow({name:'RFI_REVIEW',status:'ACTIVE'}),true);
 assert.equal(isRfiWorkflow({name:'RFI_REVIEW',status:'INACTIVE'}),false);
 assert.equal(isRfiWorkflow({name:'ARX_STR_REVIEW',status:'ACTIVE'}),false);
 const a=new ReviewAPS({});
 a.contents=async id=>id==='top'?[{type:'folders',name:'Site notes',id:'sub'}]:[{type:'items',name:'Site photo.jpg',version:'v1',id:'pic'}];
 assert.equal((await a.inputs('top'))[0].sourcePath,'Site notes');
 const f=await a.inputs('top',true);
 assert.equal(fileChecks(entries,f)[0].issue,'Not in the MIDP');
 assert.equal(rfiPlan(f,{stage:'42',asset:'USA',revision:'R00'}).rfi,true);
 assert.equal(f[0].type,'Attachments');
});
test('mixed package uses separate folders and copies only the versions approved in ACC',async()=>{
 const model=name.replace('ST200-DWG','BM012-BNM').replace('000001','900001');
 const report=name.replace('ST200-DWG','ST200-RPR');
 const rows=[...entries,{...entries[0],name:model,formats:['.ifc','.rvt']},{...entries[0],name:report,formats:['.pdf']}];
 const sources=[...structuredClone(files),{name:model+'-R00.rvt'},{name:model.replace('BNM','BGM')+'-R00.ifc'},{name:report+'-R00.pdf'}];
 assert.ok(fileChecks(rows,sources).every(c=>!c.issue));
 assert.equal(fileChecks(rows,[sources[3],{name:model+'.ifc'}])[1].issue,'Duplicate file format');
 assert.match(checkOverlap(sources,[{status:'OPEN',files:[{name:model+'.ifc'}]}])[0].issue,/open review/);
 const p=packagePlan(rows,sources);
 assert.equal(p.documents.length,3);assert.deepEqual(p.issues,[]);
 const j={...job,files:sources.map((f,i)=>({...f,source:'4.1/'+f.type,target:'4.2/'+f.type,version:'v'+i}))};
 assert.throws(()=>reviewPayload(j),/mixed package/);
 j.workflow={...job.workflow,copyFilesOptions:{enabled:false}};
 assert.equal(reviewPayload(j).fileVersions.length,5);
 const copies=[];
 const a={review:async()=>({status:'OPEN'}),versions:async()=>j.files.map(f=>({urn:f.version,approveStatus:{value:'APPROVED'}})),
  contents:async folder=>copies.filter(c=>c.folder===folder),
  copy:async(folder,version,name)=>{const record={folder,version:'new-'+version,name};copies.push(record);return record}};
 await checkDecision(j,a,()=>{});assert.equal(copies.length,0);
 a.review=async()=>({status:'CLOSED',approvedAt:'2026-12-17'});
 await checkDecision(j,a,()=>{});
 assert.deepEqual(copies.map(c=>c.folder),['4.2/Drawings','4.2/Drawings','4.2/Models','4.2/Models','4.2/Reports']);
 assert.deepEqual(j.notifications.map(n=>n.status),['pending','pending']);
});
test('use stored folder name when ACC has a different display name',async()=>{
 const a=new ReviewAPS({});
 a.call=async()=>({data:[{type:'folders',attributes:{displayName:'4.0 Review',name:'4.0_Review'}}]});
 assert.equal((await a.contents('root'))[0].name,'4.0_Review');
});
test('review pilot warns about incomplete or ambiguous MIDP entries and blocks unsafe routes',()=>{
 const p=packagePlan(entries,files,'R00');
 assert.equal(p.documents.length,1);assert.deepEqual(p.issues,[]);
 assert.equal(p.paths[0].join('/'),'4.0_Review/4.1_Issued_For_Review/4.1.2_RIBA_4_Technical_Design/4.1.2.2_Structure/USA/R00');
 assert.equal(p.paths[1][1],'4.2_Approved_Review');
 assert.match(packagePlan(entries,files.slice(0,1),'R00').warnings[0].issue,/DWG/);
 assert.throws(()=>packagePlan(entries,files,'R01'),/Revision/);
 assert.throws(()=>packagePlan(entries,[files[0],files[0]],'R00'),/Duplicate/);
 assert.equal(packagePlan(entries.concat(entries),files,'R00').warnings[0].issue,'Multiple MIDP entries');
 const overlaps=checkOverlap(files,[
  {id:'7',status:'OPEN',files:[{name:name+'.pdf'},{name:name+'-R01.dwg'}]},
  {id:'8',status:'OPEN',files:[{name:name+'.dwg'}]},
  {id:'9',status:'VOID',files:[{name:name+'.pdf'}]}
 ]);
 assert.deepEqual(overlaps.map(w=>[w.reviewNumber,w.numbers]),[['7',[name]],['8',[name]]]);
 assert.throws(()=>sourceFolder('https://other.test/test'));
 const urn='urn:adsk.wipemea:fs.folder:co.abc';assert.equal(sourceFolder(accLink(urn)),urn);
 assert.throws(()=>sourceFolder(accLink(urn).replace('e80ed','a80ed')));
});
test('no wrong folder overrides, no approval on open, mixed, superseded or unverified files',async()=>{
 assert.deepEqual(reviewPayload(job).workflowOptions.copyFilesOptions,{folderUrn:'4.2'});
 assert.throws(()=>reviewPayload({...job,workflow:{copyFilesOptions:{enabled:true,folderUrn:'wrong'}}}));
 const versions=files.map(f=>({urn:f.version,approveStatus:{value:'APPROVED'}})),r={status:'CLOSED',approvedAt:'2026-12-10'};
 assert.equal(approvalResult(job,{...r,status:'OPEN'},versions),'hold');
 assert.equal(approvalResult(job,r,versions.slice(1)),'hold');
 assert.equal(approvalResult(job,r,[versions[0],{...versions[1],approveStatus:{value:'REJECTED'}}]),'returned');
 const a={review:async()=>r,versions:async()=>versions,contents:async()=>files};
 const j=structuredClone(job);
 await checkDecision(j,a,()=>{});assert.equal(j.state,'approved');assert.equal(j.notifications.length,2);
 const k=structuredClone(job);k.workflow.copyFilesOptions.enabled=false;
 const copies=[];await checkDecision(k,{...a,contents:async()=>copies,copy:async(folder,version,name)=>{assert.equal(folder,'4.2');copies.push({name,version});return {version}}},()=>{});
 assert.deepEqual(copies.map(f=>f.version),['v0','v1']);assert.equal(k.state,'approved');
 await assert.rejects(stageFile({tip:async()=>({id:'v2'})},job,{sourceId:'s',sourceVersion:'v1'}),/changed/);
});
test('preview never creates folders, live creates missing children only',async()=>{
 const a=new ReviewAPS({});a.root='root';let n=0;
 a.contents=async id=>id==='root'?[{type:'folders',name:'4.0_Review',id:'4'}]:id==='4'?[{type:'folders',name:'4.1_Issued_For_Review',id:'4.1'}]:[];
 a.call=async(p,m,b)=>{assert.equal(m,'POST');assert.equal(b.data.type,'folders');return {data:{id:'new'+(++n)}}};
 const plan=packagePlan(entries,files,'R00');
 assert.equal((await a.route(plan.paths[0],plan.aliases)).missing.length,4);
 assert.equal(n,0);assert.equal((await a.route(plan.paths[0],plan.aliases,true)).id,'new4');
 await assert.rejects(a.route(plan.paths[1],plan.aliases,true),/root/);
});
test('service only creates missing, reviewed descendants and never recreates a missing ancestor',async()=>{
 const plan=packagePlan(entries,files,'R00'),a=new ReviewAPS({});
 a.root='root';
 const tree=new Map(),posts=[];
 a.contents=async id=>tree.get(id)||[];
 a.call=async (path,verb,payload)=>{
  assert.equal(path,a.base+'/folders');assert.equal(verb,'POST');
  const name=payload.data.attributes.name,parent=payload.data.relationships.parent.data.id;
  const data={id:'new'+posts.length,type:'folders',name};
  posts.push(name);
  tree.set(parent,[...tree.get(parent)||[],data]);
  return {data};
 };
 const parts=plan.paths[0];
 let id=a.root;
 for(const [index,name] of parts.slice(0,4).entries()){
  const child={name,id:'existing'+index,type:'folders'};
  tree.set(id,[child]);id=child.id;
 }
 const reviewed=await a.route(parts,plan.aliases);
 reviewed.types={Drawings:{name:'Drawings'}};
 await assert.rejects(ensureReviewFolders(a,plan,1,reviewed),/Unverified/);
 await assert.rejects(ensureReviewFolders(a,plan,0,{...reviewed,types:{Other:{name:'Other'}}}),/Unverified/);
 const parent=tree.get('existing2');
 tree.delete('existing2');
 await assert.rejects(ensureReviewFolders(a,plan,0,reviewed),/no longer visible/);
 tree.set('existing2',[{...parent[0],id:'different'}]);
 await assert.rejects(ensureReviewFolders(a,plan,0,reviewed),/changed/);
 tree.set('existing2',parent);
 assert.deepEqual(posts,[]);
 const made=await ensureReviewFolders(a,plan,0,reviewed);
 assert.equal(made.types.Drawings,'new2');
 assert.deepEqual(await ensureReviewFolders(a,plan,0,reviewed),made);
 assert.deepEqual(posts,['USA','R00','Drawings']);
});
test('owner session and same-origin POST are mandatory',async()=>{
 const url='https://example.com/api/review-pilot/begin';
 for(const owner of [false,true])assert.equal((await pilotRoute({env:{}},new Request(url,{method:'POST',headers:{Origin:'https://other.test'}}),owner)).status,403);
 assert.equal((await pilotRoute({env:{}},new Request('https://example.com/admin/review-pilot'),false)).status,303);
});
