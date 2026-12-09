import test from 'node:test';
import assert from 'node:assert/strict';
import {scopeMatch} from '../scope.mjs';
const policy={rows:[1,2].map(n=>({id:'Subsea-SS'+n,code:'SS'+n,zone:'Subsea',name:'Pipeline '+n,aliases:['SS'+n],ambiguous:[],proposed:'SS'+n}))};
test('subsea landfall parcel codes retain the explicit SS1 or SS2 asset',()=>{
 for(const parcel of ['102','121','FYY','YYY'])for(const n of [1,2])assert.equal(scopeMatch({name:`M1-${parcel}-SAP-SS${n}-42-WU630-DWG-XX-700253`},policy)?.id,'Subsea-SS'+n);
 assert.equal(scopeMatch({name:'M1-102-SAP-OUT-42-WU630-DWG-XX-700253'},policy),null);
});
