import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDeliveryMonitor,deliveryPackages,filterDeliveryMonitor,COMPLETED_STATES} from '../delivery-monitor-core.mjs';
import {createPackageWorkbook} from '../delivery-monitor-xlsx.mjs';

function row(scopeId,category,state,extra={}){
 return {scopeId,region:'Island',name:'M1-102-SAP-USA-05-ST201-DWG-XX-000001',discipline:'STR',
  category,state,stage:'05',arxReviews:[{id:1},{id:2}],...extra};
}
const rows=[
 row('Island-A33','Drawings','submitted'),row('Island-A33','Drawings','mace'),
 row('Island-A36','Models','approved',{arxReviews:[]}),row('Island-A33','Reports','returned'),
 row('Island-A33','Specifications','outstanding'),row('Island-A33','Models','progress',{stage:'42',projectStage:'42'}),
 row('Island-A33','Drawings','submitted',{isUnmapped:true})];
test('SWRO plant and intake packages identify the asset and document discipline',()=>{
 const src=[row('Mainland-SWR','Other','progress',{name:'M1-121-SAP-SW1-22-AR000-PRS-XX-700550',stage:'22',scopeName:'SWRO Plant',discipline:'ARCH'}),
  row('Mainland-SIO','Reports','progress',{name:'M1-121-SAP-SWO-22-WU630-RPR-XX-700350',stage:'22',scopeName:'Seawater Intakes and Outfalls (SWRO)',discipline:'WUT'})];
 const {packages}=deliveryPackages(src);
 assert.deepEqual(packages.map(p=>p.cells.slice(4,6)),[['SW1 · SWRO Plant','Architecture (ARCH)'],['SWO · Seawater Intakes and Outfalls (SWRO)','Wet utilities (WUT)']]);
});
test('SWRO package counts and register drill-down use document codes and preserve source tabs',()=>{
 const entries=['GEXXX','WU630','MR756','CS000','LD000','BMXXX','BM024','CV606','GB001','AR000'].map((code,i)=>({
  scopeId:i<6?'Mainland-SIO':'Mainland-SWR',id:String(i),sheet:'WUT',discipline:'WUT',
  name:'M1-121-SAP-'+(i<6?'SWO':'SW1')+'-42-'+code+'-DWG-XX-70000'+i
 }));
 entries.push({...entries[0],id:'other',scopeId:'Mainland-EW-UTL',name:'M1-121-SAP-ESU-42-GEXXX-DCR-XX-700000'});
 const {rows}=buildDeliveryMonitor({midp:{entries}});
 assert.deepEqual(rows.map(r=>r.discipline),['GEN','WUT','MAR','WUT','WUT','WUT','FLS','EWK','GEN','ARCH','WUT']);
 assert.equal(rows[0].listedTab,'WUT');
 assert.ok(entries.every(e=>e.discipline==='WUT')&&rows.every(e=>e.sheet==='WUT'));
 const result=deliveryPackages(rows);
 assert.equal(result.totals[4],entries.length);
 for(const p of result.packages)assert.equal(filterDeliveryMonitor(rows,p.filters).length,p.cells[10]);
 assert.deepEqual(deliveryPackages(entries.map((e,i)=>({...e,stage:'42',region:rows[i].region,category:rows[i].category}))),result);
});
test('review 97 matches both formats of the verified SWO drawing index once without submission credit',()=>{
 const index={id:'index',scopeId:'Mainland-SIO',name:'M1-121-SAP-SWO-22-LD000-DWG-XX-700351',discipline:'MAR',sheet:'MAR',
  description:'INTAKE & OUTFALL PIPELINES CONCEPT DESIGN - DRAWING INDEX'};
 const files=['pdf','dwg'].map(ext=>({name:'M1-FXX-SAP-SWO-22-MR756-DWG-XX-700351-R00.'+ext}));
 const match=entries=>filterDeliveryMonitor(buildDeliveryMonitor({midp:{entries},arxSnapshot:{source:'forma',reviews:[{id:'97',files}]}}).rows,{inArxReviews:['yes']});
 const result=match([index]);
 assert.equal(result.length,1);
 assert.equal(result[0].arxReviews[0].files.length,2);
 assert.ok(!COMPLETED_STATES.includes(result[0].state));
 assert.equal(match([{...index,description:'Different drawing'}]).length,0);
 assert.equal(match([index,{...index,id:'other'}]).length,0);
 assert.equal(match([index,{...index,id:'direct',name:files[0].name.split('-R00')[0]}])[0].id,'direct');
});
test('packages count MIDP entries once regardless of formats, repeated numbers or multiple reviews',()=>{
 const all=deliveryPackages(rows);
 assert.equal(all.packages.length,3);
 assert.deepEqual(all.totals,[2,2,1,1,6]);
 const done=filterDeliveryMonitor(rows,{state:COMPLETED_STATES});
 const combined=deliveryPackages(done,true);
 assert.equal(combined.packages.length,1);
 assert.deepEqual(combined.totals,[2,1,0,0,3]);
 assert.deepEqual(deliveryPackages(filterDeliveryMonitor(done,{inArxReviews:['yes']})).totals,[2,0,0,0,2]);
 assert.deepEqual(deliveryPackages([]).totals,[0,0,0,0,0]);
});
test('combined packages and their drill-down keep area, parcel, stage and discipline separate',()=>{
 const src=[row('Subsea-SS1','Models','submitted',{region:'Subsea',actualParcel:'Unconfirmed'}),
  row('Subsea-SS1','Models','submitted',{region:'Subsea',name:'M1-FYY-SAP-SS1-05-BM012-BNM-ZZ-900001'}),
  row('Island-A33','Models','submitted',{discipline:'EWK'}),...rows.slice(0,-1)];
 const {packages}=deliveryPackages(src,true);
 assert.equal(packages.length,5);
 for(const g of packages)assert.equal(filterDeliveryMonitor(src,g.filters).length,g.cells.at(-1));
});
test('Excel packages use the same totals, filterable columns and frozen header',()=>{
 const book=createPackageWorkbook(deliveryPackages(rows),'2026-12-16','Completed');
 const xml=book.files['xl/worksheets/sheet1.xml'];
 assert.match(xml,/autoFilter ref="A3:K6"/);
 assert.match(xml,/SUBTOTAL\(109,K4:K6\)<\/f><v>6<\/v>/);
 assert.match(xml,/SUBTOTAL\(103,B4:B6\)<\/f><v>3<\/v>/);
 assert.match(xml,/state="frozen"/);
 assert.ok(xml.includes('Structural (STR)'));
});
test('package codes follow parcel, RIBA order, current asset then discipline, independently of input order',()=>{
 const make=(id,discipline,stage='05',actualParcel='102')=>row(id,'Drawings','submitted',{discipline,stage,actualParcel});
 const source=[make('Island-A36','ARCH'),make('Island-A33','STR'),make('Island-A33','ARCH'),
  make('Island-A36','STR','42'),make('Mainland-G03','STR','32','121'),make('Island-A36','STR')];
 const first=deliveryPackages(source).packages;
 assert.deepEqual(first.map(p=>p.cells[0]),[1,2,3,4,5,6]);
 assert.deepEqual(first.map(p=>p.cells[1]),['M1-102-42-USB-STR','M1-102-05-USA-ARCH','M1-102-05-USA-STR','M1-102-05-USB-ARCH','M1-102-05-USB-STR','M1-121-32-G03-STR']);
 assert.equal(deliveryPackages(source.slice(1)).packages[1].cells[1],first[1].cells[1]);
 const combined=deliveryPackages(source,true);
 assert.deepEqual(deliveryPackages([...source].reverse(),true),combined);
 assert.ok(combined.packages.some(p=>p.cells[1]==='M1-102-05-USA+USB-STR'));
});
test('General TIDP combines tabs and companies without changing the source register or mixing parcels and stages',()=>{
 const src=[row('Project-GEN','Reports','submitted',{actualParcel:'FXX',region:'General',discipline:'ARX'}),
  row('Project-ATM-GEN','Reports','submitted',{actualParcel:'FXX',region:'General',discipline:'MAR'}),
  row('Island-A33','Models','submitted',{sourceName:'M1-FXX-ARX-XXX-XX-LD000-LOD-XX-000001-R01_TIDP_GEN.xlsx',discipline:'GBD'}),
  row('Island-A33','Drawings','progress',{discipline:'GEN'})];
 for(const combine of [true,false]){
  const {packages}=deliveryPackages(src,combine);
  assert.equal(packages.length,3);
  const general=packages.find(p=>p.cells[1]==='M1-FXX-05-GEN');
  assert.deepEqual(general.cells.slice(4,6),['General','General']);
  assert.equal(general.cells.at(-1),2);
  assert.ok(packages.some(p=>p.cells[1]==='M1-102-05-GEN'));
  for(const p of packages)assert.equal(filterDeliveryMonitor(src,p.filters).length,p.cells.at(-1));
 }
 assert.equal(src[1].discipline,'MAR');
});
