import {submissionQuantities} from './submissions-core.mjs';
let H,data=null,sync=null,query='',page=0,view='unmapped',workflow='';
const PAGE=25,$=id=>document.getElementById(id);
export function setupDeliveryGaps(helpers){
 H=helpers;const section=document.createElement('section');section.className='dm-card dm-register';section.id='delivery-unmapped';
 section.innerHTML=`<div class="dm-cardhead"><h2>Submission register · ARX → SAPAC</h2><span id="gaps-count"></span><input id="gaps-search" type="search" placeholder="Find document, workflow or matching reason" aria-label="Search submission register"><button id="gaps-export" disabled>Export Excel</button><button id="gaps-csv" disabled>CSV</button></div>
 <div class="submission-register-tools"><div role="group" aria-label="Submission matching"><button data-gap-view="all">All</button><button data-gap-view="mapped">Mapped</button><button data-gap-view="unmapped">Unmapped</button></div><select id="gaps-workflow" aria-label="Review workflow"><option value="">All review workflows</option></select><span id="gaps-totals"></span></div>
 <p class="dm-cap">Quantities count each deliverable once across formats, revisions and resubmissions. Unmapped quantities use distinct submitted document numbers until confirmed. Workflow quantities cover all their entries; a deliverable can appear in more than one workflow. These filters apply to this register.</p><p class="dm-cap" id="gaps-source"></p><p id="gaps-error" role="status"></p>
 <div class="table-wrap"><table><thead><tr><th>Submitted document</th><th>Description</th><th>Review workflow · quantities</th><th>MIDP match</th><th>Submission date</th><th>Revision</th><th>Outcome</th><th>Match / reason</th><th>Log row</th></tr></thead><tbody id="gaps-rows"></tbody></table></div>
 <div class="dm-pager"><span id="gaps-page"></span><button id="gaps-prev" aria-label="Previous submission page">←</button><button id="gaps-next" aria-label="Next submission page">→</button></div>`;
 document.querySelector('#delivery-monitor .monitor-rules').before(section);
 const jump=document.createElement('button');jump.id='gaps-open';jump.textContent='Unmapped submissions';jump.onclick=()=>{view='unmapped';page=0;render();section.scrollIntoView({behavior:'smooth',block:'start'});};document.querySelector('#delivery-monitor .dm-actions').prepend(jump);
 $('gaps-search').addEventListener('input',e=>{query=e.target.value.trim().toLowerCase();page=0;render();});
 $('gaps-workflow').onchange=e=>{workflow=e.target.value;page=0;render();};
 for(const b of section.querySelectorAll('[data-gap-view]'))b.onclick=()=>{view=b.dataset.gapView;page=0;render();};
 $('gaps-prev').onclick=()=>{page--;render();};$('gaps-next').onclick=()=>{page++;render();};
 $('gaps-csv').onclick=()=>H.csv(filename()+'.csv',exportTable(selected(),data));
 $('gaps-export').onclick=async()=>{const rows=selected(),table=exportTable(rows,data),name=filename();$('gaps-export').disabled=true;$('gaps-error').textContent='';try{const XLSX=await import('./assets/xlsx.mjs');const book=createSubmissionWorkbook(XLSX,table);const bytes=XLSX.write(book,{type:'array',bookType:'xlsx'}),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');a.href=url;a.download=name+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){$('gaps-error').textContent='Excel export failed: '+e.message;}finally{render();}};
 render();
}
function filename(){return 'M1_ARX_SAPAC_'+view+'_'+(data?.asOf||'current');}
export function exportTable(rows,source){return [
 ['Submitted document','Description','Review workflow','Review ID','Workflow deliverables','Workflow mapped','Workflow unmapped','MIDP document','Match status','Submission date','Revision','Outcome','Match / reason','Log row','Log file','Log date'],
 ...rows.map(r=>[r.name,r.title,r.workflowName,r.reference,r.workflowCounts?.total,r.workflowCounts?.mapped,r.workflowCounts?.unmapped,r.midpName,r.kind,r.date,r.revision,r.status,r.reason,r.sourceRow,source.source,source.asOf])];}
export function createSubmissionWorkbook(XLSX,table){const sheet=XLSX.utils.aoa_to_sheet(table.map((r,i)=>i?r.map((v,j)=>[9,15].includes(j)&&/^\d{4}-\d{2}-\d{2}$/.test(v||'')?{t:'n',v:Math.round((Date.parse(v+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000),z:'dd mmm yyyy'}:v):r));sheet['!autofilter']={ref:sheet['!ref']};sheet['!cols']=[65,50,65,12,18,18,18,65,23,18,12,25,55,10,45,18].map(wch=>({wch}));const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Submission register');return book;}
export function updateDeliveryGaps(midp){data=midp?.submissionGaps||null;sync=midp?.submissionSync||null;render();}
function allRows(){return [...(data?.mappedRows||[]),...(data?.rows||[])];}
export function filterSubmissionRegister(rows,{view='all',workflow='',query=''}={}){query=query.trim().toLowerCase();return rows.filter(r=>(view==='all'||(view==='mapped')===(r.kind==='Mapped'))&&(!workflow||r.workflowKey===workflow)&&(!query||[r.name,r.title,r.reference,r.workflowName,r.midpName,r.reason,r.kind,r.status].join(' ').toLowerCase().includes(query)));}
function selected(){return filterSubmissionRegister(allRows(),{view,workflow,query});}
function render(){if(!H)return;const all=allRows(),rows=selected(),pages=Math.max(1,Math.ceil(rows.length/PAGE)),esc=H.esc;page=Math.max(0,Math.min(page,pages-1));
 const choices=[...new Map(all.map(r=>[r.workflowKey,(r.reference?'#'+r.reference+' · ':'')+(r.workflowName||'Workflow not provided')])).entries()].sort((a,b)=>a[1].localeCompare(b[1],undefined,{numeric:true}));
 $('gaps-workflow').innerHTML='<option value="">All review workflows</option>'+choices.map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v)+'</option>').join('');if(workflow&&!choices.some(([k])=>k===workflow)){workflow='';page=0;return render();}$('gaps-workflow').value=workflow;
 const total=data?.quantities||submissionQuantities(all),count=submissionQuantities(rows);
 $('gaps-open').textContent='Unmapped submissions'+(data?' · '+total.unmapped:'');
 $('gaps-count').textContent=data?count.total+' deliverables · '+rows.length+' file entries':'';
 $('gaps-totals').textContent=data?'Overall: '+total.total+' deliverables · '+total.mapped+' mapped · '+total.unmapped+' unmapped':'';
 for(const b of document.querySelectorAll('[data-gap-view]'))b.setAttribute('aria-pressed',String(b.dataset.gapView===view));
 const log=sync?.logs?.find(l=>l.stage==='arxSapac'),checked=log?.checkedAt||sync?.checkedAt;
 $('gaps-source').textContent=data?[data.source,'Log date '+data.asOf,checked?'ACC checked '+new Date(checked).toLocaleString('en-GB',{timeZone:'Asia/Dubai',dateStyle:'medium',timeStyle:'short'})+' Dubai':'',log?.error?'Latest update not loaded: '+log.error:sync?.error||''].filter(Boolean).join(' · '):'No published ARX → SAPAC log available.';
 const cell=v=>'<td>'+esc(v||'—')+'</td>';
 $('gaps-rows').innerHTML=rows.slice(page*PAGE,(page+1)*PAGE).map(r=>{const c=r.workflowCounts;return '<tr>'+cell(r.name)+cell(r.title)+'<td class="submission-workflow"><strong>'+esc(r.workflowName||'Workflow not provided')+'</strong><small>'+esc(r.reference?'Review #'+r.reference:'Review ID not provided')+'</small>'+(c?'<small>'+c.total+' deliverables · '+c.mapped+' mapped · '+c.unmapped+' unmapped</small>':'')+'</td>'+cell(r.midpName||r.kind)+cell(r.date)+cell(r.revision)+cell(r.status)+cell(r.reason||r.kind)+cell(r.sourceRow)+'</tr>';}).join('')||'<tr><td colspan="9">'+(data?'No entries match this selection.':'Submissions are not available yet.')+'</td></tr>';
 $('gaps-page').textContent=(rows.length?(page*PAGE+1)+'–'+Math.min(rows.length,(page+1)*PAGE):'0')+' of '+rows.length+' file entries';
 $('gaps-prev').disabled=page===0;$('gaps-next').disabled=page>=pages-1;$('gaps-export').disabled=$('gaps-csv').disabled=!rows.length;
}
