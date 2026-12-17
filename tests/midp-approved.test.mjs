import test from 'node:test';import assert from 'node:assert/strict';
import {read,utils} from 'xlsx';import {unzipSync,strFromU8} from 'fflate';
import {exportApprovedMidp} from '../midp-approved-export.mjs';
import {scopeExportRows,midpScope,midpExportFilename,selectedMidpRows} from '../midp-export-scope.mjs';
import {additionalStage,contractualStage,deliveryMatrixStages} from '../delivery-monitor-core.mjs';
import layout from '../company/hub/midp-approved-layout.json' with {type:'json'};
import scopePolicy from '../company/hub/midp-scope.json' with {type:'json'};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;');
const headers=layout.assets[0].xml.match(/<sheetData>([\s\S]*?)\{\{ROWS\}\}/)[1];
const source={itemId:'tidp',name:'M1-102-ATM-G01-XX-LD000-LOD-XX-000001-R01_TIDP_G01.xlsx'};
const rows=[{scopeId:'Island-G01',projectStage:'32'},{scopeId:'Island-G01',projectStage:'42'},{scopeId:'Island-G01',projectStage:'05'},{scopeId:'Island-G01',projectStage:'22'}].map((e,i)=>({...e,id:'r'+i,sourceId:'tidp',sourceName:source.name,sheet:'STR',discipline:'Structural',row:i+8,name:'M1-102-SAP-G01-'+e.projectStage+'-ST200-DWG-XX-000001',description:'Plan '+i,plannedDate:'2026-12-10',forecastDate:'2026-12-12',approvalStatus:'approved'}));
const record={source,sheets:[{name:'STR',xml:'<worksheet><sheetData>'+headers+rows.map(e=>'<row r="'+e.row+'">'+[['A',e.name],['B',e.description],['H','Yes'],['J','Yes'],['O','M1'],['P','102'],['Q','SAP'],['R','G01'],['S',e.projectStage],['T','ST200'],['U','DWG'],['V','XX'],['W','000001']].map(([c,v])=>'<c r="'+c+e.row+'" t="inlineStr"><is><t>'+esc(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>'}]};
test('each external works parcel retains its region and quantities in every exported matrix',()=>{
 const records=[],entries=[];
 for(const [parcel,region] of [['102','Island'],['121','Mainland']]){
  for(const [code,scope] of [['ERF','ROD'],['ESC','GRD'],['ESH','LAN'],['ESU','UTL']]){
   const itemId=parcel+code,name=source.name.replace('102',parcel).replaceAll('G01',code);
   const xml=record.sheets[0].xml.replaceAll('G01',code).replaceAll('-102-','-'+parcel+'-').replaceAll('>102<','>'+parcel+'<');
   records.push({source:{itemId,name},sheets:[{name:'STR',xml}]});
   for(const e of rows.slice(0,parcel==='102'?2:3)){
    entries.push({...e,sourceId:itemId,sourceName:name,id:itemId+e.id,scopeId:region+'-EW-'+scope,name:e.name.replace('102',parcel).replace('G01',code)});
   }
  }
 }
 const book=read(exportApprovedMidp(records,entries).bytes,{type:'array'});
 const matrix=utils.sheet_to_json(book.Sheets['RIBA Matrices'],{header:1});
 for(const [region,parcel,total] of [['Island','102',2],['Mainland','121',3]]){
  for(const code of ['ERF','ESC','ESH','ESU']){
   const matches=matrix.filter(r=>r[0]===region&&r[1]?.endsWith('/ '+code));
   assert.equal(matches.length,1+layout.stages.length,region+' '+code);
   assert.equal(matches[0].at(-1),total);
   assert.equal(matches.slice(1).reduce((s,r)=>s+r.at(-1),0),total);
   assert(book.SheetNames.includes(parcel+'-SAP-'+code));
  }
 }
});
test('overview exports exact filtered source rows and rejects stale selections',()=>{
 const snapshot={generation:'v1',entries:[...rows,{...rows[0],id:'repeat',row:50}]};
 const selection={generation:'v1',rowIds:['r0','repeat','r2']};
 assert.deepEqual(selectedMidpRows(snapshot,selection).map(r=>r.id),['r0','r2','repeat']);
 assert.equal(scopeExportRows(selectedMidpRows(snapshot,selection),'additional').length,2);
 assert.throws(()=>selectedMidpRows(snapshot,{...selection,generation:'old'}),/changed/);
 assert.throws(()=>selectedMidpRows(snapshot,{...selection,rowIds:['missing']}),/no longer/);
 assert.throws(()=>selectedMidpRows(snapshot,{...selection,rowIds:[]}),/valid/);
 assert.throws(()=>selectedMidpRows(snapshot,{...selection,rowIds:'all'}),/valid/);
});
test('only green stages are original, including when exporting General, repeats and RIBA 2',()=>{
 const entries=[...rows,rows[0],{scopeId:'Mainland-DI1',projectStage:'42'},{scopeId:'Island-EW-UTL',projectStage:'32'},{scopeId:'Project-GEN',projectStage:'32'},{scopeId:'Project-ATM-GEN',projectStage:'42'}];
 const original=scopeExportRows(entries,'original'),additional=scopeExportRows(entries,'additional');
 assert.equal(original.length+additional.length,entries.length);assert.equal(additional.length,7);
 assert.deepEqual(original,[rows[1],rows[2]]);
 assert.equal(midpScope({scopeId:'Island-G01',projectStage:'05'}),'original');
 assert.equal(additionalStage('Island-EW-UTL','32'),true);assert.equal(contractualStage('Island-EW-UTL','32'),false);
 assert.equal(midpScope({scopeId:'Island-EW-UTL',projectStage:'32'}),'additional');
 assert(!deliveryMatrixStages([{scopeId:'Island-EW-UTL',stage:'42'}]).includes('32'));
 assert.throws(()=>scopeExportRows(rows,'all'),'invalid mode');
 for(const [incoming,assets] of Object.entries(scopePolicy))for(const asset of assets){
  assert.equal(additionalStage(asset,'42'),incoming==='RIBA 4');assert.equal(additionalStage(asset,'32'),true);
  for(const stage of ['22','32','42','05','XX'])assert.equal(midpScope({scopeId:asset,projectStage:stage})==='original',contractualStage(asset,stage)===true);
 }
});
test('approved export keeps the matching template, logos, matrices, dates and exact selected quantities',()=>{
 for(const mode of ['combined','original','additional']){
  const selected=scopeExportRows(rows,mode),result=exportApprovedMidp([record],selected),book=read(result.bytes,{type:'array',cellDates:false}),parts=unzipSync(result.bytes);
  assert.deepEqual(book.SheetNames,['RIBA Matrices','102-SAP-G01']);
  const sheet=book.Sheets['102-SAP-G01'],data=utils.sheet_to_json(sheet,{header:1}).filter(r=>String(r[0]).startsWith('M1-'));
  assert.equal(data.length,selected.length);assert.deepEqual(data.map(r=>r[0]).sort(),selected.map(r=>r.name).sort());
  for(const r of data){assert.equal(r[55],46366);assert.equal(r[56],46368);assert.equal(r[54],'approved');}
  assert.equal(book.Sheets['RIBA Matrices'].I4.v,selected.length);assert.match(book.Sheets['RIBA Matrices'].I4.f,/SUM/);
  assert.equal(strFromU8(parts['xl/styles.xml']),layout.parts['xl/styles.xml']);assert.equal(Object.keys(parts).filter(k=>k.startsWith('xl/media/')).length,2);
  assert.match(strFromU8(parts['xl/worksheets/sheet2.xml']),/xSplit="2" ySplit="7"/);
  assert(!Object.keys(parts).some(k=>/vba|externalLinks|calcChain/.test(k)));
  for(const m of strFromU8(parts['[Content_Types].xml']).matchAll(/PartName="\/([^"]+)"/g))assert(parts[m[1]],'Content type refers to a missing part: '+m[1]);
  assert(!strFromU8(parts['xl/workbook.xml']).includes('Summary'));
 }
 assert.equal(midpExportFilename(),'M1-FXX-SAP-XXX-XX-GB001-MDP-XX-000001.xlsx');
 assert.equal(midpExportFilename('original'),layout.reference+'_Original_Scope.xlsx');
 assert.equal(midpExportFilename('additional'),layout.reference+'_Additional_Scope.xlsx');
 assert.equal(midpExportFilename(),layout.reference+'.xlsx');
});
