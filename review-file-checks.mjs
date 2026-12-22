// Same two format aliases as submissionQuantityKey. Do not relax any other field.
export function packageKey(name){
 const p=name.toUpperCase().replace(/\.[^.]+$/,'').replace(/-R\d{2}$/,'').split('-');
 if(p.length===9&&p[0]==='M1'){
  // A wrapped sequence cell in the utility TIDP can start with an Excel line break.
  if(p[3]==='ESU'&&/^[\r\n]+\d{6}$/.test(p[8]))p[8]=p[8].trimStart();
  if(p[6]==='PDF')p[6]='DWG';
  if(/^BM\d{3}$/.test(p[5])&&p[6]==='BGM')p[6]='BNM';
 }
 return p.join('-');
}
// Drawing binders travel with the review but have no separate MIDP row.
export const isBinderPdf=name=>/binder/i.test(name)&&/\.pdf$/i.test(name);

export function fileChecks(entries,files){
 const lookup=new Map(),similar=new Map();
 // Suggest only a change to the drawing classification digits. A suggestion never passes the check.
 const drawingKey=n=>/^M1-[A-Z0-9]{3}-SAP-[A-Z0-9]{3}-\d{2}-[A-Z]{2}\d{3}-DWG-[A-Z0-9]{2}-\d{6}$/.test(n)?n.replace(/\d{3}-DWG-/,'###-DWG-'):null;
 for(const e of entries){
  const number=packageKey(e.name);
  const k=drawingKey(number);
  if(k)similar.set(k,similar.has(k)?null:e);
  if(!lookup.has(number))lookup.set(number,[]);
  lookup.get(number).push(e);
 }
 const seen=new Set();
 return files.filter(f=>!isBinderPdf(f.name)).map(f=>{
  const name=f.name.toUpperCase(),number=packageKey(name);
  const rows=lookup.get(number)||[],row=rows[0];
  const format=name.split('.').at(-1),key=number+'.'+format;
  const issue=seen.has(key)?'Duplicate file format':!rows.length?'Not in the MIDP':rows.length!==1?'Multiple MIDP entries':!row.formats?.some(fmt=>fmt.replace(/^\./,'').toUpperCase()===format)?'Format not specified in MIDP':'';
  seen.add(key);
  const candidate=!rows.length&&similar.get(drawingKey(number));
  const detail=rows.length===1?row:candidate;
  const expected=(row?.formats||[]).join(', ');
  const fix={
   'Not in the MIDP':candidate?'Check the drawing code against '+candidate.name+' before renaming.':'Check the document number. If it is correct, confirm the destination to continue without a MIDP match.',
   'Multiple MIDP entries':'Check the repeated number in the TIDP and confirm the correct asset and discipline.',
   'Duplicate file format':'Keep just one version of this file format in the package.',
   'Format not specified in MIDP':expected?'Use the listed format(s) '+expected+' or confirm the extra format with the discipline lead.':'Confirm the required file formats with the discipline lead.'
  }[issue]||'';
  return {name:f.name,number,issue,fix,detail:detail?[detail.name,detail.description,detail.sheet,detail.row&&'Row '+detail.row].filter(Boolean).join(' · '):''};
 });
}
