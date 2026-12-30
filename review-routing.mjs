import {isRfiWorkflow} from './review-pilot-core.mjs';

const folders={
 ARCHITECTURE:'ARC',ARCH:'ARC',ARC:'ARC',STRUCTURE:'STR',STRUCTURAL:'STR',STR:'STR',
 MECHANICAL:'MECH',ELECTRICAL:'ELE',PLUMBING:'PLU',FIRE_FIGHTING:'FFI',FIRE_LIFE_SAFETY:'FLS',
 LOW_CURRENT_ICT_SECURITY:'ELV',BMS:'BMS',MEP:'MEP',EARTHWORKS:'EWK',ROADS:'ROD',UTILITIES:'UTL',
 HYDROLOGY:'HYD',GEOTECHNICAL:'GEO',LANDSCAPING:'LAN',LANDSCAPE:'LAN',MARINE:'MAR',GENERAL_REPORTS:'GEN',RFI:'RFI'
};
const stageCodes={'22':2,'32':3,'42':4,'05':5};
// Review labels group related 4.1 folders. Never replace the actual filing discipline or MIDP code.
export const mainDisciplines=Object.freeze(['STR','ARC','MEP','EW','ROD','UTL','LAN','MAR','GEO','HYD','FLS','GEN']);
const mainCode=key=>({MECH:'MEP',ELE:'MEP',PLU:'MEP',FFI:'MEP',BMS:'MEP',ELV:'MEP',EWK:'EW'})[key]||key;
// Supporting Data infrastructure package prefixes. The approval workflow stays Utilities.
export const utilityCodes=Object.freeze({
 'Medium Voltage':'MV','Low Voltage':'LV','Street Lighting':'SL',ICT:'ICT',Telecom:'TE',
 'Storm Water':'SD','Stormwater Pond':'SD','Potable Water':'WS','Feeding Water':'FD','Waste Water':'WW','Chilled Water':'CW','Fire Fighting':'FF'
});
export const descriptionOptions=Object.freeze(['Drawings','Calculations','Models','CRS','General report','DBR','Technical note','Others']);
function reviewDescription(p){
 const clean=s=>typeof s==='string'?s.replace(/[_\s]+/g,' ').trim():'';
 // Existing tabs may still post a free-text draft. Treat it as Others, never as an entire review name.
 const legacy=p.descriptionChoices===undefined;
 const ids=legacy?[8]:p.descriptionChoices;
 if(!Array.isArray(ids)||!ids.length||ids.length>8||ids.some(id=>!Number.isInteger(id)||id<1||id>8)||new Set(ids).size!==ids.length)
  throw Error('Select at least one description from the list.');
 const descriptionChoices=[...ids].sort((a,b)=>a-b);
 const otherDescription=ids.includes(8)?clean(legacy?p.description:p.otherDescription):'';
 if(ids.includes(8)&&!otherDescription)throw Error('Enter a description for Others or untick it.');
 const description=descriptionChoices.map(id=>id===8?otherDescription:descriptionOptions[id-1]).join(' + ');
 if(description.length>220||/[\x00-\x1f\x7f]/.test(description))throw Error('Keep the combined description within 220 characters.');
 return {description,descriptionChoices,otherDescription};
}
export function folderInfo(names){
 const result={};
 const inUtilities=names.some(n=>/^(?:[\d.]+[_ -]+)?Utilities$/i.test(n.trim()));
 for(const raw of names){
  const name=raw.toUpperCase().trim().replace(/^[\d.]+[ _-]+/,'').replace(/[^A-Z0-9]+/g,'_');
  // Fire Fighting is also a network inside Utilities. It is not a second discipline there.
  if(inUtilities&&name==='FIRE_FIGHTING')continue;
  const stage=/^RIBA_?([2345])(?:_|$)/.exec(name)?.[1];
  const revision=/^R\d{2}$/.test(name)?name:null;
  for(const [k,v] of Object.entries({stage,revision,discipline:folders[name]})){
   if(!v)continue;
   if(result[k]&&result[k]!==v)throw Error('The source path contains conflicting '+k+' folders.');
   result[k]=v;
  }
 }
 return result;
}
export function reviewDetails(plan,p,source={}){
 if(!['ARX','ATM'].includes(p.company))throw Error('Choose ARX or ATM.');
 const fields=reviewDescription(p);
 const stage=stageCodes[plan.stage];
 const discipline=folderInfo([plan.paths[0][3]]).discipline;
 if(!stage||!discipline)throw Error('Check the stage and discipline destination.');
 if(source.discipline&&source.discipline!==discipline&&!plan.rfi)throw Error('The source folder is '+source.discipline+' but the MIDP destination is '+discipline+'. Check the package.');
 if(source.stage&&Number(source.stage)!==stage)throw Error('The source folder stage differs from the document numbers.');
 if(source.revision&&source.revision!==plan.revision)throw Error('The revision folder and the package revision differ.');
 const parcel=plan.rfi?p.rfiParcel:plan.parcel;
 const asset=plan.rfi?plan.asset.replaceAll('_','-'):plan.asset;
 if(!['102','121','FXX','FYY'].includes(parcel))throw Error('Select the parcel for this review.');
 if(!asset||!/^[A-Z0-9-]{2,18}$/.test(asset)||!/^R\d{2}$/.test(plan.revision))throw Error('Check the asset and revision before continuing.');
 const code=asset==='ESU'&&discipline==='UTL'&&plan.utility?utilityCodes[plan.utility]:mainCode(discipline);
 if(!code)throw Error('Check the selected utility network.');
 const name=[String(stage).padStart(2,'0'),parcel,p.company,asset,code,fields.description,plan.revision].join('_');
 if(name.length>255)throw Error('Shorten the description so the full ACC review name fits 255 characters.');
 return {name,discipline,...fields};
}
export function workflowChoice(active,plan,p,discipline){
 const party=p.company;
 const scheduled=plan.documents.filter(d=>!d.binder);
 const reports=scheduled.length>0&&scheduled.every(d=>['Reports','Calculations','Specifications'].includes(d.type));
 const group=({ARC:'ARCH',MECH:'MEP',ELE:'MEP',PLU:'MEP',FFI:'MEP',BMS:'MEP',ELV:'MEP'})[discipline]||discipline;
 const expected=group==='MAR'?'MARINE_REVIEW':party==='ATM'&&reports?party+'_'+group+'_REPORT_REVIEW':
  party==='ARX'&&group==='GEN'&&reports?'ARX_GENERAL-REPORT_REVIEW':party+'_'+group+'_REVIEW';
 const choices=active.filter(w=>w.status==='ACTIVE'&&!/_REVIEW_MIXED$/i.test(w.name)&&
  isRfiWorkflow(w)===!!plan.rfi&&!w.name.toUpperCase().startsWith(party==='ARX'?'ATM_':'ARX_'));
 // Prefer the new, exact party + main discipline template. Existing ACC templates
 // remain available until the project administrator activates the replacement.
 const preferred=plan.rfi?[]:choices.filter(w=>w.name.trim().toUpperCase()===party+'_'+mainCode(discipline));
 const matches=preferred.length?preferred:choices.filter(w=>plan.rfi||w.name.toUpperCase()===expected);
 const suggested=!plan.warnings?.some(w=>w.rule==='discipline')&&matches.length===1?matches[0].id:null;
 const options=choices.map(({id,name})=>({id,name}));
 if(p.workflow&&!choices.some(w=>w.id===p.workflow))return {options,suggested,invalid:true};
 return {id:p.workflow||suggested,options,suggested};
}
