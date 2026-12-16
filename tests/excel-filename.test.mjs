import test from 'node:test';
import assert from 'node:assert/strict';
import {excelFilename,trackerPreviewFilename} from '../excel-filename.mjs';
const date='2026-12-16';
test('package names describe real selection, quantity and combination',()=>{
 const input={date,count:1,completed:true,filters:{region:['Island'],stage:['05'],asset:['Island-A33'],discipline:['STR'],state:['submitted','approved','mace']}};
 assert.equal(excelFilename('Packages',input),'M1_Packages_Completed_Island_RIBA5-05_USA_STR_1-package_2026-12-16.xlsx');
 assert.equal(excelFilename('Packages',{date,count:8,combine:true,completed:true}),'M1_Packages_Combined-Assets_Completed_8-packages_2026-12-16.xlsx');
 assert.equal(excelFilename('Packages',{date,count:703}),'M1_Packages_All_703-packages_2026-12-16.xlsx');
});
test('delivery register distinguishes APS, matching mode, workflow and searches',()=>{
 const input={date,filters:{inArxReviews:['yes'],actualOriginator:['ATM'],q:'Duct/pipe: 12?'},workflow:'27',mode:'mapped'};
 assert.equal(excelFilename('Delivery_Register',input),'M1_Delivery_Register_In-ARX-Reviews_Mapped_Review-27_ATM_Search-Duct-pipe-12_2026-12-16.xlsx');
 assert.match(excelFilename('ATM_to_ARX_Reviews',{date,filters:{from:'2026-12-01',to:'2026-12-10',status:'OPEN'}}),/Submitted-2026-12-01-to-2026-12-10_OPEN/);
});
test('controlled MIDP number stays intact and filtered extracts show scope and dates',()=>{
 const number='M1-FXX-SAP-XXX-XX-GB001-MDP-XX-000001';
 assert.equal(excelFilename('MIDP',{date,filters:{q:'',stage:[]}}),number+'.xlsx');
 assert.equal(excelFilename('MIDP',{date,scope:'additional',filters:{stage:['32'],start:date}}),number+'_Additional_Scope_RIBA3-32_Planned-from-2026-12-16_2026-12-16.xlsx');
 assert.equal(excelFilename('MIDP',{date,scope:'original'}),number+'_Original_Scope.xlsx');
});
test('long selections are distinguishable, safe and bounded',()=>{
 const get=id=>excelFilename('Delivery_Status',{date,filters:{asset:['A','B','C','D',id],q:'<>*?":/\\|'+('x'.repeat(600))},sections:['Discipline'.repeat(20)]});
 assert.notEqual(get('X'),get('Y'));assert.ok(get('X').length<=175);assert.doesNotMatch(get('X'),/[<>*?":/\\|]/);
 assert.match(get('X'),/_2026-12-16\.xlsx$/);
});
test('proposed tracker filename identifies the draft and its Dubai date',()=>{
 const name=trackerPreviewFilename({createdAt:Date.parse('2026-12-15T22:00:00Z'),name:'M1 / Duct',id:'0199ccee-3'});
 assert.equal(name,'M1_Tracker_Proposed_M1-Duct_2026-12-16_0199ccee.xlsx');
});
