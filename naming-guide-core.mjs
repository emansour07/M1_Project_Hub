import {namingReference as ref} from './naming-reference-data.mjs';
import {NEW_ASSET_CODES} from './asset-code-policy.mjs';
export const filenameFields=[
 {key:'project',label:'Project',sample:'M1',note:'M1 is the project code.',values:[{code:'M1',description:'M1 Project'}]},
 {key:'parcel',label:'Parcel',sample:'102',note:'102 = Island; 121 = Mainland. Use FXX for general Package F documents, including general documents serving both parcels. Use FYY for infrastructure covering both Island and Mainland. Keep 102 or 121 for parcel-specific deliverables. Unknown coverage needs confirmation; it does not automatically mean FXX.',group:0},
 {key:'originator',label:'Originator',sample:'SAP',note:'The document originator code. This is separate from the delivery company assigned in the dashboard.',group:1},
 {key:'asset',label:'Asset',sample:'USA',note:'Use the current confirmed code for the correct parcel. XXX is a valid general asset code where no specific asset applies; it is not an empty field. The asset-code table retains R00 and R01 alongside the current code, including later confirmations.',asset:true},
 {key:'stage',label:'Design stage',sample:'05',note:'RIBA 2 = 22; RIBA 3 = 32; RIBA 4 = 42; RIBA 5 = 05. The delivery sequences are 32–42–05 or 42–05. Existing stage 22 deliverables are retained.',group:2},
 {key:'package',label:'Package / discipline',sample:'BM012',note:'Select the package / discipline / subdiscipline code for the document content.',group:3},
 {key:'type',label:'Document type',sample:'BNM',note:'This code describes the document. It is separate from the file extension: DWG means 2D Drawing; BNM means BIM Native Model (Live).',group:4},
 {key:'level',label:'Level',sample:'XX',note:'Select the applicable level. XX means Not Applicable; ZZ means Multiple Levels.',group:5},
 {key:'number',label:'Document number',sample:'900001',note:'A six-digit document number, as used in the TIDP. Keep leading zeros; each deliverable needs its own number.',values:[]},
 {key:'revision',label:'Revision',sample:'R00',note:'Revision follows the document number, for example R00 or R01. Keep the actual revision shown in the source; it is not the ACC version number.',values:[]},
 {key:'extension',label:'File extension',sample:'.rvt',note:'The saved file format follows a dot, for example .rvt, .dwg, .pdf, .nwc, .ifc or .dwfx. It is not another hyphen-separated code.',values:[]}
];
export function comparisonChange(row){const code=v=>String(v).replace(/\s*\([^)]*\)/g,'').trim();return row.r00==='-'?(row.r01==='-'?'Missing in both':'Added in R01'):code(row.r00)===code(row.r01)?'Unchanged':'Changed';}
export function comparisonRows(entries=[]){return ref.assets.map(a=>({...a,current:NEW_ASSET_CODES[a.id]||a.r01,region:a.id.split('-')[0],parcel:a.id.startsWith('Island-')?'102':a.id.startsWith('Mainland-')?'121':'Unconfirmed',change:comparisonChange(a),quantity:entries.filter(e=>a.id==='Subsea-SS1SS2'?['Subsea-SS1','Subsea-SS2'].includes(e.scopeId):e.scopeId===a.id).length}));}
export function fieldValues(field){if(field.asset)return [{code:'XXX',description:'General / no specific asset'},...comparisonRows().filter(a=>a.current!=='-').flatMap(a=>a.current.split(' / ').map(code=>({code:code.split(' ')[0],description:(a.id.startsWith('Island-')?'102 · Island':a.id.startsWith('Mainland-')?'121 · Mainland':'Subsea')+' · '+a.name})))];return field.group!=null?ref.groups[field.group].values.filter(v=>field.key!=='stage'||v.code!=='50').map(v=>field.key==='stage'&&v.code==='42'?{...v,description:'RIBA 4 · Technical Design 100%'}:v):field.values;}
export {ref};
