// Executive Excel export of the delivery status dashboard: native, editable doughnut and bar charts that read from the cells beside them.
// Figures are deliverable status quantities for the current selection, never engineering progress.
import {deliveryPackageCode,STAGE_SCOPES,STAGE_MEASURES,stageEvidence,deliveryScope,stageQuantities,DELIVERY_STATES,VENDOR_DISCIPLINES,deliveryCounts,deliveryRates,deliveryGroups,deliveryHighlights,statusLabel,deliveryStatusLabel} from './delivery-monitor-core.mjs';
import {stageLabel} from './delivery-core.mjs';
import {mainRegisterTable,workflowNumbers} from './delivery-gaps-ui.mjs';

// The progress and vendor-dependent page is withheld while the discipline assignment is reviewed (owner, 1 Dec 2026):
// it is not offered in the dialog and is only built when asked for explicitly with include.highlights === true.
export const EXPORT_SECTIONS=[
 ['overall','Overall status','Doughnut chart with the quantity and share of each status'],
 ['completion','Completion and approval','Completion %, approval % and the quantities behind them'],
 ['regions','Island / Mainland / Subsea','One doughnut and one line of figures per region'],
 ['disciplines','Disciplines','Status quantities per discipline with a bar chart'],
 ['assets','Assets','Status quantities per asset with a bar chart'],
 ['stages','RIBA stages','Status quantities per RIBA stage with a bar chart'],
 ['register','Deliverable list','Every deliverable in the selection, one row each']];
const REGIONS=['Island','Mainland','Subsea'];
// The progress and blockage page compares the two parcels only.
const PAGE_REGIONS=['Island','Mainland'];
// Breakdowns that can be split one level further, and what each may be split by.
export const EXPORT_SPLITS={disciplines:[['asset','Asset'],['stage','RIBA stage']],assets:[['discipline','Discipline'],['stage','RIBA stage']],stages:[['discipline','Discipline'],['asset','Asset']]};
export const VENDOR_NOTE='Vendor-dependent deliverables = all RIBA 5 of ARCH, MEP, FLS and BMS ('+VENDOR_DISCIPLINES.join(', ')+'), plus all RIBA 3 and 4 of the STP, DCP, SWRO and switchgear.';
const esc=v=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const letter=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
const PX=9525,XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
// Cell styles (index into cellXfs below).
const S={text:0,title:1,quiet:2,head:3,cell:4,int:5,pct:6,big:7,label:8,section:9,totalText:10,totalInt:11,totalPct:12,bigPct:13,note:14,headLeft:15,brand:16,wrap:17};
const STYLES=XML+'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>'
 +'<fonts count="10">'+[['10',''],['18','<b/>'],['10','','6F7680'],['10','<b/>','FFFFFF'],['18','<b/>'],['9','','6F7680'],['12','<b/>'],['10','<b/>'],['9','<i/>','6F7680'],['16','<b/>']].map(([size,flags,colour])=>'<font>'+flags+'<sz val="'+size+'"/>'+(colour?'<color rgb="FF'+colour+'"/>':'')+'<name val="Arial"/><family val="2"/></font>').join('')+'</fonts>'
 +'<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF111111"/><bgColor indexed="64"/></patternFill></fill></fills>'
 +'<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD6D6D1"/></bottom><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF111111"/></top><bottom/><diagonal/></border></borders>'
 +'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="18">'
 +[[0,0,0,0,''],[0,1,0,0,''],[0,2,0,0,''],[0,3,2,0,'<alignment horizontal="right" vertical="center" wrapText="1"/>'],[0,0,0,1,'<alignment vertical="center"/>'],[3,0,0,1,'<alignment vertical="center"/>'],[164,0,0,1,'<alignment vertical="center"/>'],[3,4,0,0,'<alignment horizontal="left"/>'],[0,5,0,0,''],[0,6,0,0,''],[0,7,0,2,''],[3,7,0,2,''],[164,7,0,2,''],[164,4,0,0,'<alignment horizontal="left"/>'],[0,8,0,0,''],[0,3,2,0,'<alignment horizontal="left" vertical="center" wrapText="1"/>'],[0,9,0,0,'<alignment horizontal="right" vertical="center"/>'],[0,0,0,1,'<alignment vertical="center" wrapText="1"/>']]
  .map(([fmt,font,fill,border,align])=>'<xf numFmtId="'+fmt+'" fontId="'+font+'" fillId="'+fill+'" borderId="'+border+'" xfId="0"'+(fmt?' applyNumberFormat="1"':'')+(font?' applyFont="1"':'')+(fill?' applyFill="1"':'')+(border?' applyBorder="1"':'')+(align?' applyAlignment="1">'+align+'</xf>':'/>')).join('')
 +'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

