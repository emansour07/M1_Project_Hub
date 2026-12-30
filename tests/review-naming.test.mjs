import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {descriptionOptions,mainDisciplines,reviewDetails,workflowChoice,utilityCodes} from '../review-routing.mjs';
import {packagePlan,reviewPayload} from '../review-pilot-core.mjs';
import {networks} from '../review-utilities.mjs';
import {prepare} from '../review-pilot.mjs';

const form=readFileSync(new URL('../cloudflare/review-pilot.html',import.meta.url),'utf8');
const input={company:'ARX',descriptionChoices:[3,1],otherDescription:'ignore unchecked text'};
const route=(branch,extra={})=>({parcel:'102',asset:'USB',stage:'42',revision:'R00',documents:[],
 paths:[['4.0','4.1','RIBA 4','4.1.2.1_'+branch]],...extra});
const workflow=name=>({name,id:name,status:'ACTIVE',steps:[],copyFilesOptions:{enabled:false}});

test('eight ordered descriptions, explicit Others and bounded names',()=>{
 const boxes=[...form.matchAll(/<input type="checkbox" value="(\d)"[^>]*><small>\d<\/small><span>([^<]+)<\/span>/g)];
 assert.deepEqual(boxes.map(m=>m[2]),descriptionOptions);
 assert.deepEqual(boxes.map(m=>Number(m[1])),[1,2,3,4,5,6,7,8]);
 const plan=route('Structure');
 const details=p=>reviewDetails(plan,{...input,...p});
 assert.equal(details({}).name,'04_102_ARX_USB_STR_Drawings + Models_R00');
 assert.equal(details({company:'ATM',descriptionChoices:[8,2,6],otherDescription:'   Pile _  notes '}).name,
  '04_102_ATM_USB_STR_Calculations + DBR + Pile notes_R00');
 assert.equal(details({descriptionChoices:[4,7,5]}).description,'CRS + General report + Technical note');
 assert.equal(details({descriptionChoices:[8],otherDescription:'a'.repeat(220)}).description.length,220);
 for(const descriptionChoices of [[],[0],[1,1],[9],['2'],[1.5],null])assert.throws(()=>details({descriptionChoices}),/description/i);
 assert.throws(()=>details({descriptionChoices:[1,8],otherDescription:'  _  '}),/Others/);
 assert.throws(()=>details({descriptionChoices:[1,8],otherDescription:'x'.repeat(215)}),/220/);
 assert.throws(()=>details({company:'SAP'}),/ARX/);
});
test('company and main discipline suggest only an active matching template without rerouting ACC folders',()=>{
 const codes=new Set();
 for(const [folder,code] of Object.entries({Architecture:'ARC',Structure:'STR',Electrical:'MEP',Mechanical:'MEP',
  Plumbing:'MEP',Fire_Fighting:'MEP',Low_Current_ICT_Security:'MEP',BMS:'MEP',Earthworks:'EW',Utilities:'UTL',
  Roads:'ROD',Geotechnical:'GEO',Hydrology:'HYD',Landscaping:'LAN',Marine:'MAR',General_Reports:'GEN','Fire_&_Life_Safety':'FLS'})){
  codes.add(code);
  const plan=route(folder,{parcel:'121',asset:'WT2',stage:'05',revision:'R02'});
  const choices=mainDisciplines.flatMap(key=>['ARX','ATM'].map(p=>workflow(p+'_'+key)));
  for(const company of ['ARX','ATM']){
   const p={...input,company,descriptionChoices:[1]};
   const d=reviewDetails(plan,p);
   assert.equal(d.name,'05_121_'+company+'_WT2_'+code+'_Drawings_R02');
   assert.equal(workflowChoice(choices,plan,p,d.discipline).suggested,company+'_'+code);
   assert.ok(plan.paths[0].at(-1).endsWith('_'+folder));
  }
 }
 assert.deepEqual(codes,new Set(mainDisciplines));
 const catalog=['ARX_ARC','ARX_ARCH_REVIEW','ATM_ARC'].map(workflow);
 const choose=()=>workflowChoice(catalog,route('Architecture'),input,'ARC');
 assert.equal(choose().suggested,'ARX_ARC');
 assert.deepEqual(choose().options.map(w=>w.id),['ARX_ARC','ARX_ARCH_REVIEW']);
 catalog[0].status='INACTIVE';assert.equal(choose().suggested,'ARX_ARCH_REVIEW');
});
test('ESU keeps the asset and uses a network code in the title, but routes as UTL',()=>{
 for(const discipline of ['DUT','WUT']){
  const group={discipline,scopeId:'Island-EW-UTL'};
  for(const [utility] of networks(group)){
   const code=utilityCodes[utility];assert.ok(code);
   const plan=route('Utilities',{...group,asset:'ESU',utility});
   const d=reviewDetails(plan,input);
   assert.equal(d.name,'04_102_ARX_ESU_'+code+'_Drawings + Models_R00');
   assert.equal(workflowChoice([workflow('ARX_UTL')],plan,input,d.discipline).id,'ARX_UTL');
  }
 }
 const pond=route('Utilities',{asset:'SWP',parcel:'121',utility:'Stormwater Pond'});
 assert.equal(reviewDetails(pond,input).name,'04_121_ARX_SWP_UTL_Drawings + Models_R00');
 const rfi=route('RFI',{rfi:true,asset:'SITE_A',parcel:''});
 assert.throws(()=>reviewDetails(rfi,input),/parcel/);
 assert.equal(reviewDetails(rfi,{...input,rfiParcel:'FXX'}).name,'04_FXX_ARX_SITE-A_RFI_Drawings + Models_R00');
});
test('signed preview and review body agree, the original SAP file is preserved and editing invalidates confirmation',async()=>{
 const name='M1-102-SAP-ESU-42-DU631-DWG-XX-000001';
 const entries=[{name,scopeId:'Island-EW-UTL',discipline:'DUT',description:'MEDIUM VOLTAGE LAYOUT',formats:['.pdf']}];
 const files=[{name:name+'-R00.pdf',size:35}];
 const p={...input,company:'ATM',files,name:'ignored',description:'ignored'};
 const w=workflow('ATM_UTL');
 const env={readProject:async k=>k==='midp'?{entries}:{current:{reviews:[{status:'CLOSED'}]}}};
 const reader={workflows:async()=>[w],workflow:async()=>w,route:async actual=>({actual,id:actual[1],missing:[]}),
  managers:async()=>['k','d'].map(key=>({key,options:[{email:key+'@example.test'}]})),typeFolder:async(parent,type)=>({id:parent+'/'+type,name:type}),contents:async()=>[]};
 const a=await prepare(env,reader,p);
 assert.equal(a.name,'04_102_ATM_ESU_MV_Drawings + Models_R00',a.reason);
 assert.equal(a.files[0].name,files[0].name);
 assert.equal(a.reviewFields.company,'ATM');assert.equal(a.notes,'Drawings + Models');
 assert.deepEqual(a.reviewFields.descriptionChoices,[1,3]);
 assert.equal(a.reviewFields.otherDescription,'');
 assert.equal(reviewPayload(a).name,a.name);
 assert.equal(a.plan.paths[0].at(-2),'Medium Voltage');
 assert.equal(a.plan.paths[1].at(-2),'Medium Voltage');
 const b=await prepare(env,reader,{...p,descriptionChoices:[1]});
 assert.ok(a.signature&&b.signature&&a.signature!==b.signature);
 const hydro=packagePlan([{...entries[0],scopeId:'Island-A36',discipline:'HYD',name:name.replace('ESU','USB')}],
  [{name:files[0].name.replace('ESU','USB')}]);
 assert.match(hydro.paths[0][3],/_Hydrology$/);
});
