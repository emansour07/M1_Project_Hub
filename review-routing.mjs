import {isRfiWorkflow} from './review-pilot-core.mjs';

const folders={
 ARCHITECTURE:'ARC',ARCH:'ARC',ARC:'ARC',STRUCTURE:'STR',STRUCTURAL:'STR',STR:'STR',
 MECHANICAL:'MECH',ELECTRICAL:'ELE',PLUMBING:'PLU',FIRE_FIGHTING:'FFI',FIRE_LIFE_SAFETY:'FLS',
 LOW_CURRENT_ICT_SECURITY:'ELV',BMS:'BMS',MEP:'MEP',EARTHWORKS:'EWK',ROADS:'ROD',UTILITIES:'UTL',
 HYDROLOGY:'HYD',GEOTECHNICAL:'GEO',LANDSCAPING:'LAN',LANDSCAPE:'LAN',MARINE:'MAR',GENERAL_REPORTS:'GEN',RFI:'RFI'
};
const stageCodes={'22':2,'32':3,'42':4,'05':5};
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
 const description=typeof p.description==='string'?p.description.trim().replace(/\s+/g,' '):'';
 if(!description||description.length>220||/[\x00-\x1f]/.test(description))throw Error('Enter a short description (up to 220 characters).');
 const stage=stageCodes[plan.stage];
 const discipline=folderInfo([plan.paths[0][3]]).discipline;
 if(!stage||!discipline)throw Error('Check the stage and discipline destination.');
 if(source.discipline&&source.discipline!==discipline&&!plan.rfi)throw Error('The source folder is '+source.discipline+' but the MIDP destination is '+discipline+'. Check the package.');
 if(source.stage&&Number(source.stage)!==stage)throw Error('The source folder stage differs from the document numbers.');
 if(source.revision&&source.revision!==plan.revision)throw Error('The revision folder and the package revision differ.');
 return {name:[p.company,'RIBA'+stage,discipline,description].join('_'),description,discipline};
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
 const matches=choices.filter(w=>plan.rfi||w.name.toUpperCase()===expected);
 const suggested=!plan.warnings?.some(w=>w.rule==='discipline')&&matches.length===1?matches[0].id:null;
 const options=choices.map(({id,name})=>({id,name}));
 if(p.workflow&&!choices.some(w=>w.id===p.workflow))return {options,suggested,invalid:true};
 return {id:p.workflow||suggested,options,suggested};
}
