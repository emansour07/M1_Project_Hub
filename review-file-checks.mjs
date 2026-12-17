// Same two format aliases as submissionQuantityKey. Do not relax any other field.
export function packageKey(name){
 const p=name.toUpperCase().replace(/\.[^.]+$/,'').replace(/-R\d{2}$/,'').split('-');
 if(p.length===9&&p[0]==='M1'){
  if(p[6]==='PDF')p[6]='DWG';
  if(/^BM\d{3}$/.test(p[5])&&p[6]==='BGM')p[6]='BNM';
 }
 return p.join('-');
}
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
 return files.map(f=>{
  const name=f.name.toUpperCase(),number=packageKey(name);
  const rows=lookup.get(number)||[],row=rows[0];
  const format=name.split('.').at(-1),key=number+'.'+format;
  const issue=seen.has(key)?'Duplicate file format':!rows.length?'Not in the MIDP':rows.length!==1?'Multiple MIDP entries':!row.formats?.some(fmt=>fmt.replace(/^\./,'').toUpperCase()===format)?'Format not specified in MIDP':'';
  seen.add(key);
  const candidate=!rows.length&&similar.get(drawingKey(number));
  const detail=row||candidate;
  return {name:f.name,number,issue,detail:detail?(candidate?'Check drawing code against ':'')+[detail.name,detail.description,detail.sheet,'Row '+detail.row].join(' · '):''};
 });
}
