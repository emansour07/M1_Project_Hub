// Reuse the format audit's existing ACC reads. Keep file identities server-side.
const sideOf=path=>({'4.1_Issued_For_Review':'issued','4.2_Approved_Review':'approved'})[path[0]];
const key=s=>s.normalize('NFKC').trim().toUpperCase();
function mirror(parts){
 const names=parts.slice(1).map(s=>key(s).replace(/^4\.[12](?=\.)/,'4').replace(/^REV_(R\d\d)$/,'$1'));
 if(names[2]==='SG1_MV_SWITCH_GEAR_BUILDING'){
  if(names[1].endsWith('_STRUCTURE'))names[2]='SG1';
  if(names[1].endsWith('_GENERAL_REPORTS'))names.splice(2,1,'ISLAND','MVS');
 }
 return names.join('/');
}
const valid=id=>/^urn:adsk\.wipemea:fs\.folder:co\.[\w-]+$/.test(id);
const leaf=/^(?:\d+[._ -]+)?(?:models?|drawings?|reports?|calculations?|specifications?|lists?|quantities|presentations?|other|pdf|cad|dwg|dwfx|ifc|nwc|rvt|excel|xlsx)$/i;
const add=(map,k,v)=>{if(!map.has(k))map.set(k,new Set());map.get(k).add(v)};
const only=s=>s?.size===1?s.values().next().value:null;
export function lineage(urn){
 const id=urn?.match(/^urn:adsk\.wipemea:fs\.file:vf\.([\w-]+)\?version=\d+/)?.[1];
 return id?'urn:adsk.wipemea:dm.lineage:'+id:undefined;
}
function index(pages,side){
 const paths=new Map(),pairs=new Map(),items=new Map(),names=new Map(),byId=new Map();
 for(const {id,path} of pages){
  if(sideOf(path)!==side||!valid(id)||path.length<3||path.some(p=>/^(archive|archived|obsolete|superseded)$/i.test(p.trim())))continue;
  const folder={id,path:path.slice(1).join(' / ')};
  paths.set(JSON.stringify(path),folder);byId.set(id,folder);
 }
 for(const [p,folder] of paths)add(pairs,mirror(JSON.parse(p)),folder);
 for(const {path,files} of pages){
  if(sideOf(path)!==side||!files.length)continue;
  const parts=path.slice();
  while(parts.length>4&&leaf.test(parts.at(-1).trim()))parts.pop();
  const target=paths.get(JSON.stringify(parts));
  if(!target)continue;
  for(const [id,name] of files){if(id)add(items,id,target);if(name)add(names,key(name),target)}
 }
 return {items,names,pairs,byId};
}
export function attachPackageFolders(reviews,pages){
 attach(reviews,index(pages,'issued'),index(pages,'approved'));
}
function attach(reviews,issued,approved){
 for(const r of reviews){
  const a=new Map(),b=new Map();
  // Some templates specify only a discipline branch. Never substitute it
  // for a package folder unless a reviewed file was actually filed there.
  const configured=approved.byId.get(r.copyFolder);
  const destination=configured?.path.split(' / ').length>=3?configured:null;
  delete r.copyFolder;
  for(const f of r.files){
   const {sourceItem,copyItem}=f;
   delete f.sourceItem;delete f.copyItem;
   const byName=(side)=>{
    const folder=only(side.names.get(key(f.name)));
    return folder&&{...folder,basis:'Unique filename'};
   };
   const from=only(issued.items.get(sourceItem))||byName(issued);
   const receipt=only(approved.items.get(copyItem));
   const to=receipt||byName(approved);
   const pair=(side,folder)=>folder&&only(side.pairs.get(mirror(['',...folder.path.split(' / ')])));
   const src=from||pair(issued,to),dst=receipt||destination||to||pair(approved,from);
   if(src&&(!a.has(src.id)||!src.basis))a.set(src.id,src);
   if(dst&&(!b.has(dst.id)||!dst.basis))b.set(dst.id,dst);
  }
  // Multiple types or rounds below one package need only one parent link.
  const distinct=m=>[...m.values()].filter(f=>![...m.values()].some(p=>f.path.startsWith(p.path+' / ')));
  r.packageFolders={issued:distinct(a),approved:distinct(b)};
 }
}
export function initDirectory(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS review_link_changes (seq INTEGER PRIMARY KEY, review TEXT, side TEXT, folder TEXT, author TEXT, changed INTEGER)');
 sql.exec('CREATE INDEX IF NOT EXISTS review_link_latest ON review_link_changes(review,side,seq)');
 sql.exec('CREATE TABLE IF NOT EXISTS review_directory (generation TEXT,page TEXT,body TEXT,PRIMARY KEY(generation,page))');
}
export function saveDirectoryPage(sql,generation,task,page){
 if(task.source!=='review'||!sideOf(task.trail))return;
 const files=page.data.filter(i=>i.type==='items'&&!i.attributes?.hidden&&!i.attributes?.extension?.data?.hidden).map(i=>[i.id,i.attributes.displayName||i.attributes.name]);
 sql.exec('INSERT OR REPLACE INTO review_directory VALUES(?,?,?)',generation,task.path,JSON.stringify({id:task.folderId,path:task.trail,files}));
}
const cache=new WeakMap();
export async function addPackageLinks(env,current){
 const reviews=current?.reviews||[];
 if(env.SQL){
  try{
   const state=await (await env.BUCKET.get('m1/formats/state'))?.json();
   const generation=state?.directory||'initial';
   let entry=cache.get(env.SQL);
   if(!entry||entry.generation!==generation){
    initDirectory(env.SQL);
    const pages=env.SQL.exec('SELECT body FROM review_directory WHERE generation=?',generation).toArray().map(r=>JSON.parse(r.body));
    entry={generation,issued:index(pages,'issued'),approved:index(pages,'approved')};
    if(pages.length)cache.set(env.SQL,entry);
   }
   attach(reviews,entry.issued,entry.approved);
   const changes=latestEdits(env.SQL);
   const byReview=new Map(reviews.filter(r=>r.autodeskId).map(r=>[r.autodeskId,r]));
   for(const edit of changes){
    const review=byReview.get(edit.review);
    if(!review)continue;
    review.linkRevision=Math.max(review.linkRevision||0,edit.seq);
    if(!edit.folder)continue;
    const saved=JSON.parse(edit.folder);
    const folder=entry[edit.side].byId.get(saved.id)||(generation===saved.generation?saved:null);
    if(folder)review.packageFolders[edit.side]=[{id:folder.id,path:folder.path,manual:true}];
   }
   return generation+'-'+changes.reduce((n,e)=>Math.max(n,e.seq),0);
  }catch{console.warn('Review package directory unavailable');}
 }
 attachPackageFolders(reviews,[]);
 return '';
}

function latestEdits(sql){
 return sql.exec('SELECT seq,review,side,folder FROM review_link_changes WHERE seq IN (SELECT MAX(seq) FROM review_link_changes GROUP BY review,side)').toArray();
}
// Only the authenticated team worker invokes this method, after checking live
// folder ancestry using the member's token. These are navigation changes only.
export function recordLinkChanges(sql,review,version,edits,author,generation){
 initDirectory(sql);
 const last=sql.exec('SELECT COALESCE(MAX(seq),0) version FROM review_link_changes WHERE review=?',review).toArray()[0];
 if(last.version!==version)return false;
 const changes=Object.entries(edits);
 if(!author||!review||!changes.length||changes.some(([side,f])=>!['issued','approved'].includes(side)||f!==null&&(!valid(f.id)||!f.path)))throw Error('Invalid folder edit.');
 for(const [side,f] of changes)sql.exec('INSERT INTO review_link_changes(review,side,folder,author,changed) VALUES(?,?,?,?,?)',review,side,f&&JSON.stringify({...f,generation}),author,Date.now());
 return true;
}
