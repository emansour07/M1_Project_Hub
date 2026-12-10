import test from 'node:test';
import assert from 'node:assert/strict';
import {disciplineCodeCheck,buildDeliveryMonitor} from '../delivery-monitor-core.mjs';
import {namingReference} from '../naming-reference-data.mjs';
const row=(code,tab,scopeId='Island-G01')=>({id:code+tab,name:`M1-102-SAP-G01-42-${code}-DWG-XX-000001`,discipline:tab,sheet:tab,scopeId});
test('dedicated CHW and signage tabs are valid; fire-alarm code is valid on ELV',()=>{
 const codes=namingReference.groups.flatMap(g=>g.values);
 assert.match(codes.find(r=>r.code==='EL424').description,/Fire Alarm/);
 assert.match(codes.find(r=>r.code==='SW721').description,/Signages.*Wayfinding/);
 for(const [code,tab] of [['CW601','CHW'],['CW607','CHW'],['SW721','SWD'],['EL424','ELV']])assert.equal(disciplineCodeCheck(row(code,tab)).result,'ok');
 for(const [code,tab] of [['CW601','CVL'],['SW721','STR'],['EL401','ELV'],['ST200','ARCH']])assert.equal(disciplineCodeCheck(row(code,tab)).result,'wrong');
 const result=buildDeliveryMonitor({midp:{source:{},entries:[row('CW601','CHW')]}}).rows[0];
 assert.equal(result.discipline,'MECH');assert.equal(result.listedTab,'CHW');assert.equal(result.codeCheck,'ok');
});
test('General company tabs are not treated as engineering discipline errors',()=>{
 assert.equal(disciplineCodeCheck(row('ST200','ARX','Project-GEN')).result,'not-applicable');
 assert.equal(disciplineCodeCheck(row('ST200','ATM','Project-ATM-GEN')).result,'not-applicable');
 assert.equal(disciplineCodeCheck(row('ST200','ARCH','Project-GEN')).result,'wrong');
});