// A sheet under construction: sparse rows of [value, style], plus charts and pictures anchored to cells.
function sheet(name,widths){return {name,widths,rows:[],heights:{},charts:[],pictures:[],set(r,c,value,style=S.text){(this.rows[r]||(this.rows[r]=[]))[c]=[value,style];return this;},ref(c,r,c2=c,r2=r){return "'"+name.replace(/'/g,"''")+"'!$"+letter(c)+'$'+(r+1)+(c2===c&&r2===r?'':':$'+letter(c2)+'$'+(r2+1));}};}
function sheetXml(s,drawing){
 const rows=s.rows.map((cells,r)=>cells?'<row r="'+(r+1)+'"'+(s.heights[r]?' ht="'+s.heights[r]+'" customHeight="1"':'')+'>'+cells.map((cell,c)=>{if(!cell)return '';const [v,style]=cell,at=' r="'+letter(c)+(r+1)+'" s="'+style+'"';return v===''||v==null?'<c'+at+'/>':v?.subtotal?'<c'+at+'><f>SUBTOTAL('+(v.count?103:109)+','+v.subtotal+')</f><v>'+v.cached+'</v></c>':typeof v==='number'?'<c'+at+'><v>'+v+'</v></c>':'<c'+at+' t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>';}).join('')+'</row>':'').join('');
 return XML+'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0">'+(s.freeze?'<pane ySplit="'+s.freeze+'" topLeftCell="A'+(s.freeze+1)+'" activePane="bottomLeft" state="frozen"/>':'')+'</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>'
  +'<cols>'+s.widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+rows+'</sheetData>'+(s.filter?'<autoFilter ref="'+s.filter+'"/>':'')+(s.merges?.length?'<mergeCells count="'+s.merges.length+'">'+s.merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join('')+'</mergeCells>':'')+'<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="'+(s.fitPage?1:0)+'"/>'+(drawing?'<drawing r:id="rId1"/>':'')+'</worksheet>';
}
const fill=colour=>'<c:spPr><a:solidFill><a:srgbClr val="'+colour+'"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr>';
const font=(size,bold,colour='333333')=>'<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="'+size+'" b="'+(bold?1:0)+'"><a:solidFill><a:srgbClr val="'+colour+'"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:endParaRPr lang="en-GB"/></a:p></c:txPr>';
const strRef=(f,values)=>'<c:strRef><c:f>'+esc(f)+'</c:f><c:strCache><c:ptCount val="'+values.length+'"/>'+values.map((v,i)=>'<c:pt idx="'+i+'"><c:v>'+esc(v)+'</c:v></c:pt>').join('')+'</c:strCache></c:strRef>';
const numRef=(f,values)=>'<c:numRef><c:f>'+esc(f)+'</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="'+values.length+'"/>'+values.map((v,i)=>'<c:pt idx="'+i+'"><c:v>'+v+'</c:v></c:pt>').join('')+'</c:numCache></c:numRef>';
const chartTitle=text=>text?'<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900" b="1"><a:solidFill><a:srgbClr val="111111"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr lang="en-GB" sz="900" b="1"><a:solidFill><a:srgbClr val="111111"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>'+esc(text)+'</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>':'<c:autoTitleDeleted val="1"/>';
const chartSpace=(title,plot,legend)=>XML+'<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>'+chartTitle(title)+'<c:plotArea><c:layout/>'+plot+'<c:spPr><a:noFill/></c:spPr></c:plotArea>'+(legend?'<c:legend><c:legendPos val="'+legend+'"/><c:overlay val="0"/>'+font(900,false)+'</c:legend>':'')+'<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:chartSpace>';
// One ring: a slice per status, in the dashboard colours.
export function doughnutXml({title,labels,values,catRef,valRef,legend,colours=DELIVERY_STATES.map(s=>s.color.slice(1).toUpperCase()),percent=false}){
 return chartSpace(title,'<c:doughnutChart><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Deliverables</c:v></c:tx>'+colours.map((colour,i)=>'<c:dPt><c:idx val="'+i+'"/><c:bubble3D val="0"/>'+fill(colour)+'</c:dPt>').join('')+(percent?'<c:dLbls><c:numFmt formatCode="0.0%;;" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>'+font(800,true,'111111')+'<c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/><c:showLeaderLines val="0"/></c:dLbls>':'')+'<c:cat>'+strRef(catRef,labels)+'</c:cat><c:val>'+numRef(valRef,values)+'</c:val></c:ser><c:firstSliceAng val="0"/><c:holeSize val="62"/></c:doughnutChart>',legend);
}
// One full-width bar per row, split by status share; the quantities stay in the table.
export function barXml({title,series,labels,catRef}){
 const axis='<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="D6D6D1"/></a:solidFill></a:ln></c:spPr>'+font(900,false);
 return chartSpace(title,'<c:barChart><c:barDir val="bar"/><c:grouping val="percentStacked"/><c:varyColors val="0"/>'+series.map((s,i)=>'<c:ser><c:idx val="'+i+'"/><c:order val="'+i+'"/><c:tx>'+strRef(s.nameRef,[s.name])+'</c:tx>'+fill(s.colour)+'<c:invertIfNegative val="0"/><c:cat>'+strRef(catRef,labels)+'</c:cat><c:val>'+numRef(s.valRef,s.values)+'</c:val></c:ser>').join('')+'<c:gapWidth val="45"/><c:overlap val="100"/><c:axId val="50010"/><c:axId val="50020"/></c:barChart>'
  +'<c:catAx><c:axId val="50010"/><c:scaling><c:orientation val="maxMin"/></c:scaling><c:delete val="0"/><c:axPos val="l"/>'+axis+'<c:crossAx val="50020"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>'
  +'<c:valAx><c:axId val="50020"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="t"/><c:majorGridlines><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="ECECE8"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>'+axis.replace('formatCode="General"','formatCode="0%"')+'<c:crossAx val="50010"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>','b');
}
const anchor=(a,inner)=>'<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>'+a.col+'</xdr:col><xdr:colOff>'+(a.colOff||0)+'</xdr:colOff><xdr:row>'+a.row+'</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>'+a.col2+'</xdr:col><xdr:colOff>'+(a.colOff2||0)+'</xdr:colOff><xdr:row>'+a.row2+'</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>'+inner+'<xdr:clientData/></xdr:twoCellAnchor>';
function drawingXml(s){let id=1;
 return XML+'<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
  +s.pictures.map((p,i)=>'<xdr:oneCellAnchor><xdr:from><xdr:col>'+p.col+'</xdr:col><xdr:colOff>'+Math.round((p.offset||0)*PX)+'</xdr:colOff><xdr:row>'+p.row+'</xdr:row><xdr:rowOff>'+4*PX+'</xdr:rowOff></xdr:from><xdr:ext cx="'+Math.round(p.width*PX)+'" cy="'+Math.round(p.height*PX)+'"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="'+(++id)+'" name="'+esc(p.name)+'" descr="'+esc(p.name)+' logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId'+(s.charts.length+i+1)+'"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+Math.round(p.width*PX)+'" cy="'+Math.round(p.height*PX)+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>').join('')
  +s.charts.map((c,i)=>anchor(c,'<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="'+(++id)+'" name="Chart '+(i+1)+'"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId'+(i+1)+'"/></a:graphicData></a:graphic></xdr:graphicFrame>')).join('')+'</xdr:wsDr>';
}

const WIDTHS=[38,13,14,14,14,14,14,14,14,14];
// Table headings use the short form of the last status; the chart legends carry the full wording.
const short=s=>s.key==='returned'?'Returned':s.label;
const HEAD=['Total',...DELIVERY_STATES.map(short),'Completion','Approval'];
// A status table: one line per group, then (optionally) a total. Returns the first and last data row.
function table(s,top,first,groups,total){
 s.set(top,0,first,S.headLeft);HEAD.forEach((h,i)=>s.set(top,i+1,h,S.head));s.heights[top]=32;
 const line=(r,label,counts,styles)=>{const rate=deliveryRates(counts);s.set(r,0,label,styles[0]).set(r,1,counts.total,styles[1]);DELIVERY_STATES.forEach((st,i)=>s.set(r,i+2,counts[st.key],styles[1]));s.set(r,8,rate.completion,styles[2]).set(r,9,rate.approval,styles[2]);};
 groups.forEach((g,i)=>line(top+1+i,g.label,g.counts,[S.cell,S.int,S.pct]));
 if(total)line(top+1+groups.length,'Total',total,[S.totalText,S.totalInt,S.totalPct]);
 return {first:top+1,last:top+groups.length,end:top+groups.length+(total?1:0)};
}
function bars(s,title,area,groups,anchorAt){if(!groups.length)return;
 s.charts.push({...anchorAt,xml:barXml({title,labels:groups.map(g=>g.label),catRef:s.ref(0,area.first,0,area.last),series:DELIVERY_STATES.map((st,i)=>({name:st.label,colour:st.color.slice(1).toUpperCase(),nameRef:s.ref(i+2,area.first-1),valRef:s.ref(i+2,area.first,i+2,area.last),values:groups.map(g=>g.counts[st.key])}))})});
}
const NOTES=['Figures are quantities of deliverables by status. They are not engineering completion percentages.','Completion = submitted to SAPAC, submitted to MACE or approved by MACE. Approval = approved by MACE. Returned = awaiting resubmission.'];
const notes=(s,r)=>NOTES.forEach((text,i)=>s.set(r+i,0,text,S.note));

// Builds every part of the workbook. `logos` holds optional PNG bytes: {arx:{bytes,width,height}, sapac:{…}}.
export function createDeliveryWorkbook({rows,report,fileName,registerRows=null,context='All deliverables',include={},logos={},title='M1 delivery status'}){
 const on=k=>include[k]!==false&&(!['register','highlights'].includes(k)||include[k]===true),counts=deliveryCounts(rows),rate=deliveryRates(counts),sheets=[],labels=DELIVERY_STATES.map(s=>s.label);
 const banner=(s,heading)=>{s.set(0,0,heading,S.title).set(1,0,context,S.quiet).set(2,0,'Status at '+report.asOf,S.quiet);s.heights[0]=26;return 4;};
 // Summary
 const s=sheet('Summary',WIDTHS);sheets.push(s);let r=0;
 for(const i of [0,1,2])s.heights[i]=20;
 const arx=logos.arx,sapac=logos.sapac,fit=(logo,h)=>({width:logo.width*h/logo.height,height:h});
 if(arx)s.pictures.push({name:'ARX',col:0,row:0,...fit(arx,52),bytes:arx.bytes});else s.set(1,0,'ARX',S.big);
 if(sapac){const size=fit(sapac,52),room=2*96;s.pictures.push({name:'SAPAC',col:8,row:0,offset:Math.max(0,room-size.width),...size,bytes:sapac.bytes});}else s.set(1,9,'SAPAC',S.brand);
 r=4;s.set(r,0,title,S.title);s.heights[r]=26;s.set(r+1,0,context,S.quiet).set(r+2,0,'Status at '+report.asOf,S.quiet);r+=4;
 const chartTop=r;
 if(on('completion')){
  s.set(r,0,'Key figures',S.section);r++;
  s.set(r,0,'DELIVERABLES IN THIS SELECTION',S.label).set(r,1,'COMPLETION',S.label).set(r,3,'APPROVAL',S.label);r++;
  s.set(r,0,counts.total,S.big).set(r,1,rate.completion,S.bigPct).set(r,3,rate.approval,S.bigPct);s.heights[r]=28;r++;
  s.set(r,0,'of '+report.rows.length.toLocaleString('en-GB')+' project deliverables',S.quiet).set(r,1,rate.completed.toLocaleString('en-GB')+' of '+counts.total.toLocaleString('en-GB'),S.quiet).set(r,3,rate.approved.toLocaleString('en-GB')+' of '+counts.total.toLocaleString('en-GB'),S.quiet);r++;
  s.set(r,0,rows.filter(x=>x.contractual).length.toLocaleString('en-GB')+' in the contractual scope',S.quiet).set(r,1,'submitted to SAPAC or beyond',S.quiet).set(r,3,'approved by MACE',S.quiet);r+=2;
 }
 if(on('overall')){
  s.set(r,0,'Status of deliverables',S.section);r++;
  s.set(r,0,'Status',S.headLeft).set(r,1,'Quantity',S.head).set(r,2,'Share',S.head);s.heights[r]=22;const first=r+1;
  DELIVERY_STATES.forEach((st,i)=>s.set(first+i,0,st.label,S.cell).set(first+i,1,counts[st.key],S.int).set(first+i,2,counts.total?counts[st.key]/counts.total:0,S.pct));
  const last=first+DELIVERY_STATES.length-1;s.set(last+1,0,'Total',S.totalText).set(last+1,1,counts.total,S.totalInt).set(last+1,2,counts.total?1:0,S.totalPct);
  s.charts.push({col:5,row:chartTop,col2:10,row2:Math.max(last+2,chartTop+16),xml:doughnutXml({title:'Deliverables by status',labels,values:DELIVERY_STATES.map(st=>counts[st.key]),catRef:s.ref(0,first,0,last),valRef:s.ref(1,first,1,last),legend:'r'})});
  r=Math.max(last+3,chartTop+17);
 }
 if(on('regions')){
  const groups=REGIONS.map(name=>({label:name,rows:rows.filter(x=>x.region===name)})).filter(g=>g.rows.length).map(g=>({...g,counts:deliveryCounts(g.rows)}));
  if(groups.length){s.set(r,0,'Island / Mainland / Subsea',S.section);r++;const area=table(s,r,'Region',groups,groups.length>1?counts:null);r=area.end+2;
   const spans=[[0,1],[1,5],[5,9]];groups.forEach((g,i)=>s.charts.push({col:spans[i][0],col2:spans[i][1],row:r,row2:r+13,xml:doughnutXml({title:g.label+' · '+g.counts.total.toLocaleString('en-GB'),labels,values:DELIVERY_STATES.map(st=>g.counts[st.key]),catRef:s.ref(2,area.first-1,7,area.first-1),valRef:s.ref(2,area.first+i,7,area.first+i),legend:on('overall')?null:'b'})}));r+=14;}
 }
 notes(s,r);s.fitPage=true;
 // With none of its parts chosen, the summary sheet is left out, so the page below can stand alone.
 if(!['overall','completion','regions'].some(on))sheets.splice(sheets.indexOf(s),1);
 // Highest progress and blockage: one printed page. Island and Mainland each get a row of doughnuts —
 // the region overall, its three leading disciplines, and its vendor-dependent disciplines taken together.
 if(on('highlights')){const regions=PAGE_REGIONS.map(name=>({name,rows:rows.filter(x=>x.region===name)})).filter(g=>g.rows.length);if(regions.length){
  const widths=[30,16.5,16.5,16.5,16.5,16.5,16.5,16.5,16.5],h=sheet('Progress & vendor-dependent',widths);sheets.push(h);h.fitPage=true;for(const i of [0,1,2])h.heights[i]=20;
  if(arx)h.pictures.push({name:'ARX',col:0,row:0,...fit(arx,52),bytes:arx.bytes});else h.set(1,0,'ARX',S.big);
  if(sapac){const size=fit(sapac,52);h.pictures.push({name:'SAPAC',col:7,row:0,offset:Math.max(0,2*120-size.width),...size,bytes:sapac.bytes});}else h.set(1,8,'SAPAC',S.brand);
  let at=4;h.set(at,0,title+' · progress and vendor-dependent deliverables',S.title);h.heights[at]=26;h.set(at+1,0,context,S.quiet).set(at+2,0,'Status at '+report.asOf,S.quiet);
  h.set(at+3,0,'Green = submitted.   Grey = not submitted.   Red = vendor-dependent deliverables, shown as a share of the parcel.',S.quiet);at+=5;
  // Six doughnuts per parcel, evenly spaced across the page whatever the column widths.
  const px=widths.map(w=>Math.round(w*7+5)),cell=x=>{let col=0;while(col<px.length-1&&x>=px[col]){x-=px[col];col++;}return [col,Math.round(x*PX)];},slotWidth=px.reduce((a,b)=>a+b,0)/6;
  const place=k=>{const [col,colOff]=cell(k*slotWidth),[col2,colOff2]=cell((k+1)*slotWidth-1);return {col,colOff,col2,colOff2};},share=(n,total)=>total?n/total:0,pc=v=>(100*v).toFixed(1)+'%',n=v=>v.toLocaleString('en-GB');
  for(const region of regions){
   const all=deliveryCounts(region.rows),top=deliveryHighlights(region.rows),held=top.vendorCounts,lines=[{label:'All disciplines',counts:all,chart:region.name},...(held.total&&top.openCounts.total?[{label:'Excluding vendor-dependent',counts:top.openCounts,chart:'Excl. vendor-dependent'}]:[]),...top.ranked.slice(0,5).map((g,i)=>({label:(i+1)+'.  '+g.label,counts:g.counts,chart:i<3?(i+1)+'. '+g.label:null}))];
   h.set(at,0,region.name+' · '+n(all.total)+' deliverables',S.section);const chartRow=at+1,head=at+15;at=head;
   ['Discipline','Total','Submitted','Not submitted','Completion','Share of parcel'].forEach((v,i)=>h.set(at,i,v,i?S.head:S.headLeft));h.heights[at]=24;at++;
   let slot=0;for(const line of lines){const rate=deliveryRates(line.counts),left=line.counts.total-rate.completed;
    h.set(at,0,line.label,S.cell).set(at,1,line.counts.total,S.int).set(at,2,rate.completed,S.int).set(at,3,left,S.int).set(at,4,rate.completion,S.pct).set(at,5,share(line.counts.total,all.total),S.pct);
    if(line.chart)h.charts.push({...place(slot++),row:chartRow,row2:chartRow+14,xml:doughnutXml({title:line.chart+' · '+pc(rate.completion),labels:['Submitted','Not submitted'],values:[rate.completed,left],catRef:h.ref(2,head,3,head),valRef:h.ref(2,at,3,at),colours:['228466','8A919B'],percent:true})});
    at++;}
   // Vendor-dependent deliverables: their percentage is the share of the whole parcel.
   if(held.total){at++;['Vendor-dependent deliverables','Quantity','Rest of parcel','Share of parcel','Submitted'].forEach((v,i)=>h.set(at,i,v,i?S.head:S.headLeft));h.heights[at]=24;at++;
    h.set(at,0,'Deliverables',S.cell).set(at,1,held.total,S.int).set(at,2,all.total-held.total,S.int).set(at,3,share(held.total,all.total),S.pct).set(at,4,deliveryRates(held).completed,S.int);
    h.charts.push({...place(5),row:chartRow,row2:chartRow+14,xml:doughnutXml({title:'Vendor-dependent · '+pc(share(held.total,all.total)),labels:['Vendor-dependent','Rest of '+region.name],values:[held.total,all.total-held.total],catRef:h.ref(1,at-1,2,at-1),valRef:h.ref(1,at,2,at),colours:['B3261E','D9DCE0'],percent:true})});at++;
    h.set(at,0,'Made up of: '+Object.entries(top.vendorParts).sort(([a],[b])=>(b==='discipline')-(a==='discipline')||a.localeCompare(b)).map(([k,v])=>(k==='discipline'?'RIBA 5 ARCH, MEP, FLS, BMS':'RIBA 3 and 4 '+k)+' '+n(v)).join(' · '),S.quiet);at++;}
   at++;}
  h.set(at,0,'Vendor-dependent % = vendor-dependent deliverables ÷ all deliverables in the parcel.',S.note);at++;h.set(at,0,VENDOR_NOTE,S.note);at++;
  h.set(at,0,'Top disciplines are ranked on the other deliverables. Completion % = submitted ÷ total. Submitted means sent to SAPAC or beyond.',S.note);at++;h.set(at,0,'Excluding vendor-dependent: those deliverables are taken out of the parcel and progress is measured on what remains.',S.note);at++;h.set(at,0,'Infra = wet utilities, dry utilities, roads and civil, excavation (WUT, DUT, CVL, EWK). SW1 and SWO use document discipline codes where available.',S.note);at++;
  h.set(at,0,'These are quantities of deliverables, not engineering progress.',S.note);at++;
  const other=rows.length-regions.reduce((sum,g)=>sum+g.rows.length,0);if(other){h.set(at,0,'Subsea ('+n(other)+' deliverable'+(other===1?'':'s')+') is not on this page.',S.note);at++;}}}
 // One sheet per chosen breakdown.
 for(const [key,level,name,first] of [['disciplines','discipline','Disciplines','Discipline'],['assets','asset','Assets','Asset'],['stages','stage','RIBA stages','RIBA stage']]){
  if(!on(key))continue;const groups=deliveryGroups(rows,level);if(!groups.length)continue;
  const b=sheet(name,key==='assets'?[62,...WIDTHS.slice(1)]:WIDTHS);sheets.push(b);const top=banner(b,title+' · by '+first.toLowerCase()),area=table(b,top,first,groups,counts);
  bars(b,'Status share by '+first.toLowerCase(),area,groups,{col:11,row:top,col2:20,row2:top+Math.max(14,Math.min(60,groups.length*2+6))});notes(b,area.end+2);
  // Optional second level: each group again, with its own split underneath.
  const second=(EXPORT_SPLITS[key]||[]).find(([k])=>k===include.split?.[key]);
  if(second){let at=area.end+6;b.set(at,0,'Each '+first.toLowerCase()+' split by '+second[1].replace(/^[A-Z](?=[a-z])/,c=>c.toLowerCase()),S.section);at++;b.set(at,0,first+' / '+second[1],S.headLeft);HEAD.forEach((h,i)=>b.set(at,i+1,h,S.head));b.heights[at]=32;at++;
   const line=(label,c,styles)=>{const rate=deliveryRates(c);b.set(at,0,label,styles[0]).set(at,1,c.total,styles[1]);DELIVERY_STATES.forEach((st,i)=>b.set(at,i+2,c[st.key],styles[1]));b.set(at,8,rate.completion,styles[2]).set(at,9,rate.approval,styles[2]);at++;};
   for(const g of groups){line(g.label,g.counts,[S.totalText,S.totalInt,S.totalPct]);for(const child of deliveryGroups(g.rows,second[0]))line('      '+child.label,child.counts,[S.cell,S.int,S.pct]);}}
 }
 if(on('register')&&registerRows?.length){
  const table=mainRegisterTable(registerRows),g=sheet('Deliverables',table[0].map((h,i)=>h==='Package code'?30:[0,1,13,14,15,17,18].includes(i)?55:20));sheets.push(g);const top=banner(g,title+' · register');
  table.forEach((row,i)=>row.forEach((v,c)=>g.set(top+i,c,String(v??''),i?S.cell:S.headLeft)));g.heights[top]=30;
 }else if(on('register')&&rows.length&&registerRows===null){
  const g=sheet('Deliverables',[46,44,14,12,14,12,22,22,13,13,13,30,19,19]);sheets.push(g);const top=banner(g,title+' · deliverable list');
  ['Deliverable','Description','Category','Region','Asset','Discipline','RIBA stage','Status','Planned date','Submitted to SAPAC','Submitted to MACE','Package code','ARX WF','SAPAC WF'].forEach((h,i)=>g.set(top,i,h,S.headLeft));g.heights[top]=30;
  rows.forEach((x,i)=>[x.name,x.description,x.category,x.region,x.assetLabel,x.discipline,stageLabel(x.stage),deliveryStatusLabel(x),x.plannedDate,x.sapacDate,x.maceDate,x.packageCode??deliveryPackageCode(x),...workflowNumbers(x)].forEach((v,c)=>g.set(top+1+i,c,String(v??''),S.cell)));
 }
 return assembleSheets(sheets,fileName||'M1_Delivery_Status_'+report.asOf+'.xlsx');
}

export function createStageWorkbook(rows,date,context,fileName,sources){
 const selected=rows.filter(r=>!r.isUnmapped);
 if(!selected.length)throw Error('No matching deliverables.');
 const {stages,total}=stageQuantities(selected,sources);
 const labels=new Map(stages.map(s=>[s.stage,s.label]));
 const groups=new Map(),list=[];
 const qty=cell=>STAGE_MEASURES.map(k=>cell[k]??'—');
 for(const row of selected){
  const asset=row.assetLabel||row.scopeName||row.scopeId||'';
  const scope=deliveryScope(row)==='additional'?'Additional':'Original';
  const dims=[row.region||'',asset,row.discipline||'',scope];
  const id=JSON.stringify(dims);
  if(!groups.has(id))groups.set(id,{dims,items:[]});
  groups.get(id).items.push(row);
  list.push([...dims,labels.get(row.stage),row.name,row.description,row.category,deliveryStatusLabel(row),
   row.plannedDate,row.sapacDate,row.maceDate,row.sourceName,row.sheet,row.row,...qty(stageEvidence(row,sources)),
   ...workflowNumbers(row)]);
 }
 function tab(name,widths,headers,body,sums=[],bands=[]){
  const g=sheet(name,widths),head=bands.length?3:2;
  g.set(0,0,'M1   /   '+name,S.title);g.heights[0]=30;
  g.set(1,0,[date,context].filter(Boolean).join('  ·  '),S.quiet);g.heights[1]=22;
  if(bands.length){
   g.merges=[];g.heights[2]=23;
   bands.forEach((label,i)=>{
    const start=headers.length-3*bands.length+3*i;
    g.set(2,start,label,S.section);
    g.merges.push(letter(start)+'3:'+letter(start+2)+'3');
   });
  }
  headers.forEach((title,i)=>g.set(head,i,title,S.headLeft));g.heights[head]=26;
  const end=body.length+head+1;
  g.freeze=head+1;g.filter='A'+(head+1)+':'+letter(headers.length-1)+end;
  body.forEach((values,i)=>values.forEach((v,c)=>g.set(i+head+1,c,v,typeof v==='number'?S.int:S.cell)));
  if(sums.length){
   headers.forEach((_,i)=>{
    const n=i-(headers.length-sums.length);
    const sum=typeof sums[n]==='number'?{subtotal:letter(i)+(head+2)+':'+letter(i)+end,cached:sums[n]}:'—';
    g.set(end,i,n>=0?sum:i===0?'Total':'',n>=0?S.totalInt:S.totalText);
   });
   g.heights[end]=24;
  }
  return g;
 }
 const measures=['Planned','Available','Delivered'];
 const groupValues=r=>STAGE_SCOPES.flatMap(k=>qty(r[k]));
 const summary=tab('Deliverables by stage',[29,...Array(9).fill(16)],['Stage',...STAGE_SCOPES.flatMap(()=>measures)],
  stages.map(s=>[s.label,...groupValues(s)]),groupValues(total),['Original','Additional','Total']);
 summary.set(stages.length+6,0,'Planned includes all filtered MIDP deliverables. Available counts open and closed ARX reviews. Delivered requires an ARX to SAPAC submission.',S.note);
 summary.set(stages.length+7,0,'Each deliverable counts once per measure. A deliverable can be both available and delivered. A dash means the source is unavailable.',S.note);
 const zero={...stageEvidence({},sources),planned:0};
 const matrix=[...groups.values()].sort((a,b)=>a.dims.join('|').localeCompare(b.dims.join('|'),'en',{numeric:true})).map(g=>{
  const part=stageQuantities(g.items,sources),byStage=new Map(part.stages.map(s=>[s.stage,s.total]));
  return [...g.dims,...stages.flatMap(s=>qty(byStage.get(s.stage)||zero)),...qty(part.total.total)];
 });
 const dims=['Region','Asset','Discipline','Scope'],bands=[...labels.values(),'Total'];
 const breakdown=tab('Assets and disciplines',[18,65,17,16,...Array(bands.length*3).fill(16)],
  [...dims,...bands.flatMap(()=>measures)],matrix,[...stages.flatMap(s=>qty(s.total)),...qty(total.total)],bands);
 const detail=tab('Deliverables',[18,65,17,16,19,52,86,20,31,19,19,19,70,15,10,16,16,16,25,25],
  [...dims,'Stage','Document number','Description','Type','Status','Planned date','ARX → SAPAC','SAPAC → MACE','TIDP','Tab','Row',...measures,'ARX WF','SAPAC WF'],list);
 return assembleSheets([summary,breakdown,detail],fileName||'M1_Deliverables_by_Stage_'+date+'.xlsx');
}
export async function exportStageXlsx(rows,date,context,fileName,sources){
 const zip=await loadZip();
 downloadWorkbook(createStageWorkbook(rows,date,context,fileName,sources),zip);
}
export function createPackageWorkbook({packages,totals,headers},date,context,fileName){
 if(!packages.length)throw Error('No matching packages.');
 const g=sheet('Packages',[9,34,20,19,35,34,15,14,14,12,13,23,32,21,23].slice(0,headers.length));
 g.set(0,0,'M1   /   Delivery packages',S.title);g.heights[0]=30;
 g.set(1,0,[date,context].filter(Boolean).join('   ·   '),S.quiet);g.heights[1]=21;
 g.set(0,8,'Packages',S.section).set(0,9,{subtotal:'B4:B'+(packages.length+3),count:true,cached:packages.length},S.big);
 headers.forEach((v,c)=>g.set(2,c,v,c>0&&c<6?S.headLeft:S.head));g.heights[2]=26;
 g.freeze=3;g.filter='A3:'+letter(headers.length-1)+(packages.length+3);
 packages.forEach(({cells},i)=>{
  cells.forEach((v,c)=>g.set(i+3,c,v,c===1||c===4||c===12?S.wrap:c>10||c>0&&c<6?S.cell:S.int));
  g.heights[i+3]=Math.max(22,16*Math.ceil(cells[4].length/26),16*Math.ceil(cells[1].length/21),16*Math.ceil((cells[12]||'').length/22));
 });
 const last=packages.length+3;
 for(let c=0;c<6;c++)g.set(last,c,c===1?'Total':'',S.totalText);
 totals.forEach((v,i)=>g.set(last,i+6,{subtotal:letter(i+6)+'4:'+letter(i+6)+last,cached:v},S.totalInt));
 g.heights[last]=24;
 return assembleSheets([g],fileName||'M1_Delivery_Packages_'+date+'.xlsx');
}

function assembleSheets(sheets,fileName){
 // Package parts.
 const files={},types=[],pictures=new Map();let charts=0;
 const picture=p=>{if(!pictures.has(p.bytes)){pictures.set(p.bytes,'image'+(pictures.size+1)+'.png');files['xl/media/'+pictures.get(p.bytes)]=p.bytes;}return pictures.get(p.bytes);};
 sheets.forEach((sh,i)=>{const n=i+1,drawn=sh.charts.length+sh.pictures.length>0;files['xl/worksheets/sheet'+n+'.xml']=sheetXml(sh,drawn);types.push('<Override PartName="/xl/worksheets/sheet'+n+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');if(!drawn)return;
  files['xl/worksheets/_rels/sheet'+n+'.xml.rels']=XML+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing'+n+'.xml"/></Relationships>';
  files['xl/drawings/drawing'+n+'.xml']=drawingXml(sh);types.push('<Override PartName="/xl/drawings/drawing'+n+'.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>');
  const rels=sh.charts.map((c,k)=>{const id=++charts;files['xl/charts/chart'+id+'.xml']=c.xml;types.push('<Override PartName="/xl/charts/chart'+id+'.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>');return '<Relationship Id="rId'+(k+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart'+id+'.xml"/>';})
   .concat(sh.pictures.map((p,k)=>'<Relationship Id="rId'+(sh.charts.length+k+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/'+picture(p)+'"/>'));
  files['xl/drawings/_rels/drawing'+n+'.xml.rels']=XML+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rels.join('')+'</Relationships>';});
 files['[Content_Types].xml']=XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+types.join('')+'</Types>';
 files['_rels/.rels']=XML+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
 files['xl/workbook.xml']=XML+'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+sheets.map((sh,i)=>'<sheet name="'+esc(sh.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>';
 files['xl/_rels/workbook.xml.rels']=XML+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+sheets.map((sh,i)=>'<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(sheets.length+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
 files['xl/styles.xml']=STYLES;
 return {files,sheets:sheets.map(sh=>sh.name),fileName};
}

// Browser side: logos, zip and download.
let zipLibrary;
const loadZip=()=>zipLibrary||(zipLibrary=import(new URL('assets/fflate.mjs?v=0.8.3',import.meta.url).href).catch(e=>{zipLibrary=null;throw Error('Please refresh the dashboard and try again.');}));
async function png(image,width,height){const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.getContext('2d').drawImage(image,0,0,width,height);const blob=await new Promise(done=>canvas.toBlob(done,'image/png'));return {bytes:new Uint8Array(await blob.arrayBuffer()),width,height};}
const picture=url=>new Promise((done,fail)=>{const image=new Image();image.onload=()=>done(image);image.onerror=()=>fail(Error('Logo unavailable'));image.src=url;});
// The ARX mark on the site is white for the dark header; the workbook is white, so it is drawn in black.
async function arxLogo(){const response=await fetch(new URL('assets/arx.svg',import.meta.url));if(!response.ok)return null;const svg=(await response.text()).replace(/#fff(?:fff)?\b/gi,'#111111'),url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));try{const image=await picture(url),ratio=(image.naturalWidth||1063)/(image.naturalHeight||567);return await png(image,Math.round(360*ratio),360);}finally{URL.revokeObjectURL(url);}}
// The SAPAC logo is used only when the owner has added the official file as assets/sapac.png or assets/sapac.svg.
async function sapacLogo(){for(const file of ['assets/sapac.png','assets/sapac.svg']){const response=await fetch(new URL(file,import.meta.url)).catch(()=>null);if(!response?.ok||!/^image\//.test(response.headers.get('Content-Type')||''))continue;const url=URL.createObjectURL(await response.blob());try{const image=await picture(url),height=Math.min(360,image.naturalHeight||360);return await png(image,Math.round(height*(image.naturalWidth||height)/(image.naturalHeight||height)),height);}catch{}finally{URL.revokeObjectURL(url);}}return null;}
export async function exportDeliveryXlsx(input){
 const [{zipSync,strToU8},arx,sapac]=await Promise.all([loadZip(),arxLogo().catch(()=>null),sapacLogo().catch(()=>null)]);
 const book=createDeliveryWorkbook({...input,logos:{arx,sapac}});
 downloadWorkbook(book,{zipSync,strToU8});
 return {fileName:book.fileName,sheets:book.sheets,logos:{arx:!!arx,sapac:!!sapac}};
}
export async function exportPackageXlsx(data,date,context,fileName){
 downloadWorkbook(createPackageWorkbook(data,date,context,fileName),await loadZip());
}
function downloadWorkbook(book,{zipSync,strToU8}){
 const bytes=zipSync(Object.fromEntries(Object.entries(book.files).map(([name,v])=>[name,typeof v==='string'?strToU8(v):[v,{level:0}]])));
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');a.href=url;a.download=book.fileName;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
