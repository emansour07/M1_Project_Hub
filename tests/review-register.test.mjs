import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {reviewWorkflowOptions,discipline,parseWorkbook}=createRequire(import.meta.url)('../core.js');

test('register retains individual workflow names when disciplines match',()=>{
 const names=['ARX_STR_REVIEW','ATM_STR_REVIEW','Z-DIZAYN_STR_REVIEW','ATM_STR_REVIEW ','M1_GEO_REVIEW','ARX_GEO_REVIEW','M1_Express_Submission'];
 const rows=names.map(workflow=>({workflow}));
 const counts=new Map(reviewWorkflowOptions([...rows,{workflow:null},{workflow:' '}]));
 assert.equal(counts.size,6);
 assert.equal(counts.get('ATM_STR_REVIEW'),2);
 assert.equal(counts.get('ARX_STR_REVIEW'),1);
 assert.equal(counts.get('Z-DIZAYN_STR_REVIEW'),1);
 assert.equal(counts.get('ARX_GEO_REVIEW'),1);
 assert.equal(counts.get('M1_GEO_REVIEW'),1);
 assert.equal([...counts.values()].reduce((a,b)=>a+b,0),names.length);
 assert.equal(discipline(names[0]),discipline(names[1]));
 assert.equal(discipline(names[4]),discipline(names[5]));
 assert.equal(discipline('ATM_MEP_REVIEW'),'MEP');
 assert.equal(discipline('ARX_GENERAL-REPORT_REVIEW'),'General reports');
 assert.equal(discipline('M1_Express_Submission'),'Unspecified');
 assert.deepEqual(reviewWorkflowOptions([{workflow:'Future & new template'}]),[['Future & new template',1]]);
});

const structure='04_102_ARX_USB_STR_Drawings + Models_R00';
const utility='04_102_ATM_ESU_MV_Models_R01';
const generic='M1_Express_Submission';
test('discipline templates take priority over title hints and retain their own workflow filters',()=>{
 const codes={
  ARC:'Architecture',STR:'Structure',MEP:'MEP',EW:'Earthworks',ROD:'Roads',UTL:'Utilities',
  LAN:'Landscape',MAR:'Marine',GEO:'Geotechnical',HYD:'Hydrology',FLS:'Fire & life safety',GEN:'General reports',RFI:'RFI'
 };
 for(const [code,label] of Object.entries(codes)){
  for(const template of [code,'ARX_'+code,'ATM_'+code,'ARX_'+code+'_REVIEW']){
   assert.equal(discipline(template,utility),label,template);
  }
  assert.equal(discipline(generic,structure.replace('_STR_','_'+code+'_')),label,code);
 }
 assert.equal(discipline('ARX_EWK_REVIEW'),'Earthworks');
 assert.equal(discipline('ATM_MECH_REVIEW',structure),'Mechanical');
 assert.equal(discipline('ARX_GENERAL_REPORT_REVIEW',structure),'General reports');
 assert.deepEqual(reviewWorkflowOptions([{workflow:'ATM_STR'},{workflow:'ARX_STR'}]),[['ARX_STR',1],['ATM_STR',1]]);
});

test('the register falls back to complete titles and restricts utility network codes to ESU',()=>{
 for(const code of ['MV','LV','ICT','SL','TE','CW','FF','FD','SD','WS','WW']){
  const title=utility.replace('_MV_','_'+code+'_');
  assert.equal(discipline(generic,title),'Utilities',code);
  assert.equal(discipline(generic,title.replace('_ESU_','_USB_')),'Unspecified',code);
 }
 assert.equal(discipline(null,'02_121_ATM_ESC_EW_Drawings_R02'),'Earthworks');
 assert.equal(discipline(generic,'03_FYY_ARX_SS1_MAR_Models_R00'),'Marine');
 assert.equal(discipline(generic,'05_FXX_ARX_AREA-1_RFI_Attachments_R00'),'RFI');
 for(const title of [
  'ARX_RIBA4_STR_Legacy', 'extra_'+structure,structure+'_extra',structure.slice(0,-1),
  structure.replace('04_','42_'),structure.replace('_102_','_999_'),structure.replace('_ARX_','_SAP_'),
  structure.replace('_USB_','_AREA-1_'),structure.replace('Drawings + Models',' '),
  structure.replace('_STR_','_ABC_STR_'),utility.replace('_MV_','_ZZ_')
 ])assert.equal(discipline(generic,title),'Unspecified',title);
});

test('Excel imports preserve titles and workflow names while assigning disciplines',()=>{
 const rows=[
  ['Status','ID','Review name','Workflow','Next action due','Created on','Finished on','File name','Review status'],
  ['OPEN','1',structure,generic],['OPEN','2',utility,generic],['OPEN','3',structure,'ATM_MEP']
 ];
 const workbook={SheetNames:['Reviews'],Sheets:{Reviews:rows}};
 const {reviews}=parseWorkbook(workbook,{utils:{sheet_to_json:sheet=>sheet}},'Reviews');
 assert.deepEqual(reviews.map(r=>[r.name,r.workflow,r.discipline]),[
  [structure,generic,'Structure'],[utility,generic,'Utilities'],[structure,'ATM_MEP','MEP']
 ]);
});
