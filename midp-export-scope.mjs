import {additionalStage} from './delivery-monitor-core.mjs';
import {deliverableStage} from './delivery-core.mjs';
export const MIDP_SCOPE_MODES=['combined','original','additional'];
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
