import snapshot from './reference/masterplans/drawing-snapshot.json' with {type:'json'};
export const masterplanReferenceVersion=snapshot.version;
// Published drawing snapshot replaces older artwork without changing stored owner
// data. Later owner publications take precedence and remain editable.
export const referencePublishedAt=Date.parse('2026-12-11T00:00:00+04:00');
export function referencePlan(zone,stored){
 const source=snapshot.plans.find(p=>p.zone===zone);
 if(!source||stored?.updatedAt>referencePublishedAt)return stored;
 return {...structuredClone(source),revision:stored?.revision||0,referenceVersion:snapshot.version};
}
