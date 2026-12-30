import test from 'node:test';
import assert from 'node:assert/strict';
import {fileChecks,packagePlan} from '../review-pilot-core.mjs';
import {checkOverlap,prepare} from '../review-pilot.mjs';

const name='M1-102-SAP-CRA-42-AR000-DWG-XX-000001';
const entries=[{name,scopeId:'Island-A48',discipline:'ARCH',formats:['.pdf','.dwg']}];
const files=(...names)=>names.map(name=>({name,size:20}));
const drawing=name+'-R00.pdf',dwg=name+'-R00.dwg',binder='CRA_BinDer01.PdF';
const env={readProject:async k=>k==='midp'?{entries}:{current:{reviews:[{status:'OPEN',id:1,files:[{name:binder}]}]}}};
const w={id:'w',name:'ARX_ARCH_REVIEW',status:'ACTIVE',steps:[],copyFilesOptions:{enabled:true,allowOverride:true}};
const a={workflows:async()=>[w],workflow:async()=>w,route:async actual=>({actual,id:actual[1],missing:[]}),
 managers:async()=>['a','b'].map(key=>({key,options:[{email:key+'@example.test'}]})),typeFolder:async(parent,type)=>({id:parent+'/'+type,name:type}),contents:async()=>[]};
const base={company:'ARX',description:'Drawings'};

test('binder PDF travels in both Drawings folders without affecting MIDP, workflow or warning totals',async()=>{
 const p={...base,files:files(binder,drawing,dwg)};
 const r=await prepare(env,a,p);
 assert.equal(r.name,'04_102_ARX_CRA_ARC_Drawings_R00',r.reason);
 assert.deepEqual(r.plan.warnings,[]);
 assert.deepEqual(r.plan.issues,[]);
 assert.deepEqual(r.checks.map(c=>c.name),[drawing,dwg]);
 assert.equal(r.plan.documents.filter(d=>!d.binder).length,1);
 assert.equal(r.files.length,3);
 assert.equal(r.files[0].type,'Drawings');
 assert.ok(r.routes.every(r=>r.types.Drawings));
 assert.deepEqual(checkOverlap(p.files,[{status:'OPEN',id:10,files:[{name:binder}]}]),[]);
});
test('binder-only packages request routing and retain filename and duplicate safety checks',async()=>{
 const p={...base,files:files('Binder.pdf')};
 const result=await prepare(env,a,p);
 assert.equal(result.needsDestination,true);
 assert.deepEqual(result.guide.unknown,[]);
 const manual=await prepare(env,a,{...p,destination:'Island-A48/42/ARCH',revision:'R00'});
 assert.deepEqual(manual.plan.warnings,[]);
 assert.equal(manual.files[0].type,'Drawings');
 assert.throws(()=>packagePlan(entries,files(drawing,binder,binder)),/Duplicate file/);
 assert.throws(()=>packagePlan(entries,files(drawing,'../binder.pdf')),/invalid ACC/);
});
test('ordinary PDFs, non-PDF binders and missing drawing formats still warn',()=>{
 const checks=fileChecks(entries,files('Binder.docx','Combined.pdf','binder.PDF.exe','site_Binder_1.pdf'));
 assert.deepEqual(checks.map(c=>c.issue),Array(3).fill('Not in the MIDP'));
 const plan=packagePlan(entries,files(dwg,binder));
 assert.equal(plan.warnings[0].issue,'Missing .PDF');
});
