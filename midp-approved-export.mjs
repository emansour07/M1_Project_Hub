import layout from './company/hub/midp-approved-layout.json' with {type:'json'};
import {zipSync,strToU8} from 'fflate';
import {consolidatedData} from './midp-export.mjs';
import {deliverableStage} from './delivery-core.mjs';
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main',REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const esc=v=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const letter=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
const cell=(v,c,r,s,formula)=>'<c r="'+letter(c)+r+'" s="'+(s||0)+'"'+(formula?'><f>'+esc(formula)+'</f><v>'+v+'</v>':typeof v==='number'&&Number.isFinite(v)?'><v>'+v+'</v>':v===''||v==null?'>':' t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is>')+'</c>';
const mergeXml=refs=>'<mergeCells count="'+refs.length+'">'+refs.map(ref=>'<mergeCell ref="'+ref+'"/>').join('')+'</mergeCells>';
const stageRank=s=>{const i=layout.stages.indexOf(s);return i<0?99:i;};
export function approvedMidpData(records,entries){
 const known=new Set(layout.assets.map(a=>a.tab));
 const data=consolidatedData(records,entries,{tabFor:(record,e)=>{
  if(/_TIDP_(?:ATM_)?GEN\.xlsx$/i.test(record.source.name))return 'GEN';
  const p=record.source.name.split('-'),tab=(e.scopeId?.startsWith('Subsea-')?'Subsea':p[1])+'-SAP-'+p[3];
  return known.has(tab)?tab:e.scopeId;
 }});
 data.assets.sort((a,b)=>layout.assets.findIndex(t=>t.tab===a.tab)-layout.assets.findIndex(t=>t.tab===b.tab)||a.tab.localeCompare(b.tab));
 return data;
}
function templateFor(asset){
 const t=layout.assets.find(a=>a.tab===asset.tab);if(t)return t;
 const first=asset.rows[0].entry;
 return {...layout.assets[0],tab:asset.tab,codes:first.scopeAsset||asset.tab,region:first.actualParcel==='102'?'Island':first.actualParcel==='121'?'Mainland':'General',asset:first.scopeName||asset.tab,
  xml:layout.assets[0].xml.replace(/(<c\b[^>]*r="Y2"[^>]*>)[\s\S]*?<\/c>/,'$1<is><t>'+esc(first.scopeAsset||asset.tab)+'\nSAPAC</t></is></c>')};
}
function assetSheet(asset){
 const t=templateFor(asset),groups=new Map(),ranges=[];
 for(const item of asset.rows){const stage=deliverableStage(item.entry),disc=item.entry.sheet||item.entry.discipline||'GEN',key=disc+'|'+stage;if(!groups.has(key))groups.set(key,{disc,stage,items:[]});groups.get(key).items.push(item);}
 const rows=[],merges=[...t.merges];let n=8;
 for(const group of [...groups.values()].sort((a,b)=>a.disc.localeCompare(b.disc)||stageRank(a.stage)-stageRank(b.stage))){
  rows.push('<row r="'+n+'" ht="23" customHeight="1">'+cell('DISCIPLINE: '+group.disc+' | '+(layout.stageLabels[group.stage]||group.stage),0,n,t.groupStyle)+'</row>');merges.push('A'+n+':BE'+n);n++;
  const lo=n;
  for(const item of group.items){rows.push('<row r="'+n+'" ht="33" customHeight="1" outlineLevel="1">'+item.values.map((v,c)=>cell(v,c,n,t.bodyStyles[letter(c)])).join('')+'</row>');n++;}
  ranges.push({disc:group.disc,stage:group.stage,lo,hi:n-1,count:group.items.length});
 }
 return {name:asset.tab,xml:t.xml.replace('{{ROWS}}',rows.join('')).replace('{{MERGES}}',mergeXml(merges)).replaceAll('{{END}}',String(n-1)),rels:t.rels,end:n-1,ranges,meta:t};
}
function matrixSheet(assets){
 const rows=[],merges=[],stages=[...layout.stages,...new Set(assets.flatMap(a=>a.ranges.map(r=>r.stage)).filter(s=>!layout.stages.includes(s)))],disciplines=[...new Set(assets.flatMap(a=>a.ranges.map(r=>r.disc)))].sort();
 let n=1;
 const emit=(values,kind='body',formulas={})=>{const style=layout.matrix.styles[kind==='body'?(n%2?'odd':'even'):kind];rows.push('<row r="'+n+'" ht="'+(kind==='title'?30:kind==='total'?27:32)+'" customHeight="1">'+values.map((v,c)=>cell(v,c,n,style[letter(c)]??style.D,formulas[c])).join('')+'</row>');n++;};
 const quantity=(asset,stage,disc)=>{const rs=asset.ranges.filter(r=>r.stage===stage&&(!disc||r.disc===disc)),q="'"+asset.name.replaceAll("'","''")+"'!";return {count:rs.reduce((s,r)=>s+r.count,0),formula:rs.map(r=>'COUNTA('+q+'A'+r.lo+':A'+r.hi+')').join('+')||'0'};};
 const block=(title,cols,stage)=>{
  const width=cols.length+4;merges.push('A'+n+':'+letter(width-1)+n);emit([title],'title');emit(['Region','Asset codes','Asset',...cols,'Total'],'header');const first=n,totals=Array(cols.length).fill(0);
  for(const asset of assets){const counts=cols.map((v,i)=>quantity(asset,stage||stages[i],stage?v:null)),sum=counts.reduce((s,x)=>s+x.count,0),formulas=Object.fromEntries(counts.map((x,i)=>[i+3,x.formula]));formulas[width-1]='SUM(D'+n+':'+letter(width-2)+n+')';counts.forEach((x,i)=>totals[i]+=x.count);emit([asset.meta.region,asset.meta.codes,asset.meta.asset,...counts.map(x=>x.count),sum],'body',formulas);}
  emit(['Total','','',...totals,totals.reduce((a,b)=>a+b,0)],'total',Object.fromEntries(Array.from({length:cols.length+1},(_,i)=>[i+3,'SUM('+letter(i+3)+first+':'+letter(i+3)+(n-1)+')'])));n+=2;
 };
 block('Total deliverables',stages.map(s=>layout.stageLabels[s]||s));for(const s of stages)block(layout.stageLabels[s]||s,disciplines,s);
 const columns='<cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="22" customWidth="1"/><col min="3" max="3" width="55" customWidth="1"/><col min="4" max="'+(4+Math.max(stages.length,disciplines.length))+'" width="12" customWidth="1"/></cols>';
 return {name:'RIBA Matrices',end:n-3,lastCol:letter(3+Math.max(stages.length,disciplines.length)),xml:'<worksheet xmlns="'+NS+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:'+letter(3+Math.max(stages.length,disciplines.length))+(n-3)+'"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane xSplit="3" topLeftCell="D1" activePane="topRight" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>'+columns+'<sheetData>'+rows.join('')+'</sheetData>'+mergeXml(merges)+layout.matrix.pageMargins+'<pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>'};
}
export function exportApprovedMidp(records,entries){
 if(!entries.length)throw Error('No deliverables match this export.');
 const data=approvedMidpData(records,entries),assets=data.assets.map(assetSheet),sheets=[matrixSheet(assets),...assets];
 const parts={...layout.parts};for(const [name,encoded] of Object.entries(layout.binary))parts[name]=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
 sheets.forEach((s,i)=>{parts['xl/worksheets/sheet'+(i+1)+'.xml']=s.xml;if(s.rels)parts['xl/worksheets/_rels/sheet'+(i+1)+'.xml.rels']=s.rels;});
 parts['xl/workbook.xml']='<workbook xmlns="'+NS+'" xmlns:r="'+REL+'"><bookViews><workbookView/></bookViews><sheets>'+sheets.map((s,i)=>'<sheet name="'+esc(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets><definedNames>'+sheets.map((s,i)=>'<definedName name="_xlnm.Print_Area" localSheetId="'+i+'">'+esc("'"+s.name.replaceAll("'","''")+"'!$A$1:$"+(i?'BE':s.lastCol)+'$'+s.end)+'</definedName>'+(i?'<definedName name="_xlnm.Print_Titles" localSheetId="'+i+'">'+esc("'"+s.name.replaceAll("'","''")+"'!$1:$7")+'</definedName>':'')).join('')+'</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';
 parts['xl/_rels/workbook.xml.rels']='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+REL+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="styles" Type="'+REL+'/styles" Target="styles.xml"/><Relationship Id="theme" Type="'+REL+'/theme" Target="theme/theme1.xml"/></Relationships>';
 parts['_rels/.rels']='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="workbook" Type="'+REL+'/officeDocument" Target="xl/workbook.xml"/></Relationships>';
 parts['[Content_Types].xml']='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'+layout.contentTypes.join('')+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>';
 return {bytes:zipSync(Object.fromEntries(Object.entries(parts).map(([k,v])=>[k,typeof v==='string'?strToU8(v):v])),{level:1}),count:entries.length};
}
