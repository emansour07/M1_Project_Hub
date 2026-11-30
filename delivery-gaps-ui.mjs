let H,data=null,sync=null,query='',page=0;
const PAGE=25,$=id=>document.getElementById(id);
export function setupDeliveryGaps(helpers){
 H=helpers;const section=document.createElement('section');section.className='dm-card dm-register';section.id='delivery-unmapped';
 section.innerHTML=`<div class="dm-cardhead"><h2>Unmapped submissions · ARX → SAPAC</h2><span id="gaps-count"></span><input id="gaps-search" type="search" placeholder="Find document or matching reason" aria-label="Search unmapped submissions"><button id="gaps-export" disabled>Export unmapped · CSV ↓</button></div>
 <p class="dm-cap">Submitted entries without a unique MIDP match. These are separate from the deliverable totals and the filters above.</p><p class="dm-cap" id="gaps-source"></p>
 <div class="table-wrap"><table><thead><tr><th>Submitted document</th><th>Description</th><th>Submission date</th><th>Review ID</th><th>Revision</th><th>Outcome</th><th>Why not matched</th><th>Log row</th></tr></thead><tbody id="gaps-rows"></tbody></table></div>
 <div class="dm-pager"><span id="gaps-page"></span><button id="gaps-prev" aria-label="Previous unmapped page">←</button><button id="gaps-next" aria-label="Next unmapped page">→</button></div>`;
 document.querySelector('#delivery-monitor .monitor-rules').before(section);
 const jump=document.createElement('button');jump.id='gaps-open';jump.textContent='Unmapped submissions';jump.onclick=()=>section.scrollIntoView({behavior:'smooth',block:'start'});document.querySelector('#delivery-monitor .dm-actions').prepend(jump);
 $('gaps-search').addEventListener('input',e=>{query=e.target.value.trim().toLowerCase();page=0;render();});
 $('gaps-prev').onclick=()=>{page--;render();};$('gaps-next').onclick=()=>{page++;render();};
 $('gaps-export').onclick=()=>H.csv('M1_ARX_SAPAC_Unmapped_'+(data?.asOf||'current')+'.csv',[
 ['Submitted document','Description','Submission date','Review ID','Revision','Outcome','Why not matched','Log row','Log file','Log date'],
 ...selected().map(r=>[r.name,r.title,r.date,r.reference,r.revision,r.status,r.reason||r.kind,r.sourceRow,data.source,data.asOf])]);
 render();
}
export function updateDeliveryGaps(midp){data=midp?.submissionGaps||null;sync=midp?.submissionSync||null;render();}
function selected(){return (data?.rows||[]).filter(r=>!query||[r.name,r.title,r.reference,r.reason,r.kind,r.status].join(' ').toLowerCase().includes(query));}
function render(){if(!H)return;const rows=selected(),pages=Math.max(1,Math.ceil(rows.length/PAGE)),esc=H.esc;page=Math.max(0,Math.min(page,pages-1));
 $('gaps-open').textContent='Unmapped submissions'+(data?' · '+data.rows.length:'');
 $('gaps-count').textContent=data?rows.length+' of '+data.rows.length+' entries':'';
 const log=sync?.logs?.find(l=>l.stage==='arxSapac'),checked=log?.checkedAt||sync?.checkedAt;
 $('gaps-source').textContent=data?[data.source,'Log date '+data.asOf,checked?'ACC checked '+new Date(checked).toLocaleString('en-GB',{timeZone:'Asia/Dubai',dateStyle:'medium',timeStyle:'short'})+' Dubai':'',log?.error?'Latest update not loaded: '+log.error:sync?.error||''].filter(Boolean).join(' · '):'No published ARX → SAPAC log available.';
 $('gaps-rows').innerHTML=rows.slice(page*PAGE,(page+1)*PAGE).map(r=>'<tr>'+[r.name,r.title,r.date,r.reference,r.revision,r.status,r.reason||r.kind,r.sourceRow].map(v=>'<td>'+esc(v??'—')+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="8">'+(data?(query?'No entries match your search.':'All entries have a unique MIDP match.'):'Unmapped submissions are not available yet.')+'</td></tr>';
 $('gaps-page').textContent=(rows.length?(page*PAGE+1)+'–'+Math.min(rows.length,(page+1)*PAGE):'0')+' of '+rows.length;
 $('gaps-prev').disabled=page===0;$('gaps-next').disabled=page>=pages-1;$('gaps-export').disabled=!rows.length;
}
