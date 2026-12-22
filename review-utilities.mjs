// The utility is a network, not the name of the TIDP tab or source folder.
// Only these canonical values can become a folder under a parcel.
const wet=[
 ['Stormwater Pond',/^STORM\s*WATER\s+POND\b/],
 ['Storm Water',/^STORM(?:\s*WATER)?\s+(?:NETWORK|BIM|MODEL)\b/],
 ['Potable Water',/^POTABLE WATER\b/],
 ['Feeding Water',/^FEEDING WATER\b/],
 ['Waste Water',/^(?:WASTE\s*WATER|SEWAGE)\b/],
 ['Chilled Water',/^CHILLED WATER\b/],
 ['Fire Fighting',/^FIRE\s*FIGHTING(?:NETWORK|\b)/]
];
const dry=[
 ['Low Voltage',/^(?:ELECTRICAL )?(?:LOW VOLTAGE|LV)\b/],
 ['Medium Voltage',/^(?:ELECTRICAL )?(?:MEDIUM VOLTAGE|MV)\b/],
 ['ICT',/^ICT\b/],
 ['Street Lighting',/^(?:STREET LIGHTING|STL)\b/],
 ['Telecom',/^TELECOM(?:MUNICATIONS)?\b/]
];
export function networks(group){
 if(group.scopeId==='Mainland-SP'&&group.discipline==='WUT')return wet.slice(0,1);
 if(!['Island-EW-UTL','Mainland-EW-UTL'].includes(group.scopeId))return null;
 if(['DRT','DUT'].includes(group.discipline))return dry;
 if(group.discipline==='WUT')return wet;
 return null;
}
export function utilityName(group,documents,selected,byNumber){
 const list=networks(group);
 if(!list)return;
 const detected=new Set();
 if(list.length===1)detected.add(list[0][0]);
 let choices=list.map(([name])=>name).sort();
 for(const doc of documents){
  const matches=new Set();
  for(const row of byNumber.get(doc.number)||[]){
   if(row.scopeId!==group.scopeId||row.discipline!==group.discipline)continue;
   const title=String(row.description||'').trim().toUpperCase().replace(/\s+/g,' ').replace(/^(?:MAINLAND|ISLAND)\s*[-–:]?\s*/,'');
   const match=list.find(([,pattern])=>pattern.test(title));
   if(match)matches.add(match[0]);
  }
  if(matches.size===1)detected.add([...matches][0]);
  if(matches.size>1)choices=choices.filter(n=>matches.has(n));
 }
 if(detected.size>1)throw Error('Separate the utilities into different reviews. This package contains '+[...detected].join(' and ')+'.');
 const inferred=[...detected][0];
 if(inferred&&selected&&selected!==inferred)throw Error('The MIDP identifies '+inferred+'. Check the selected utility.');
 if(!choices.length||inferred&&!choices.includes(inferred))throw Error('The selected files belong to different utilities. Check each MIDP title.');
 if(inferred)return inferred;
 if(choices.includes(selected))return selected;
 throw Object.assign(Error('The files do not identify a utility. Select the network for this package.'),{utilities:choices});
}

export function verifiedRevision(plan,path,index){
 const side=['4.1_Issued_For_Review','4.2_Approved_Review'][index];
 if(!side||!Array.isArray(path)||path[0]!=='4.0_Review'||path[1]!==side||
   !/^R\d{2}$/.test(plan?.revision)||path.at(-1)!==plan.revision)return false;
 if(!plan.utility)return path.length===6;
 const area=plan.scopeId?.split('-')[0];
 return path.length===7&&networks(plan)?.some(([n])=>n===plan.utility)&&
  plan.area===area&&plan.parcel===({Island:'102',Mainland:'121'})[area]&&
  path[3]?.endsWith('_Utilities')&&path[4]?.toUpperCase()===area.toUpperCase()&&
  path[5]?.toUpperCase()===plan.utility.toUpperCase()&&
  plan.paths?.[index]?.length===7&&path.every((value,i)=>value.toUpperCase()===plan.paths[index][i].toUpperCase());
}
