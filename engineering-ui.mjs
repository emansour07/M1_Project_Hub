import {engineeringSummary,dubaiDay,lookAheadEnd} from './engineering-summary.mjs';
import {fileChecks} from './review-file-checks.mjs';
import {installReviewGuide} from './review-guide.mjs';
let H,sources={};const $=id=>document.getElementById(id);
export const workspaceGroups=[
 {id:'delivery',title:'Engineering delivery',kind:'Live registers',pages:[['overview','Delivery overview'],['models','Model production'],['midp','Deliverables & MIDP'],['reviews','Review workflows'],['received','Original design availability']]},
 {id:'submit',title:'Submit for review',kind:'Package checks',pages:[['submit','Submit for review']]},
 {id:'quality',title:'Coordination & assurance',kind:'Live checks & records',pages:[['assurance','Issues, RFIs & QA/QC'],['checker','Delivery checks'],['requirements','Engineering requirements']]},
 {id:'team',title:'Team workspace',kind:'Actions & procedures',pages:[['duties','Sharing & submissions']]},
 {id:'reference',title:'Project reference',kind:'Knowledge & project context',pages:[['knowledge','Assets, codes & people']]}
];
export function setupEngineering(ctx){H=ctx;
 const nav=document.querySelector('.topbar nav');nav.innerHTML=workspaceGroups.map(g=>'<button type="button" data-workspace="'+g.id+'">'+g.title+'</button>').join('');nav.setAttribute('aria-label','Engineering workspaces');
 const secondary=document.createElement('div');secondary.className='workspace-nav';secondary.innerHTML='<span id="workspace-kind"></span><nav aria-label="Workspace sections" id="section-nav"></nav>';document.querySelector('.topbar').after(secondary);
 for(const b of nav.querySelectorAll('button'))b.onclick=()=>{const g=workspaceGroups.find(g=>g.id===b.dataset.workspace);location.hash='#'+g.pages[0][0];};
 const page=document.createElement('section');page.id='overview';page.className='page';page.hidden=true;page.innerHTML=`<div class="page-heading"><div><p class="eyebrow">M1 / ENGINEERING DELIVERY CONTROL</p><h1>Production. Review. Issue.</h1><p class="subtitle">Reported model progress, submission activity and the next planned deliveries.</p></div><span class="workspace-label">Live source data</span></div><div class="filters overview-period"><label>Look-ahead from<input type="date" id="overview-start" value="${dubaiDay()}"></label><label>Look-ahead to<input type="date" id="overview-end" value="${lookAheadEnd(dubaiDay())}"></label><a class="button" href="#midp">Open delivery plan</a><a class="button" href="${H.config.apiOrigin}/progress-update" target="_blank" rel="noopener">Update team progress</a></div><p id="overview-period-error" role="status"></p><div id="overview-kpis" class="kpi-strip"></div><div class="charts"><section class="panel"><div class="panel-title"><div><p class="eyebrow">CURRENT MODELLING STAGE</p><h2>Reported LOG & LOI</h2></div></div><p class="quiet" id="overview-coverage"></p><div id="overview-progress"></div><p class="quiet">Simple averages of populated tracker rows within each discipline. Unreported models are excluded; this is not overall project completion.</p></section><section class="panel"><div class="panel-title"><div><p class="eyebrow">PRODUCTION & REVIEW</p><h2>Recorded status</h2></div></div><div id="overview-status"></div><h3>ACC review workflows</h3><div id="overview-reviews"></div><p class="quiet">Workflow closure does not by itself confirm client approval. Tracker submission status and ACC review packages are different records.</p></section></div><section class="panel"><div class="panel-title"><div><p class="eyebrow">PLANNED SUBMISSIONS</p><h2>Next deliveries</h2></div><a class="button" href="#midp">Filter & export MIDP</a></div><p id="overview-plan-note"></p><div class="table-wrap"><table><thead><tr><th>Planned date</th><th>Asset</th><th>Discipline</th><th>Models</th><th>Drawings</th><th>Other</th><th>Total</th></tr></thead><tbody id="overview-plan"></tbody></table></div></section><section class="panel overview-attention"><h2>Confirm before committing</h2><div id="overview-attention"></div></section><p class="quiet" id="overview-sources"></p>`;document.getElementById('reviews').before(page);installSubmissionPage(page);
 for(const id of ['overview-start','overview-end'])$(id).onchange=renderOverview;
 const names={reviews:['Review workflows','Internal review decisions, package ownership and response dates.'],models:['Model production & progress','Reported LOG / LOI, delivery status and reference availability.'],midp:['Deliverables & submission plan','One TIDP row per deliverable, with planned dates, forecasts and source references.'],knowledge:['Project reference','Masterplans, asset scope, delivery responsibilities, naming codes and the organisation chart.'],duties:['Sharing & submissions','Follow the project workflow, share models and update your delivery commitments.'],checker:['Delivery compliance checks','File naming, format completeness, descriptions, versions and TIDP document-number checks.'],assurance:['Coordination & model assurance','Track ACC issues, imported RFIs, Navisworks clashes and model-check results.'],requirements:['Engineering information requirements','Define and coordinate the information needed from each delivery team.'],received:['Original design availability','Check expected source models and formats against the received reference folders.']};
 for(const [id,[title,description]] of Object.entries(names)){const p=$(id);if(p){const heading=p.querySelector('h1'),subtitle=p.querySelector('.subtitle');if(heading)heading.textContent=title;if(subtitle)subtitle.textContent=description;}}
 document.querySelector('.brand').href='#overview';installReviewGuide(H);window.addEventListener('hashchange',syncWorkspace);syncWorkspace();renderOverview();
}
export function syncWorkspace(){const page=location.hash.slice(1)||'overview',group=workspaceGroups.find(g=>g.pages.some(([id])=>id===page))||workspaceGroups[0];for(const b of document.querySelectorAll('[data-workspace]'))b.setAttribute('aria-pressed',String(b.dataset.workspace===group.id));$('workspace-kind').textContent=group.kind;$('section-nav').innerHTML=group.pages.map(([id,title])=>'<a href="#'+id+'"'+(page===id?' aria-current="page"':'')+'>'+title+'</a>').join('');}
export function updateEngineering(data){sources={...sources,...data};renderOverview();renderFileCheck();}
function installSubmissionPage(overview){
 const section=document.createElement('section');
 section.id='submit';section.className='page';section.hidden=true;
 overview.after(section);
 section.innerHTML=`<div class="submit-banner">
  <div><small>M1 &nbsp; / &nbsp; ENGINEERING DELIVERY</small>
   <h1>Submit for review</h1>
   <p>Select an ACC workflow, name the review and add local files or an M1 folder link.</p>
   <a id="submit-open" target="_blank" rel="noopener">Test a package &nbsp; ↗</a>
   <span id="submit-access">Public preview · No files sent</span>
   <div id="submit-live"><a target="_blank" rel="noopener">Live ACC submission · Owner access ↗</a></div>
  </div>
  <div class="submit-route">
   <div><b>4.1</b><div><strong>Issued for review</strong><p>Stage › Discipline › Asset › Revision</p></div></div>
   <div class="submit-types"><span>Drawings</span><span>Models</span><span>Reports</span></div>
   <div><b>4.2</b><div><strong>Approved review</strong><p>Same folders after approval · Document Control</p></div></div>
  </div>
 </div>
 <section class="panel submit-check">
  <div><h2>Check files against the MIDP</h2>
   <p>Anyone can check names and formats here. Files stay on your device. Only an ACC RFI workflow skips this check.</p>
  </div>
  <label for="submit-files">Choose files<input type="file" multiple id="submit-files"></label>
  <div id="submit-result" aria-live="polite"></div>
 </section>`;
 if(H.config.apiOrigin&&!H.config.companyServer){
  $('submit-open').href=H.config.apiOrigin+'/submit';
  $('submit-live').firstElementChild.href=H.config.apiOrigin+'/admin/review-pilot';
 }else{$('submit-open').hidden=$('submit-live').hidden=true;$('submit-access').textContent='File checks only';}
 $('submit-files').onchange=renderFileCheck;
}
function renderFileCheck(){
 const input=$('submit-files'),out=$('submit-result');
 if(!input||!out)return;
 const entries=sources.midp?.entries;
 if(!input.files.length){out.textContent='';return;}
 if(!entries?.length){out.textContent='Waiting for the MIDP. Refresh the dashboard if this persists.';return;}
 const checks=fileChecks(entries,Array.from(input.files));
 const flagged=checks.filter(c=>c.issue).length;
 out.replaceChildren();
 const head=document.createElement('strong');
 head.textContent=(checks.length-flagged)+' of '+checks.length+' files matched · '+flagged+' to check';
 out.append(head);
 const list=document.createElement('div');out.append(list);
 for(const c of checks.sort((a,b)=>Number(!!b.issue)-Number(!!a.issue))){
  const row=document.createElement('div'),name=document.createElement('strong'),status=document.createElement('span');
  name.textContent=c.name;
  status.textContent=[c.issue||'Matched',c.detail].filter(Boolean).join(' · ');
  if(c.issue)row.className='flagged';
  row.append(name,status);list.append(row);
 }
}
function bars(items){const max=Math.max(1,...items.map(r=>r.count));return items.map(r=>'<div class="summary-count"><span>'+H.esc(r.label)+'</span><div><i style="width:'+r.count/max*100+'%"></i></div><strong>'+r.count+'</strong></div>').join('');}
function renderOverview(){if(!H)return;const start=$('overview-start').value,end=$('overview-end').value;if(!start||!end||start>end){$('overview-period-error').textContent='Choose a valid inclusive date range.';return;}$('overview-period-error').textContent='';const s=engineeringSummary(sources,start,end),{esc,kpi}=H;
 $('overview-kpis').innerHTML=kpi('Reported tracker models',s.loaded.tracker?s.tracker.recorded:null,'Current tracker rows')+kpi('Reported submitted',s.loaded.tracker?s.tracker.submitted.length:null,'Tracker status · not client approval')+kpi('Open review workflows',s.loaded.reviews?s.reviews.open:null,'Current ACC packages')+kpi('Planned in selected range',s.loaded.midp?s.midp.planned.length:null,'One TIDP row = one deliverable');
 $('overview-coverage').textContent=s.loaded.tracker?s.tracker.recorded+' tracker rows · '+s.tracker.reportedLOG+' with LOG · '+s.tracker.missing+' additional MIDP model entries awaiting a tracker match.':'Waiting for the tracker.';
 $('overview-progress').innerHTML=s.tracker.progress.map(r=>'<div class="summary-progress"><div><strong>'+esc(r.label)+'</strong><small>'+r.count+' reported models</small></div>'+['log','loi'].map(k=>'<div><span>'+k.toUpperCase()+' '+(r[k]===null?'Not reported':r[k]+'%')+'</span><div class="summary-track"><i class="'+k+'" style="width:'+(r[k]||0)+'%"></i></div></div>').join('')+'</div>').join('')||'<p>No model progress has been reported.</p>';
 $('overview-status').innerHTML=bars(s.tracker.statuses);$('overview-reviews').innerHTML=bars(s.reviews.statuses);
 const batches=s.midp.batches.filter(b=>b.date>=start&&b.date<=end);$('overview-plan').innerHTML=batches.map(b=>'<tr><td>'+esc(b.date)+'</td><td>'+esc(b.asset)+'<small>'+esc(b.name)+'</small></td><td>'+esc(b.discipline)+'</td><td>'+b.models+'</td><td>'+b.drawings+'</td><td>'+b.other+'</td><td><strong>'+b.total+'</strong></td></tr>').join('')||'<tr><td colspan="7">No recorded planned dates in this range. This does not confirm that no submission is required.</td></tr>';
 $('overview-plan-note').textContent=s.loaded.midp?s.midp.planned.length+' planned deliverables · '+s.midp.forecastWindow.length+' with a forecast date in this range. '+s.midp.undated+' of '+s.midp.total+' deliverables have no valid planned date.':'Waiting for the merged TIDPs.';
 $('overview-attention').innerHTML='<ul>'+(s.loaded.tracker?'<li>'+s.tracker.pastPlanNoActual.length+' tracker rows have a baseline date before '+esc(start)+' and no actual submission date. Confirm their current status.</li>':'')+(s.loaded.midp?'<li>'+s.midp.affected+' deliverable rows have conflicting document numbers. Resolve the source TIDPs before issue.</li><li>'+(s.midp.approvalFilled?s.midp.approvalFilled+' deliverables have an approval status.':'MACE approval statuses are not populated; client-approved completeness cannot yet be scored.')+'</li>':'')+'</ul>';
 const when=v=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Asia/Dubai'}):'not loaded';$('overview-sources').textContent='Checked in Dubai time · Tracker: '+when(s.tracker.source?.checkedAt)+' · TIDPs: '+when(s.midp.source?.checkedAt)+' · Reviews: '+when(s.reviews.asOf)+'. A current snapshot, not a week-on-week comparison.';
}
