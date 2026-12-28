import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewFolderLinks,reviewAssetGroups,reviewStages,reviewDisciplines,reviewAssets,reviewPaths,assetNames,journeyStops,weeklySteps,shotSize,sapacSubmissions} from '../workspace-guide.mjs';
import {readFileSync} from 'node:fs';
import {contractName,contractNameHtml,CONTRACT_NAMES,assetCodes} from '../asset-names.mjs';
import {reviewFolders} from '../acc-folders-data.mjs';

test('folder finder builds paths only from folders that exist in ACC',()=>{
 const stage=reviewStages().find(s=>/RIBA_5/.test(s)),structure=reviewDisciplines(stage).find(d=>/Structure$/.test(d));assert.equal(stage,'4.1.3_RIBA_5_Manufacturing_And_Construction');assert.equal(structure,'4.1.3.2_Structure');
 const p=reviewPaths(stage,structure,'A33');assert.deepEqual(p.upload,{path:['4.0_Review','4.1_Issued_For_Review',stage,structure,'A33','R00'],missing:null});
 assert.deepEqual(p.approved.path.slice(0,5),['4.0_Review','4.2_Approved_Review','4.2.3_RIBA_5_Manufacturing_And_Construction','4.2.3.2_Structure','A33']);assert.equal(p.approved.missing,null);
 // Disciplines are listed in folder-number order, and assets come from either side.
 assert.deepEqual(reviewDisciplines(stage).slice(0,3).map(d=>d.replace(/^[\d.]+_/,'')),['Architecture','Structure','Mechanical']);assert.ok(reviewAssets(stage,structure).includes('A55'),'A55 exists only on the approved side');
 assert.equal(reviewPaths(stage,structure,'A55').upload.missing,'asset');assert.equal(reviewPaths(stage,structure,'ZZ9').approved.missing,'asset');
 // A missing level is reported, never invented.
 assert.deepEqual(reviewPaths('4.1.9_Nothing','x','A33').upload,{path:['4.0_Review','4.1_Issued_For_Review'],missing:'stage'});assert.equal(reviewPaths(stage,'4.1.3.99_Nothing','A33').upload.missing,'discipline');
 const early=reviewStages().find(s=>/RIBA_4/.test(s)),d=reviewDisciplines(early)[0];assert.equal(reviewPaths(early,d,'').upload.path.length,4);assert.match(reviewFolders.readOn,/^\d{4}-\d{2}-\d{2}$/);
});
test('assets carry two names: the descriptive name and, where the client file confirms it, the contractual name',()=>{
 assert.deepEqual(assetNames('A33'),{name:'Utility Staff Accommodation Building',contract:'Utility Staff accommodation Block A',codes:'USA / A33'});assert.deepEqual(assetNames('US1'),assetNames('A33'));
 assert.deepEqual(assetNames('WT1'),{name:'Mainland & Island Transfer Water Tank Phase 1',contract:'Water Tank 1',codes:'WT1 / WT1'});assert.equal(assetNames('WT2').contract,'Water Tank 2');
 assert.equal(assetNames('SG1_MV_SWITCH_GEAR_BUILDING').contract,'MV Switchgears Building');assert.deepEqual(assetNames('General Report'),{name:'',contract:'',codes:''});
 // Lookups by scope id or by any of the asset's codes; unconfirmed assets have no contractual name.
 assert.equal(contractName('Island-A36'),'Utility Staff accommodation Block B');assert.equal(contractName('USC'),'Utility Staff accommodation Block C');assert.equal(contractName('Mainland-DI1'),'');assert.equal(contractName('Island-EW-UTL'),'');assert.equal(contractName(''),'');
 assert.equal(contractNameHtml('A57'),'<small class="contract-name">Water Tank 3</small>');assert.equal(contractNameHtml('Mainland-SWR'),'');assert.equal(Object.keys(CONTRACT_NAMES).length,17);
});
test('one asset code label everywhere: latest code first, then the contractual code',()=>{
 // The same asset resolves from its scope id or from any code a section happens to hold.
 for(const key of ['Island-A33','A33','US1','USA'])assert.deepEqual(assetCodes(key),{id:'Island-A33',latest:'USA',contract:'A33',label:'USA / A33'},key);
 assert.equal(assetCodes('STP').label,'ST1 / ST1');assert.equal(assetCodes('MW2').label,'WT2 / A49');assert.equal(assetCodes('TP1').label,'SS1 / SS1');assert.equal(assetCodes('SG1_MV_SWITCH_GEAR_BUILDING').label,'MVS / SG1');
 // No confirmed code is shown as a dash; external works and SWRO assets have no contractual code.
 assert.equal(assetCodes('Mainland-EW-UTL').label,'ESU / –');assert.equal(assetCodes('Island-EW-UTL').label,'ESU / –');assert.equal(assetCodes('Mainland-WP1').label,'WP1 / WP1');assert.equal(assetCodes('Mainland-SWR').label,'SW1 / –');
 // A code shared by two assets, or one that is not an asset, is shown as it is, never guessed.
 assert.deepEqual(assetCodes('EW-LAN'),{id:'',latest:'',contract:'',label:'EW-LAN'});assert.equal(assetCodes('P02').label,'P02');assert.equal(assetCodes('Unassigned').label,'Unassigned');assert.equal(assetCodes(undefined).label,'');
});
test('every journey stop and weekly step shows a real screenshot with its true size',()=>{
 const shots=[...journeyStops.map(s=>[s.key,shotSize(s)]),...weeklySteps.filter(s=>s.image).map(s=>[s.image,shotSize(s)])];
 for(const [key,[w,h]] of shots){if(key==='tracker'){const jpg=readFileSync(new URL('../assets/acc/tracker.jpg',import.meta.url));assert.equal(jpg.readUInt16BE(0),0xffd8);continue;}const png=readFileSync(new URL('../assets/acc/'+key+'.png',import.meta.url));assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[w,h],key);}
 assert.deepEqual(journeyStops.map(s=>s.key),['wip','shared','review','approved','sapac','exchange','published']);assert.deepEqual(weeklySteps.map(s=>s.key),['tracker','shared','issues']);
 // The SAPAC hand-over links to SAPAC's own project, not ours.
 assert.ok(sapacSubmissions.startsWith('https://acc.autodesk.com/docs/files/projects/45e1c9bc-3b8c-4e81-8021-1229b0d2fbd5?folderUrn='));
});

