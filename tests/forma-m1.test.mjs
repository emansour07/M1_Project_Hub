import test from 'node:test';import assert from 'node:assert/strict';import {mapFormaReview} from '../forma.mjs';
test('M1 review workflow labels resolve to discipline names',()=>{
 for(const [name,discipline] of [['M1_ARCH_REVIEW','Architecture'],['ARX_GEO_REVIEW','Geotechnical'],['ARX_ROD_REVIEW','Roads'],['ARX_UTL_REVIEW','Utilities'],['ATM_RIBA_2_REVIEW_MARINE','Marine']]){
  const r=mapFormaReview({id:'a',sequenceId:1,name:'Package',status:'OPEN'},{name,steps:[]},[]);assert.equal(r.discipline,discipline);
 }
});

test('Forma preserves the original workflow and uses the title only for unknown templates',()=>{
 const structure='04_102_ARX_USB_STR_Drawings + Models_R00',utility='04_102_ATM_ESU_MV_Models_R01';
 for(const [name,workflow,expected] of [
  [structure,'M1_Express_Submission','Structure'],[utility,'M1_Express_Submission','Utilities'],
  [structure,'ATM_MEP_REVIEW','MEP'],[utility,'ARX_STR','Structure'],['Historical title','Custom','Custom']
 ]){
  const r=mapFormaReview({id:'a',sequenceId:1,name,status:'OPEN'},{name:workflow,steps:[]},[]);
  assert.equal(r.name,name);
  assert.equal(r.workflow,workflow);
  assert.equal(r.discipline,expected);
 }
});
