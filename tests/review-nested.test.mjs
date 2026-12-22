import test from 'node:test';
import assert from 'node:assert/strict';
import {ReviewAPS,accLink} from '../review-pilot-aps.mjs';
import {prepare,stageFile} from '../review-pilot.mjs';

const folder=(id,name=id)=>({id,name,type:'folders'});
const item=(id,name)=>({id,name,version:'v'+id,type:'items'});
const root='urn:adsk.wipemea:fs.folder:co.submission';

test('ordinary and RFI scans read every page beyond ten and every level beyond 96 with the sender token',async()=>{
 for(const rfi of [false,true]){
  let calls=0;
  const a=new ReviewAPS({},false,async (url,options)=>{
   assert.equal(options.headers.Authorization,'Bearer sender');
   const id=Number(new URL(url).pathname.split('/').at(-2));
   const page=Number(new URL(url).searchParams.get('page[number]'));
   calls++;
   if(id<104)return Response.json({data:[{type:'folders',id:String(id+1),attributes:{name:'Any folder '+id}}]});
   return Response.json({data:[{id:'i'+page,type:'items',attributes:{displayName:page+'.jpg'},relationships:{tip:{data:{id:'v'+page}}}}],links:{next:page<11?'more':null}});
  });
  a.bearer='sender';
  const rows=await a.inputs('0',rfi);
  assert.equal(calls,116);
  assert.equal(rows.length,12);
  assert.ok(rows.every(r=>r.sourceFolder==='104'&&r.sourcePath.endsWith('Any folder 103')));
  assert.equal(a.calls,0);
  a.calls=96;
  await assert.rejects(a.call(a.base+'/folders/one','POST',{}),/connection limit/);
 }
});

test('an unavailable branch, cycle, repeated page or missing version cannot silently shorten a package',async()=>{
 const a=new ReviewAPS({});
 a.sourceContents=async id=>{
  if(id==='private')throw Object.assign(Error('Forbidden'),{status:403});
  return [item('visible','one.pdf'),folder('private','Missing access')];
 };
 await assert.rejects(a.inputs(root),e=>e.status===403&&e.message.includes('Missing access'));
 a.sourceContents=async id=>id===root?[folder('other','4.2_Approved_Review')]:[item('ok','a.pdf')];
 assert.equal((await a.inputs(root)).length,1);
 await assert.rejects(a.inputs(root,true,new Map(),true),/includes 4.2/);
 a.sourceContents=async()=>[folder(root)];
 await assert.rejects(a.inputs(root),/repeated folder/);
 a.sourceContents=async()=>[{...item('broken','broken.pdf'),version:null}];
 await assert.rejects(a.inputs(root),/verify a file/);
 a.call=async()=>({data:[{id:'x',type:'folders'}],links:{next:'more'}});
 await assert.rejects(a.contents('cycle'),/incomplete folder/);
});

test('deep links preserve approved-folder detection and ignore discipline-like subfolder names inside a revision',async()=>{
 const a=new ReviewAPS({});
 const path=[...Array(30).fill('Electrical'),'R00','CRA','Architecture','4.1.2_RIBA_4'];
 a.call=async url=>{
  const id=url.split('/').at(-1);
  return {data:{id,attributes:{name:path[id]},relationships:{parent:{data:{id:String(Number(id)+1)}}}}};
 };
 const info=await a.sourceInfo('0');
 assert.equal(info.discipline,'ARC');
 assert.ok(info.ancestorIds.includes('30'));
 path[33]='4.2.2_RIBA_4';
 path.fill('Docs',0,30);
 assert.ok((await a.sourceInfo('0')).approved);
});

function fixture(){
 const entries=['AR000-DWG-XX-000001','BM010-BNM-XX-900001'].map((part,i)=>({
  name:'M1-102-SAP-CRA-42-'+part,scopeId:'Island-A48',discipline:'ARCH',formats:[i?'.rvt':'.pdf']
 }));
 const env={readProject:async k=>k==='midp'?{entries}:{current:{reviews:[{status:'CLOSED'}]}}};
 const p={company:'ARX',description:'Preview',link:accLink(root)};
 const workflow={id:'a',name:'ARX_ARCH_REVIEW',status:'ACTIVE',steps:[],copyFilesOptions:{enabled:true,allowOverride:true}};
 const [drawing,model]=entries.map((e,i)=>item('file'+i,e.name+'-R00'+e.formats[0]));
 const tree={[root]:[folder('nested','Models'),folder('empty'),folder('41/Models','Models in place')],nested:[folder('deeper','Other')],empty:[],deeper:[drawing],'41/Models':[model]};
 const a=Object.assign(new ReviewAPS({}),{
  workflows:async()=>[workflow],workflow:async()=>workflow,
  sourceInfo:async()=>({inReview:true,ancestorIds:[root,'41']}),
  sourceContents:async id=>tree[id],
  route:async parts=>({actual:parts,id:parts[1].startsWith('4.1')?'41':'42',missing:[]}),
  typeFolder:async(id,type)=>({id:id+'/'+type,name:type}),
  contents:async id=>tree[id]||[],
  managers:async()=>['a','b'].map(key=>({key,options:[{email:key+'@example.test'}]}))
 });
 return {a,p,env,tree,drawing,model};
}

test('mixed nested source keeps in-place versions and routes by file type for both 4.1 and 4.2',async()=>{
 const {a,p,env,tree,drawing,model}=fixture();
 const result=await prepare(env,a,p);
 assert.ok(result.plan?.sortByDC,result.reason);
 assert.deepEqual(result.plan.issues,[]);
 assert.equal(result.files[0].sourcePath,'Models / Other');
 assert.equal(result.files[0].type,'Drawings');
 assert.equal(result.files[1].inPlace,true);
 const copies=[];
 for(const f of result.files){
  assert.equal(result.routes[1].types[f.type].id,'42/'+f.type);
  await stageFile(a,{}, {...f,source:result.routes[0].types[f.type].id},{copy:async(...args)=>copies.push(args)});
 }
 assert.deepEqual(copies,[['41/Drawings',drawing.version,drawing.name]]);
 tree[root].push(item('twin',drawing.name));
 const blocked=await prepare(env,a,p);
 assert.ok(blocked.blocked);
 assert.equal(blocked.listed.length,3);
 const chosen={...p,sourceVersions:[drawing.version,model.version]};
 assert.equal((await prepare(env,a,chosen)).files.length,2);
 a.sourceInfo=async()=>({inReview:true,ancestorIds:[root,'wrong-revision']});
 assert.match((await prepare(env,a,chosen)).reason,/differs from its destination/);
 tree['41']=tree[root];tree[root]=[folder('41','R00')];
 assert.equal((await prepare(env,a,chosen)).files.length,2);
 tree.deeper[0]={...drawing,version:'replaced'};
 await assert.rejects(prepare(env,a,chosen),/selected ACC file changed/);
});

test('larger folders list all versions so the user can narrow to one package',async()=>{
 const {a,p,env,tree,drawing}=fixture();
 tree.empty=Array.from({length:99},(_,i)=>item('extra'+i,i+'.pdf'));
 const result=await prepare(env,a,p);
 assert.equal(result.listed.length,101);
 assert.equal(result.blocked,true);
 assert.equal((await prepare(env,a,{...p,sourceVersions:[drawing.version]})).files.length,1);
});
