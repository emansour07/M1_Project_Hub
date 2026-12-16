import {responsibilityFor} from './division-scope.mjs';
export function companyForAsset(asset,settings){
 const source=responsibilityFor(asset)||asset,original=source.appendixParty||source.party||'To confirm';
 if(!settings)return {party:source.party||original,appendixParty:source.appendixParty,deliveryRole:source.deliveryRole};
 const originalId={'ARX':'arx','ATM':'atm','ARX/ATM (Interfacing Only)':'interface'}[original];
 const assignment=settings.assignments.find(a=>a.assetId===(asset.assetId||asset.id)),company=settings.companies.find(c=>assignment?c.id===assignment.companyId:originalId?c.id===originalId:c.name===original);
 return {party:company?.name||original,color:/^#[a-f0-9]{6}$/i.test(company?.color||'')?company.color:null,appendixParty:original,deliveryRole:assignment?.role||'',...(assignment?.reportedStatus?{reportedStatus:assignment.reportedStatus}:{})};
}
// The same external works code can occur in both parcels. Use the full scope ID.
const validColor=value=>typeof value==='string' && /^#[a-f0-9]{6}$/i.test(value);
export function deliveryPalette(entries,settings){
 const companies=new Map(),assets=new Map();
 const byId=new Map((settings?.companies||[]).map(c=>[c.id,c.name]));
 const assigned=new Map((settings?.assignments||[]).map(a=>[a.assetId,byId.get(a.companyId)]));
 for(const c of settings?.companies||[])if(validColor(c.color))companies.set(c.name,{party:c.name,color:c.color});
 for(const {actualOriginator:party,actualOriginatorColor:color} of entries){
  if(party && party!=='Not assigned' && !companies.has(party) && validColor(color))companies.set(party,{party,color});
 }
 for(const {scopeId,actualOriginator} of entries){
  const party=assigned.get(scopeId)||actualOriginator;
  if(scopeId && companies.has(party))assets.set(scopeId,companies.get(party));
 }
 return {assets,companies};
}
const escapeLabel=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function originatorCode(label,company){
 const text=escapeLabel(label);
 if(!validColor(company?.color)||!company.party)return text;
 const name=escapeLabel(company.party);
 return '<b class="originator-code" style="--originator:'+company.color+'" title="'+name+'" aria-label="'+text+' · '+name+'">'+text+'</b>';
}
export function originatorDot(company){
 return validColor(company?.color)&&company.party?'<i class="originator-dot" aria-hidden="true" title="'+escapeLabel(company.party)+'" style="--originator:'+company.color+'"></i>':'';
}
