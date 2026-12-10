import {additionalStage} from './delivery-monitor-core.mjs';
import {deliverableStage} from './delivery-core.mjs';
export const MIDP_SCOPE_MODES=['combined','original','additional'];
// Overview filters include live status and internal submissions. Export its exact
// source row IDs rather than translating those filters into filename guesses.
export function selectedMidpRows(snapshot,selection={}){
 if(selection.rowIds===undefined)return snapshot.entries;
 if(!Array.isArray(selection.rowIds)||!selection.rowIds.length||selection.rowIds.length>50000||selection.rowIds.some(id=>typeof id!=='string'||!id||id.length>512))throw Error('Choose a valid MIDP selection.');
 if(!selection.generation||selection.generation!==snapshot.generation)throw Error('The TIDPs have changed. Refresh the dashboard and export again.');
 const ids=new Set(selection.rowIds),rows=snapshot.entries.filter(r=>ids.has(r.id));
 if(rows.length!==ids.size)throw Error('Some selected deliverables are no longer available. Refresh and export again.');
 return rows;
}
export function midpScope(row){
 // General documents and retained stage 22 remain original. Asset federations
 // listed in GEN follow their actual asset and stage, like other deliverables.
 return additionalStage(row.scopeId,deliverableStage(row))?'additional':'original';
}
export function scopeExportRows(rows,mode='combined'){
 if(!MIDP_SCOPE_MODES.includes(mode))throw Error('Choose Combined, Original or Additional scope.');
 return mode==='combined'?rows:rows.filter(r=>midpScope(r)===mode);
}
export function midpExportFilename(mode='combined'){
 if(!MIDP_SCOPE_MODES.includes(mode))throw Error('Invalid MIDP scope.');
 return 'M1-FXX-SAP-XXX-XX-GB001-MDP-XX-000004'+(mode==='combined'?'':mode==='original'?'_Original_Scope':'_Additional_Scope')+'.xlsx';
}
