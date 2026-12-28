import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {reviewWorkflowOptions,discipline}=createRequire(import.meta.url)('../core.js');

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