test('folder aliases are grouped without hiding distinct physical destinations',()=>{
 const stage=reviewStages().find(s=>/RIBA_5/.test(s)),discipline=reviewDisciplines(stage).find(d=>/Structure$/.test(d));
 const groups=reviewAssetGroups(stage,discipline);assert.equal(groups.filter(g=>g.id==='Island-A55').length,1);
 const tank=groups.find(g=>g.id==='Island-A55');assert.ok(tank.folders.includes('A55'));assert.ok(tank.folders.includes('IWT'));
 assert.equal(new Set(groups.map(g=>g.id)).size,groups.length);
});

test('M1 register and guides use the separate issued and approved ACC folder roots',()=>{
 const projectId='e80ed581-2f73-4b70-a8d1-f100b9b95f4d';
 const urls=reviewFolderLinks({projectId});
 for(const [key,id] of Object.entries({issued:'pLOvouW3RouxP1SFscvJNQ',approved:'jG0HNjsdQzSi0jUiGLOT2g'})){
  const url=new URL(urls[key]);
  assert.equal(url.origin,'https://acc.autodesk.eu');
  assert.equal(url.pathname,'/docs/files/projects/'+projectId);
  assert.equal(url.searchParams.get('folderUrn'),'urn:adsk.wipemea:fs.folder:co.'+id);
  assert.equal(url.searchParams.get('moduleId'),'folders');
 }
});
