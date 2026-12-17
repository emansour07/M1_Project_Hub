import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryScope,filterDeliveryMonitor,stageQuantities,packageRow,stageCellRows,STAGE_MEASURES,STAGE_SCOPES} from '../delivery-monitor-core.mjs';
import {midpScope} from '../midp-export-scope.mjs';
import {createStageWorkbook} from '../delivery-monitor-xlsx.mjs';
import {excelFilename} from '../excel-filename.mjs';

const row=(scopeId,stage)=>({stage,scopeId,projectStage:stage,region:scopeId.split('-')[0],discipline:'STR',name:'M1-102-SAP-USA-'+stage+'-ST201-DWG-XX-000001'});
const rows=[row('Island-G01','22'),row('Island-G01','32'),row('Island-G01','42'),row('Island-A33','42'),row('Island-A33','05'),row('Island-EW-UTL','32'),row('Project-GEN','XX')];
test('stage table and MIDP share the asset-specific original/additional split',()=>{
 for(const r of rows)assert.equal(deliveryScope(r),midpScope(r));
 const summary=stageQuantities([...rows,{isUnmapped:true}]);
 assert.deepEqual([summary.total.original.planned,summary.total.additional.planned,summary.total.total.planned],[2,5,7]);
 assert.deepEqual(summary.stages.map(r=>[r.stage,r.original.planned,r.additional.planned]),[['22',0,1],['32',0,2],['42',1,1],['05',1,0],['XX',0,1]]);
 assert.equal(deliveryScope(packageRow({...rows[2],sourceName:'M1_TIDP_GEN.xlsx'})),'original');
 assert.equal(deliveryScope(row('Project-ATM-GEN','05')),'additional');
 assert.deepEqual(filterDeliveryMonitor(rows,{deliveryScope:['additional'],stage:['42'],region:['Island'],discipline:['STR']}),[rows[3]]);
 assert.deepEqual(filterDeliveryMonitor(rows,{deliveryScope:['original','additional']}),rows);
 assert.equal(deliveryScope(packageRow({...rows[3],sourceName:'M1_TIDP_GEN.xlsx'})),'additional');
 assert.equal(filterDeliveryMonitor([{isUnmapped:true}],{deliveryScope:['original']}).length,0);
});
test('stage download retains repeated TIDP numbers and includes filtered totals, source rows and scope in the filename',()=>{
 const source=[{...rows[3],row:23,sheet:'STR'},{...rows[3],row:24,sheet:'STR'}];
 const name=excelFilename('Deliverables_by_Stage',{date:'2026-12-17',filters:{deliveryScope:['additional'],stage:['42']}});
 assert.match(name,/Additional-Scope_RIBA4-42/);
 const book=createStageWorkbook(source,'2026-12-17','Island',name);
 assert.equal(book.fileName,name);
 const sheet=i=>book.files['xl/worksheets/sheet'+i+'.xml'];
 assert.match(sheet(1),/SUBTOTAL\(109,H5:H5\)<\/f><v>2<\/v>/);
 assert.match(sheet(2),/r="H5"[^>]*><v>2<\/v>/);
 assert.match(sheet(2),/SUBTOTAL\(109,H5:H5\)<\/f><v>2<\/v>/);
 assert.equal(sheet(3).split(source[0].name).length-1,2);
 assert.match(sheet(3),/r="O5"[^>]*><v>24<\/v>/);
 assert.throws(()=>createStageWorkbook([]),/No matching/);
});

test('P, A and D count once per selected deliverable even with multiple reviews and returns',()=>{
 const source=[
  {...rows[2],arxReviews:[{id:'10'},{id:'21'}],sapacDate:'2026-12-01',state:'returned'},
  {...rows[3],maceOnly:true,maceDate:'2026-12-05',internalDate:'2026-12-02'},
  {...rows[3],sapacDate:'2026-12-07',state:'approved'},
  {...rows[3],arxReviews:[{id:'10'}]},
  {...rows[2],isUnmapped:true,arxReviews:[{id:'12'}]}
 ];
 const {stages,total}=stageQuantities(source,{arxReviews:true,logs:[{stage:'arxSapac'}]});
 assert.equal(stages.length,1);
 assert.deepEqual(total.original,{planned:1,available:1,delivered:1});
 assert.deepEqual(total.additional,{planned:3,available:1,delivered:1});
 assert.deepEqual(stages[0].total,{planned:4,available:2,delivered:2});
 assert.deepEqual(total.total,stages[0].total);
 const book=createStageWorkbook(source,'2026-12-17','Combined');
 const xml=book.files['xl/worksheets/sheet1.xml'];
 assert.match(xml,/mergeCell ref="B3:D3"/);
 assert.match(xml,/SUBTOTAL\(109,J5:J5\)<\/f><v>2<\/v>/);
 assert.match(book.files['xl/worksheets/sheet3.xml'],/10, 21/);
});
test('each stage, scope and footer quantity opens the same MIDP rows, including repeated numbers and undated entries',()=>{
 const source=[
  {...rows[2],arxReviews:[{id:1},{id:2}],sapacDate:'2026-12-11',state:'returned'},
  {...rows[2],arxReviews:[{id:3}]},
  {...rows[3],maceOnly:true,maceDate:'2026-12-10'},
  {...rows[4],sapacDate:'2026-12-12'},rows[6],
  {...rows[2],isUnmapped:true,sapacDate:'2026-12-11'}
 ];
 for(const filters of [{},{deliveryScope:['additional']},{stage:['42']},{inArxReviews:['yes']}]){
  const selected=filterDeliveryMonitor(source,filters);
  const {stages,total}=stageQuantities(selected);
  for(const group of [...stages,total])for(const scope of STAGE_SCOPES)for(const measure of STAGE_MEASURES){
   const drill=stageCellRows(selected,{stage:group.stage,scope,measure});
   assert.equal(drill.length,group[scope][measure]);
  }
 }
 assert.deepEqual(stageCellRows(source,{stage:'42',scope:'original',measure:'available'}),source.slice(0,2));
 assert.deepEqual(stageCellRows(source,{scope:'total',measure:'delivered'}),[source[0],source[3]]);
 assert.deepEqual(stageCellRows(source,{scope:'total',measure:'delivered'},{}),[]);
});
test('unavailable sources are distinct from verified zero ARX and SAPAC counts',()=>{
 assert.deepEqual(stageQuantities(rows,{arxReviews:false,logs:[]}).total.total,{planned:7,available:null,delivered:null});
 assert.deepEqual(stageQuantities(rows,{arxReviews:true,logs:[{stage:'arxSapac'}]}).total.total,{planned:7,available:0,delivered:0});
});
