import {excelFilename} from './excel-filename.mjs';
import {setupDeliveryCurve} from './delivery-curve.mjs';
let updateCurve;
import {deliveryPalette,originatorCode,originatorDot} from './company-core.mjs';
import {workflowNumbers,atmReviews,atmReviewWorkbook,buildMainRegister,filterMainRegister,mainRegisterTable,createMainRegisterWorkbook} from './delivery-gaps-ui.mjs';
import {contractNameHtml} from './asset-names.mjs';
import {STAGE_SCOPES,STAGE_MEASURES,stageQuantities,deliveryPackages,packageRow,COMPLETED_STATES,DELIVERY_STATES as STATES,HIERARCHY,STAGE_SHORT,deliveryStages,contractualStage,stageGroupScope,deliveryMatrixStages,buildDeliveryMonitor,filterDeliveryMonitor,deliveryCounts,deliveryRates,deliveryGroups,deliveryValue,deliveryPath,deliverySplit,progressExportPlan,statusLabel} from './delivery-monitor-core.mjs';
import {stageCellRows} from './delivery-monitor-core.mjs';
import {stageLabel} from './delivery-core.mjs';
import {exportDeliveryPpt} from './delivery-monitor-ppt.mjs';
import {EXPORT_SECTIONS,EXPORT_SPLITS,exportDeliveryXlsx,exportStageXlsx,exportPackageXlsx} from './delivery-monitor-xlsx.mjs';
// Delivery status: Whole project → Island/Mainland → Asset → Discipline → RIBA stage.
// The view only selects and counts deliverables; every status comes from delivery-monitor-core.mjs.
let H,source={},report,filters={},split=null,scale='share',sort='az',page=0,openPick=null,pickSearch='',assets=new Map(),regionCodes=new Map(),expanded=new Set(),expandAll=false,stageColumns=true;
import {packageEvidence,packageColumns,reviewTable,evidenceFilter} from './package-evidence.mjs';
let evidence=null;
let packageRows=[],packageRegister=[],packageView=false,combineAssets=false,packageData=null;
const completedSelected=()=>sel('state').length===COMPLETED_STATES.length&&COMPLETED_STATES.every(k=>sel('state').includes(k));
let registerRows=[],registerMode='all',registerWorkflow='',midpExportBusy=false;
let registerCell=null;
const measures={planned:'Planned',available:'Available in ARX reviews',delivered:'Delivered to SAPAC'};
function cellLabel({stage,scope,measure}){
 return [stage?STAGE_SHORT[stage]||stage:'Selected stages',scope==='total'?'Selected scope':text('deliveryScope',scope),measures[measure]].join(' · ');
}
const PAGE=25,$=id=>document.getElementById(id);
const FIELDS={category:['Type','types'],region:['Region','regions'],packageParcel:['Parcel','parcels'],packageGeneral:['Source','sources'],asset:['Asset','assets'],discipline:['Discipline','disciplines'],stage:['RIBA stage','RIBA stages'],deliveryScope:['Scope','scopes'],responsibility:['ARX / ATM','parties'],originalDesigner:['Original designer','original designers'],actualOriginator:['Company','companies'],state:['Status','statuses'],inArxReviews:['ARX reviews','ARX review filters'],internalOnly:['Submission','submission filters'],codeWrong:['Number code','number code filters']};
const PICKS=['category','region','packageParcel','asset','discipline','stage','deliveryScope','responsibility','actualOriginator','originalDesigner','state'],SPLITS=['asset','discipline','stage','category','actualOriginator'];
const SHORT={outstanding:'Outstanding',progress:'In progress',submitted:'Submitted to SAPAC',mace:'Submitted to MACE',approved:'Approved by MACE',returned:'Returned'};
const statusColours={"outstanding":"#a19d95","progress":"#c49a3a","submitted":"#1d6b61","mace":"#a63446","approved":"#2f8a5f","returned":"#d27a2e"};
const DELIVERY_STATES=STATES.map(s=>({...s,color:statusColours[s.key]}));
const STATE=Object.fromEntries(DELIVERY_STATES.map(s=>[s.key,s]));
const num=v=>v.toLocaleString('en-GB'),pct=(a,b)=>b?(a&&a/b<.001?'<0.1':(100*a/b).toFixed(1))+'%':'–';
const stamp=v=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Asia/Dubai',dateStyle:'medium',timeStyle:'short'}):'not loaded';
const cmp=(a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true});
const sel=k=>filters[k]||[];
// A region carries its parcel code from the scope register (Island 102, Mainland 121); placeholder codes are not shown.
const text=(k,v)=>k==='deliveryScope'?(v==='original'?'Original':'Additional'):k==='packageGeneral'?'General TIDP':k==='inArxReviews'?'In ARX reviews':k==='internalOnly'?'Internal only — not sent to SAPAC':k==='codeWrong'?'Wrong discipline code in number':k==='region'?v+(regionCodes.has(v)?' ('+regionCodes.get(v)+')':''):k==='asset'?assets.get(v)?.label||v:k==='stage'?STAGE_SHORT[v]||v:k==='state'?SHORT[v]||statusLabel(v):v;
const full=(k,v)=>k==='stage'?stageLabel(v):k==='state'?statusLabel(v):text(k,v);
const brief=(k,v)=>k==='asset'?text(k,v).split(' · ')[0]:text(k,v);
const dated=()=>!!(filters.start||filters.end),invalidDates=()=>!!(filters.start&&filters.end&&filters.start>filters.end);
const period=()=>(filters.start||'…')+' → '+(filters.end||'…');
const active=()=>Object.values(filters).some(v=>Array.isArray(v)?v.length:!!v);
function set(k,values){if(values?.length)filters[k]=values;else delete filters[k];page=0;}
function selected(){return report?filterDeliveryMonitor(packageView?packageRows:report.rows,filters):[];}
function registerBase(){
 // The card counts only MIDP matches to the page search. The normal register also searches log metadata.
 if(registerCell)return stageCellRows(filterDeliveryMonitor(registerRows,filters),registerCell,report.sources);
 return filterMainRegister(packageView?packageRegister:registerRows,filters);
}
function selectedRegister(base=registerBase(),mode=registerMode){
 return base.filter(r=>(mode==='all'||r.matchStatus===mode)&&(!registerWorkflow||r.workflows.some(w=>w.key===registerWorkflow)));
}
function without(key){if(!report)return [];return filterDeliveryMonitor(packageView?packageRows:report.rows,key==='dates'?{...filters,start:'',end:''}:{...filters,[key]:[]});}
function currentSplit(){return deliverySplit(filters,stageColumns,split);}
function exportStart(){const depth=$('monitor-depth').value;return depth==='view'?Math.max(0,HIERARCHY.indexOf(currentSplit())):Math.min(deliveryPath(filters).length,stageColumns?2:3);}
function contextText(rows){const path=deliveryPath(filters),extra=Object.keys(FIELDS).filter(k=>!path.includes(k)&&sel(k).length).map(k=>FIELDS[k][0]+': '+sel(k).map(v=>k==='state'?statusLabel(v):brief(k,v)).join(', '));
 if(dated())extra.push('Planned '+period());if(filters.q)extra.push('Search: '+filters.q);
 return ['Whole project',...path.map(k=>full(k,sel(k)[0]))].join(' › ')+(extra.length?' | '+extra.join(' · '):'')+' | '+num(rows.length)+' of '+num(report.rows.length)+' project deliverables';}

export function setupDeliveryMonitor(ctx){H=ctx;packageView=new URLSearchParams(window.location.search).get('view')==='packages';const overview=$('overview'),details=document.createElement('details');details.className='monitor-production-detail';details.innerHTML='<summary>Model production detail & upcoming deliveries</summary>';while(overview.firstChild)details.append(overview.firstChild);overview.append(details);
 const view=document.createElement('div');view.id='delivery-monitor';view.innerHTML=`<div class="dm-head"><div><p class="eyebrow">M1 / ENGINEERING DELIVERY</p><h1>Delivery status</h1></div><p id="monitor-sources" class="dm-meta"></p><div class="dm-actions"><button type="button" data-atm-reviews>ATM → ARX reviews</button><select id="monitor-depth" aria-label="PowerPoint detail"><option value="view">PPT: this view</option><option value="region">PPT: down to regions</option><option value="asset">PPT: down to assets</option><option value="discipline">PPT: down to disciplines</option><option value="stage">PPT: full hierarchy</option></select><button id="monitor-ppt" class="dark-button" disabled>PowerPoint ↓</button><button id="monitor-csv" disabled>CSV ↓</button><button id="monitor-xlsx" class="dark-button" disabled>Dashboard export ↓</button><button id="monitor-midp" disabled>MIDP export ↓</button></div></div>
 <dialog id="monitor-export" class="dm-dialog" aria-labelledby="monitor-export-title"><form method="dialog"><h2 id="monitor-export-title">Dashboard export</h2><p class="dm-dialog-note">Executive Excel workbook with editable charts and the ARX and SAPAC logos. It follows the current selection:</p><p id="monitor-export-scope" class="dm-dialog-scope"></p><fieldset><legend>Include</legend>${EXPORT_SECTIONS.map(([key,name,help])=>'<label><input type="checkbox" data-export-section="'+key+'"'+(key==='register'?'':' checked')+'><span><b>'+name+'</b><small>'+help+'</small></span></label>'+(EXPORT_SPLITS[key]?'<label class="dm-split"><span>Split further by</span><select data-export-split="'+key+'"><option value="">No further split</option>'+EXPORT_SPLITS[key].map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')+'</select></label>':'')).join('')}</fieldset><p id="monitor-export-note" class="dm-dialog-note" role="status"></p><div class="dm-dialog-actions"><button value="cancel">Cancel</button><button id="monitor-export-go" class="dark-button" value="go">Excel ↓</button></div></form></dialog>
 <dialog id="monitor-midp-dialog" class="dm-dialog" aria-labelledby="monitor-midp-title"><form method="dialog"><h2 id="monitor-midp-title">MIDP export</h2><p class="dm-dialog-note">SAPAC/MACE format with asset tabs and matrices. Uses the deliverables selected in Delivery overview.</p><p id="monitor-midp-context" class="dm-dialog-scope"></p><label for="monitor-midp-scope">Scope</label><select id="monitor-midp-scope"><option value="combined">Combined scope</option><option value="original">Original scope</option><option value="additional">Additional scope</option></select><p class="dm-dialog-note">Only green asset stages count as Original. All other deliverables count as Additional, including RIBA 2 and project general documents.</p><p id="monitor-midp-note" role="status"></p><div class="dm-dialog-actions"><button value="cancel">Cancel</button><button id="monitor-midp-go" class="dark-button">Export MIDP · Excel ↓</button></div></form></dialog>
 <div class="dm-package-nav"><div class="dm-seg" role="group" aria-label="Delivery view"><button data-delivery-view="overview" aria-pressed="true">Overview</button><button data-delivery-view="packages" aria-pressed="false">Packages <span id="package-count" aria-live="polite" hidden></span></button></div><span id="package-summary"></span></div>
 <section class="dm-card dm-filters" id="monitor-filters" aria-label="Delivery status filters">
  <button type="button" id="monitor-reset"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4v6h6M3.3 10a9 9 0 1 1 2.1 8"/></svg>Clear all</button>
  <div id="monitor-filter-options"></div>
 </section>
 <div class="dm-scope"><nav class="dm-crumbs" id="monitor-crumbs" aria-label="Selection"></nav><span id="monitor-chips" class="dm-chips"></span><span class="dm-denom" id="monitor-denom"></span></div>
 <p id="arx-live-note" role="status" hidden></p><p id="monitor-message" role="status"></p>
 <div id="monitor-outlook" hidden>
  <section id="monitor-curve" class="dm-card" aria-label="Planned vs actual submissions"></section>
  <section id="monitor-stages" class="dm-card">
   <div class="dm-cardhead"><h2>Deliverables by stage</h2><button id="stage-download" type="button" aria-label="Export deliverables by stage to Excel">Excel ↓</button></div>
   <div id="stage-summary"></div>
   <small class="stage-hint">Select a quantity to open the register and export to Excel.</small>
   <div class="stage-key" id="stage-key"><span><b>P</b> Planned · all selected</span><span><b>A</b> Available in ARX reviews</span><span><b>D</b> Delivered to SAPAC</span></div>
   <div id="stage-error" role="alert"></div>
  </section>
 </div>
 <div class="dm-grid"><section class="dm-card"><div class="dm-cardhead"><h2 id="monitor-summary-title">Project status</h2><span>deliverable quantities</span></div><div class="dm-kpis" id="monitor-kpis"></div><div id="monitor-donut"></div><div id="monitor-legend" class="dm-legend"></div><p class="dm-cap" id="monitor-legend-cap"></p>
   <div class="dm-types"><div class="dm-cardhead"><h2>By type</h2><span id="monitor-types-sub"></span></div><div id="monitor-types"></div></div></section>
  <section class="dm-card"><div class="dm-cardhead"><h2>Regions</h2><span id="monitor-regions-sub"></span></div><div class="dm-regions" id="monitor-regions"></div>
   <div class="dm-cardhead"><h2 id="monitor-level-title">Assets</h2><div class="dm-seg" id="monitor-split" role="group" aria-label="Split by">${SPLITS.map(k=>'<button data-monitor-split="'+k+'">'+FIELDS[k][0]+'</button>').join('')}</div><button class="dm-link" id="monitor-expand"></button><div class="dm-seg" id="monitor-view" role="group" aria-label="RIBA stage layout"><button data-monitor-view="stage">Stage columns</button><button data-monitor-view="total">Total</button></div><div class="dm-seg dm-push" role="group" aria-label="Sort"><button data-monitor-sort="az">A–Z</button><button data-monitor-sort="qty">Largest</button></div></div>
   <div id="monitor-companies" class="originator-key"></div><div id="monitor-bars"></div><div class="dm-key">${DELIVERY_STATES.map(s=>'<span><i style="background:'+s.color+'"></i>'+SHORT[s.key]+'</span>').join('')}<span><i class="dm-scopekey"></i>Contractual stage</span><span><i class="dm-additionalkey"></i>Additional stage</span><span class="dm-hint">▸ opens the levels below · click a name to open it · click a colour to list those deliverables</span></div></section></div>
 <section class="dm-card dm-register"><div class="dm-cardhead"><h2 id="register-heading">Register</h2><select id="package-evidence" aria-label="SAPAC package submission" hidden><option value="">All packages</option><option value="submitted">Submitted to SAPAC · packages</option><option value="withRef">With ACC reference</option><option value="withoutRef">Without ACC reference</option><option value="trackerOnly">Tracker only</option><option value="missing">No submission record</option></select><label id="package-combine" hidden><input type="checkbox" id="combine-assets"> Combine assets</label><span id="monitor-register-sub"></span><input id="monitor-q" type="search" placeholder="Search document, title, package or workflow" aria-label="Search register"><button id="monitor-register-excel">Export register · Excel</button></div>
 <button type="button" id="register-cell" hidden></button>
 <div class="submission-register-tools"><div role="group" aria-label="Register matching"><button data-register-mode="all">All</button><button data-register-mode="mapped">Mapped</button><button data-register-mode="unmapped">Unmapped</button><button data-register-mode="notLogged">Not in submission log</button></div><select id="monitor-register-workflow" aria-label="Review workflow"><option value="">All review workflows</option></select></div><p class="dm-cap" id="monitor-register-note"></p><p id="monitor-register-error" role="status"></p>
  <details id="package-log" hidden><summary id="package-log-caption"></summary>
   <div class="dm-cardhead"><select id="package-log-mode" aria-label="Project submission records"><option value="all">All records</option><option value="active">Submitted</option><option value="pending">Needs package match</option><option value="noRef">No reference</option><option value="conflict">Date differences</option><option value="excluded">Excluded</option></select><button id="package-log-export">Export log · CSV</button></div>
   <div class="table-wrap" id="package-log-rows"></div>
  </details>
  <div id="package-table" class="table-wrap" hidden></div>
  <div class="table-wrap" id="document-table"><table><thead><tr><th>Deliverable</th><th>Package code</th><th>ARX WF</th><th>SAPAC WF</th><th>Type</th><th>Asset</th><th>Disc.</th><th>Stage</th><th>Status</th><th>MIDP match</th><th>Review workflow · quantities</th><th>Planned</th><th>Internal submission</th><th>To SAPAC</th><th>To MACE</th><th>Evidence / matching reason</th><th>Source</th></tr></thead><tbody id="monitor-rows"></tbody></table></div>
  <div class="dm-pager"><span id="monitor-page"></span><button id="monitor-prev" aria-label="Previous page">←</button><button id="monitor-next" aria-label="Next page">→</button></div></section>
 <details class="monitor-rules"><summary>Status rules</summary><ul><li><i style="background:${STATE.outstanding.color}"></i><span><strong>Outstanding</strong> — no activity or submission recorded yet, or the tracker says Not started.</span></li><li><i style="background:${STATE.progress.color}"></i><span><strong>In progress</strong> — tracker progress or an internal review, without a matched SAPAC submission.</span></li><li><i style="background:${STATE.submitted.color}"></i><span><strong>Submitted to SAPAC</strong> — a matched ARX–SAPAC submission, not yet in the SAPAC–MACE log. Approved and Approved w/ comments stay green.</span></li><li><i style="background:${STATE.mace.color}"></i><span><strong>Submitted to MACE</strong> — a MIDP deliverable in the SAPAC–MACE log, still under review.</span></li><li><i style="background:${STATE.approved.color}"></i><span><strong>Approved by MACE</strong> — MACE's latest code is A (Approved) or B (Approved w/ comments).</span></li><li><i style="background:${STATE.returned.color}"></i><span><strong>Returned</strong> — latest round is Revise and resubmit or Rejected, by SAPAC or by MACE. A later resubmission clears it.</span></li></ul><p class="dm-cap"><strong>Completion</strong> = submitted to SAPAC, submitted to MACE or approved by MACE, as a share of the deliverables counted; a returned item is not complete. <strong>Approval</strong> = approved by MACE, on the same basis. Both measure submission, not engineering progress.</p><p class="dm-cap">One TIDP row = one deliverable; repeated numbers stay separate. Formats and resubmissions do not add quantities. RIBA stages are never credited to each other. Only MIDP deliverables are reported: SAPAC's other submissions to MACE are outside ARX reporting. Quantities are delivery statuses from current records, not engineering completion or a historical snapshot.</p></details>`;overview.prepend(view);
 const cover=document.createElement('section');cover.className='m1-project-cover';cover.setAttribute('aria-label','M1 project welcome');
 cover.innerHTML=`<div class="m1-cover-copy"><p class="eyebrow">ARX · ENGINEERING DELIVERY</p><h2>M1 Project Hub</h2><p>Island & Mainland · Package F</p><div class="m1-cover-nav"><button type="button" data-cover-delivery>Explore delivery ↓</button><a href="#models">Model progress ↗</a></div></div><div class="m1-cover-visual"><img src="assets/m1-island-cover.png" width="1672" height="941" alt="CGI interpretation of the M1 Island reference masterplan"><div class="m1-cover-switch" role="group" aria-label="Project cover view"><button type="button" data-cover-view="island" aria-pressed="true">Island</button><button type="button" data-cover-view="mainland" aria-pressed="false">Mainland</button></div></div>`;
 cover.addEventListener('click',e=>{const target=e.target.closest('[data-cover-view]');if(target){const region=target.dataset.coverView;cover.querySelector('img').src='assets/m1-'+region+'-cover.png';cover.querySelector('img').alt='CGI interpretation of the M1 '+(region==='island'?'Island reference masterplan':'Mainland reference perspective');cover.querySelectorAll('[data-cover-view]').forEach(b=>b.setAttribute('aria-pressed',String(b===target)));}if(e.target.closest('[data-cover-delivery]'))view.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});});overview.prepend(cover);
 setupAtmReviews(view);
 updateCurve=setupDeliveryCurve($('monitor-curve'));
 view.addEventListener('click',onClick);
 view.addEventListener('change',e=>{const t=e.target,pick=t.closest('[data-monitor-pick]');if(t.id==='package-log-mode'||t.id==='package-evidence'){renderRegister();return;}if(t.id==='combine-assets'){combineAssets=t.checked;renderRegister();return;}if(t.id==='monitor-depth'){renderExport(selected());return;}if(t.id==='monitor-register-workflow'){registerWorkflow=t.value;page=0;renderRegister();return;}if(!pick)return;
  if(t.matches('[data-monitor-value]')){const k=pick.dataset.monitorPick,v=t.dataset.monitorValue;set(k,t.checked?[...sel(k),v]:sel(k).filter(x=>x!==v));render();}
  if(t.id==='monitor-from'||t.id==='monitor-to'){filters.start=$('monitor-from').value;filters.end=$('monitor-to').value;page=0;render();}});
 view.addEventListener('input',e=>{if(e.target.matches('[data-monitor-find]')){pickSearch=e.target.value;renderFilters();}if(e.target.id==='monitor-q'){filters.q=e.target.value.trim();page=0;render();}});
 view.addEventListener('keydown',e=>{if(e.key==='Escape'&&openPick){const k=openPick;openPick=null;renderFilters();view.querySelector('[data-monitor-pick="'+k+'"]>button')?.focus();}if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-monitor-region]')){e.preventDefault();e.target.click();}});
 document.addEventListener('pointerdown',e=>{if(openPick&&!e.target.closest?.('#delivery-monitor [data-monitor-pick]')){openPick=null;pickSearch='';renderFilters();}});
 render();
}
let palette=deliveryPalette([]);
function marker(k,v){return originatorDot(k==='asset'?palette.assets.get(v):k==='actualOriginator'?palette.companies.get(v):null);}
export function updateDeliveryMonitor(data){source={...source,...data};report=buildDeliveryMonitor({...source,arxSnapshot:H?.getReviews?.()});
 palette=deliveryPalette(report.rows,H?.getCompanies?.());
 for(const r of report.rows){
  const company=palette.assets.get(r.scopeId);
  if(company){r.actualOriginator=company.party;r.actualOriginatorColor=company.color;}
 }
 registerRows=buildMainRegister(report.rows,source.midp?.submissionGaps,source.scope?.rows||[]);assets=new Map(report.rows.map(r=>[deliveryValue(r,'asset'),{label:r.assetLabel,region:r.region,designer:r.originalDesigner,basis:r.designBasis}]));
 packageRows=report.rows.map(packageRow);packageRegister=registerRows.map(packageRow);
 evidence=source.midp?.packageTracker?packageEvidence(source.midp.packageTracker,report.rows):null;
 const parcels=new Map();for(const a of source.scope?.rows||[]){if(!parcels.has(a.zone))parcels.set(a.zone,new Set());parcels.get(a.zone).add(String(a.parcel??''));}
 regionCodes=new Map([...parcels].filter(([,codes])=>codes.size===1&&/^\d+$/.test([...codes][0])).map(([zone,codes])=>[zone,[...codes][0]]));render();}

function onClick(e){const t=e.target,by=name=>t.closest('[data-monitor-'+name+']'),pick=by('pick');
 const cell=t.closest('[data-stage-measure]');
 if(cell||t.id==='register-cell'){
  registerCell=cell?{stage:cell.dataset.stageCode,scope:cell.dataset.stageScope,measure:cell.dataset.stageMeasure}:null;
  registerMode='all';registerWorkflow='';page=0;openPick=null;
  renderRegister();
  const heading=$('register-heading');heading.tabIndex=-1;heading.focus({preventScroll:true});
  heading.closest('.dm-register').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  return;
 }
 if(t.closest('#monitor-reset,[data-delivery-view],[data-monitor-state],[data-monitor-region],[data-monitor-drill],[data-select-stage]'))registerCell=null;
 const switcher=t.closest('[data-delivery-view]');
 if(switcher){
  const next=switcher.dataset.deliveryView==='packages';
  if(packageView&&!next){
   for(const k of ['asset','discipline'])if(sel(k).includes('General')){
    if(sel(k).length===1)filters.packageGeneral=['yes'];
    delete filters[k];
   }
  }
  packageView=next;page=0;openPick=null;render();return;
 }
 if(t.closest('#package-log-export')){H.csv('M1_SAPAC_Submission_Records_'+$('package-log-mode').value+'_'+report.asOf+'.csv',reviewTable(logRows()));return;}
 const detail=t.closest('[data-package-index]');
 if(detail){
  const target=packageData.packages[Number(detail.dataset.packageIndex)].filters;
  delete filters.asset;delete filters.discipline;delete filters.packageGeneral;
  Object.assign(filters,target);
  page=0;packageView=false;openPick=null;render();showRegister();return;
 }
 if(t.closest('#monitor-completed')){
  set('state',completedSelected()?[]:[...COMPLETED_STATES]);openPick=null;render();return;
 }
 if(pick&&t.closest('[data-monitor-pick]>button')){openPick=openPick===pick.dataset.monitorPick?null:pick.dataset.monitorPick;pickSearch='';renderFilters();return;}
 if(t.closest('#monitor-code-wrong')){set('codeWrong',sel('codeWrong').length?[]:['yes']);openPick=null;render();return;}
 if(t.closest('#monitor-in-arx')){
  const enable=!sel('inArxReviews').length;
  set('inArxReviews',enable?['yes']:[]);openPick=null;
  if(enable){registerMode='all';registerWorkflow='';}
  render();if(enable)checkArxReviews();return;
 }
 if(t.closest('#monitor-internal-only')){set('internalOnly',sel('internalOnly').length?[]:['yes']);openPick=null;render();return;}
 const mode=t.closest('[data-register-mode]');if(mode){registerMode=mode.dataset.registerMode;page=0;renderRegister();return;}if(t.id==='monitor-register-excel'){if(packageView)exportPackages();else exportRegisterExcel();return;}
 const clear=by('clear');if(clear){const k=clear.dataset.monitorClear;if(k==='dates'){delete filters.start;delete filters.end;}else if(k==='q'){delete filters.q;$('monitor-q').value='';}else delete filters[k];page=0;render();return;}
 if(t.closest('#monitor-reset')){$('package-evidence').value='';$('package-log-mode').value='all';combineAssets=false;$('combine-assets').checked=false;registerMode='all';registerWorkflow='';filters={};split=null;expanded.clear();expandAll=false;page=0;openPick=null;$('monitor-q').value='';render();return;}
 const crumb=by('crumb');if(crumb){for(const k of HIERARCHY.slice(Number(crumb.dataset.monitorCrumb)+1))delete filters[k];split=null;page=0;render();return;}
 const sp=by('split');if(sp){split=sp.dataset.monitorSplit;expanded.clear();expandAll=false;render();return;}
 const ex=by('expand');if(ex){const id=ex.dataset.monitorExpand;if(expanded.has(id))expanded.delete(id);else expanded.add(id);render();return;}
 const vw=by('view');if(vw){stageColumns=vw.dataset.monitorView==='stage';expanded.clear();expandAll=false;render();return;}
 if(t.id==='monitor-expand'){expandAll=!expandAll;expanded.clear();render();return;}
 const sc=by('scale');if(sc){scale=sc.dataset.monitorScale;render();return;}
 const so=by('sort');if(so){sort=so.dataset.monitorSort;render();return;}
 const type=by('type');if(type){const v=type.dataset.monitorType;set('category',sel('category').includes(v)?sel('category').filter(x=>x!==v):[...sel('category'),v]);render();return;}
 const state=by('state'),region=by('region'),group=by('group');
 if(region){const v=region.dataset.monitorRegion;
  // A card adds its region to the selection or takes it out again; a coloured segment opens that region and status alone.
  const next=state?[v]:sel('region').includes(v)?sel('region').filter(x=>x!==v):[...sel('region'),v];set('region',next);
  // Deeper selections only survive while they still belong to a selected region.
  if(next.length)set('asset',sel('asset').filter(a=>next.includes(assets.get(a)?.region)));if(next.length!==1&&!sel('asset').length){delete filters.discipline;delete filters.stage;}
  if(state)set('state',[state.dataset.monitorState]);split=null;page=0;render();if(state)showRegister();return;}
 if(group&&(state||by('drill'))){const path=JSON.parse(group.dataset.monitorGroup);for(const [k,v] of Object.entries(path)){set(k,[v]);if(k==='asset'&&sel('region').length!==1&&assets.get(v))set('region',[assets.get(v).region]);}const cell=by('stage');if(cell)set('stage',[cell.dataset.monitorStage]);if(state)set('state',[state.dataset.monitorState]);split=null;render();if(state)showRegister();return;}
 if(state){const v=state.dataset.monitorState;set('state',sel('state').includes(v)?[]:[v]);render();return;}
 if(t.id==='monitor-prev'){page--;renderRegister(selected());return;}
 if(t.id==='monitor-next'){page++;renderRegister(selected());return;}
 const stagePick=t.closest('[data-select-stage]');
 if(stagePick){set('stage',stagePick.getAttribute('aria-pressed')==='true'?[]:[stagePick.dataset.selectStage]);openPick=null;render();return;}
 if(t.id==='stage-download'){
  const rows=selected();t.disabled=true;$('stage-error').textContent='';
  exportStageXlsx(rows,report.asOf,contextText(rows),downloadName('Deliverables_by_Stage'),report.sources).catch(e=>{$('stage-error').textContent='Excel export failed. '+e.message;}).finally(()=>{t.disabled=!selected().length;});return;
 }
 if(t.id==='monitor-midp'){const picker=$('monitor-midp-scope');picker.disabled=sel('deliveryScope').length===1;picker.value=picker.disabled?sel('deliveryScope')[0]:'combined';$('monitor-midp-context').textContent=contextText(selected());$('monitor-midp-note').textContent='';$('monitor-midp-dialog').showModal();return;}
 if(t.id==='monitor-midp-go'){e.preventDefault();exportMidpSelection();return;}
 if(t.id==='monitor-xlsx'){$('monitor-export-scope').textContent=contextText(selected());$('monitor-export-note').textContent='';$('monitor-export').showModal();return;}
 if(t.id==='monitor-export-go'){e.preventDefault();exportXlsx();return;}
 if(t.id==='monitor-csv')exportCsv();
 if(t.id==='monitor-ppt')exportPpt();
}
// Both screens have already applied their filters and scope. Export exactly
// those TIDP row IDs without a second scope split during server rollouts.
export async function fetchMidpRows(config,generation,rows){
 if(!rows.length)throw Error('No deliverables match this scope and the selected filters.');
 const headers={'Content-Type':'application/json'};
 if(config.companyServer)headers['X-CSRFToken']=document.cookie.split('; ').find(v=>v.startsWith('csrftoken='))?.slice(10)||'';
 return fetch(config.apiOrigin+'/api/midp/export',{method:'POST',headers,body:JSON.stringify({exportScope:'combined',generation,rowIds:rows.map(r=>r.id)}),cache:'no-store'});
}
async function exportMidpSelection(){
 const button=$('monitor-midp-go'),rows=selected(),mode=$('monitor-midp-scope').value,fileName=downloadName('MIDP',{scope:mode});
 midpExportBusy=true;button.disabled=true;button.textContent='Preparing Excel…';$('monitor-midp-note').textContent='';
 try{
  const chosen=mode==='combined'?rows:rows.filter(r=>deliveryValue(r,'deliveryScope')===mode);
  const response=await fetchMidpRows(H.config,source.midp.generation,chosen);
  if(!response.ok){const error=await response.json();throw Error(error.error||'MIDP export unavailable.');}
  const url=URL.createObjectURL(await response.blob()),link=document.createElement('a');link.href=url;link.download=fileName;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('monitor-midp-note').textContent='MIDP downloaded.';
 }catch(error){$('monitor-midp-note').textContent=error.message;}finally{midpExportBusy=false;button.disabled=false;button.textContent='Export MIDP · Excel ↓';renderExport(selected());}
}
function showRegister(){document.querySelector('#delivery-monitor .dm-register')?.scrollIntoView({behavior:'smooth',block:'nearest'});}
function downloadName(kind,{include=null,scope,register=false}={}){
 const sections=[];
 if(include){
  const chosen=EXPORT_SECTIONS.map(([k])=>k).filter(k=>include[k]);
  if(chosen.length===EXPORT_SECTIONS.length)sections.push('Full-with-Register');
  else if(chosen.length===EXPORT_SECTIONS.length-1&&!include.register)sections.push('Summary');
  else sections.push(...chosen.map(k=>k[0].toUpperCase()+k.slice(1)));
  for(const k of chosen)if(include.split?.[k])sections.push(k+'-by-'+include.split[k]);
  if(include.register&&registerMode!=='all')sections.push('Register-'+registerMode);
 }
 const packages=kind==='Packages';
 if(packages&&evidence&&$('package-evidence').value)sections.push($('package-evidence').selectedOptions[0].textContent);
 if(registerCell&&(register||include?.register)){
  if(registerCell.scope!=='total')sections.push(registerCell.scope+'-scope');
  if(registerCell.stage)sections.push('Stage-'+registerCell.stage);
  sections.push(measures[registerCell.measure]);
 }
 const workflow=(register||include?.register)&&registerWorkflow?registerWorkflow.replace(/^id:/,''):'';
 return excelFilename(kind,{date:report.asOf,filters,completed:completedSelected(),scope,sections,
  mode:register?registerMode:'all',workflow,combine:packages&&combineAssets,count:packages?packageData.packages.length:null});
}
function exportCsv(){
 if(packageView){H.csv(downloadName('Packages',{register:true}).replace(/\.xlsx$/,'.csv')+'.csv',[packageData.headers,...packageData.packages.map(g=>g.cells)]);return;}
 H.csv('M1_Delivery_Register_'+report.asOf+'.csv',mainRegisterTable(selectedRegister()));}
async function exportRegisterExcel(){const rows=selectedRegister(),fileName=downloadName('Delivery_Register',{register:true}),button=$('monitor-register-excel');button.disabled=true;$('monitor-register-error').textContent='';try{const XLSX=await import('./assets/xlsx.mjs'),book=createMainRegisterWorkbook(XLSX,rows),bytes=XLSX.write(book,{type:'array',bookType:'xlsx'}),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');a.href=url;a.download=fileName;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){$('monitor-register-error').textContent='Excel export failed: '+e.message;}finally{renderRegister();}}
async function exportPpt(){const button=$('monitor-ppt'),rows=selected(),path=deliveryPath(filters);button.disabled=true;button.textContent='Preparing…';let note='PowerPoint downloaded.';
 try{await exportDeliveryPpt({rows,report,context:contextText(rows),depth:$('monitor-depth').value,start:exportStart(),stageColumns,stageList:visibleStages(),title:path.length?full(path.at(-1),sel(path.at(-1))[0])+' delivery status':active()?'Selected deliverables':'Project delivery progress'});}catch(e){note='PowerPoint could not be created. Please try again. '+e.message;}
 render();$('monitor-message').textContent=note;$('monitor-message').hidden=false;}

// Executive workbook for the current selection; the dialog chooses which parts go in.
async function exportXlsx(){const button=$('monitor-export-go'),note=$('monitor-export-note'),rows=selected(),path=deliveryPath(filters),include=Object.fromEntries([...document.querySelectorAll('[data-export-section]')].map(b=>[b.dataset.exportSection,b.checked]));
 include.split=Object.fromEntries([...document.querySelectorAll('[data-export-split]')].map(b=>[b.dataset.exportSplit,b.value]));
 if(!Object.values(include).some(v=>v===true)){note.textContent='Choose at least one part to include.';return;}
 button.disabled=true;button.textContent='Preparing…';
 try{const done=await exportDeliveryXlsx({rows,report,fileName:downloadName('Delivery_Status',{include}),registerRows:selectedRegister(),include,context:contextText(rows),title:'M1 '+(path.length?full(path.at(-1),sel(path.at(-1))[0])+' delivery status':active()?'delivery status · selected deliverables':'delivery status')});$('monitor-export').close();$('monitor-message').textContent='Excel downloaded: '+done.fileName+'.'+(done.logos.sapac?'':' The SAPAC logo file is not on the site yet, so the name is written as text.');$('monitor-message').hidden=false;}
 catch(e){note.textContent='The workbook could not be created. Please try again. '+e.message;}
 button.disabled=false;button.textContent='Excel ↓';}
function ring(counts,width){let offset=0;const arcs=DELIVERY_STATES.map(s=>{const share=counts.total?counts[s.key]/counts.total*100:0,html=share?'<circle data-monitor-state="'+s.key+'" cx="60" cy="60" r="46" pathLength="100" fill="none" stroke="'+s.color+'" stroke-width="'+width+'" stroke-dasharray="'+share+' '+(100-share)+'" stroke-dashoffset="'+(-offset)+'"><title>'+H.esc(s.label+': '+num(counts[s.key])+' of '+num(counts.total)+' ('+pct(counts[s.key],counts.total)+')')+'</title></circle>':'';offset+=share;return html;}).join('');
 return '<div class="dm-ring"><svg viewBox="0 0 120 120" role="img" aria-label="'+H.esc(DELIVERY_STATES.map(s=>s.label+': '+counts[s.key]).join(', '))+'"><circle cx="60" cy="60" r="46" fill="none" stroke="#f3f3f0" stroke-width="'+width+'"/>'+arcs+'</svg><div><strong>'+(report?.loaded?num(counts.total):'—')+'</strong><span>deliverables</span></div></div>';}
function stack(counts,width){return '<div class="dm-stack" style="width:'+width+'%">'+DELIVERY_STATES.filter(s=>counts[s.key]).map(s=>'<span style="width:'+counts[s.key]/counts.total*100+'%;background:'+s.color+'"></span>').join('')+'</div>';}

function renderFilters(rows=selected()){const {esc}=H,host=$('monitor-filter-options'),menu=k=>openPick===k;
 const except=k=>sel(k).length?without(k):rows;
 host.innerHTML=PICKS.filter(k=>k!=='packageParcel'||packageView||sel(k).length).map((k,i)=>{const chosen=sel(k),tally=new Map();if(menu(k))for(const r of except(k)){const v=deliveryValue(r,k);tally.set(v,(tally.get(v)||0)+1);}for(const v of chosen)if(!tally.has(v))tally.set(v,0);
   const completed=k==='state'?'<button id="monitor-completed" aria-pressed="'+completedSelected()+'" title="Submitted to SAPAC, submitted to MACE or approved by MACE">Completed <strong>'+num(COMPLETED_STATES.reduce((n,v)=>n+(tally.get(v)||0),0))+'</strong></button>':'';
   let options=[...tally].sort((a,b)=>cmp(text(k,a[0]),text(k,b[0])));const available=options.length,name=FIELDS[k][0];if(menu(k)&&pickSearch)options=options.filter(([v])=>full(k,v).toLowerCase().includes(pickSearch.toLowerCase()));
   return '<div class="dm-pick'+(chosen.length?' on':'')+(menu(k)?' open':'')+(i>3?' right':'')+'" data-monitor-pick="'+k+'"><button aria-expanded="'+menu(k)+'">'+name+' <em>'+(k==='state'&&completedSelected()?'Completed':chosen.length===1?esc(brief(k,chosen[0])):chosen.length||'All')+'</em><i>▾</i></button>'+(menu(k)?'<div class="dm-menu">'+completed+(available>8?'<input type="search" data-monitor-find placeholder="Find '+name.toLowerCase()+'" aria-label="Find '+name.toLowerCase()+'" value="'+esc(pickSearch)+'">':'')+'<div class="dm-options">'+(options.map(([v,count])=>'<label title="'+esc(full(k,v))+'"><input type="checkbox" data-monitor-value="'+esc(v)+'"'+(chosen.includes(v)?' checked':'')+'><span>'+marker(k,v)+esc(text(k,v))+(k==='asset'&&sel('region').length!==1&&assets.get(v)?' <small>'+esc(assets.get(v).region)+'</small>':'')+'</span><small>'+num(count)+'</small></label>').join('')||'<p class="dm-cap">No matching options</p>')+'</div><div class="dm-menufoot"><span>'+available+' in current selection</span><button class="dm-link" data-monitor-clear="'+k+'">Clear</button></div></div>':'')+'</div>';}).join('')
  +'<div class="dm-pick right'+(dated()?' on':'')+(menu('dates')?' open':'')+'" data-monitor-pick="dates"><button aria-expanded="'+menu('dates')+'">Planned <em>'+(dated()?esc(period()):'Any date')+'</em><i>▾</i></button>'+(menu('dates')?(()=>{const all=without('dates');return '<div class="dm-menu"><label class="dm-date">From<input type="date" id="monitor-from" value="'+esc(filters.start||'')+'"></label><label class="dm-date">To<input type="date" id="monitor-to" value="'+esc(filters.end||'')+'"></label>'+(invalidDates()?'<p class="dm-cap dm-warn">Choose an end date on or after the start date.</p>':'')+'<div class="dm-menufoot"><span>'+num(all.filter(r=>r.plannedDate).length)+' of '+num(all.length)+' have a planned date. A date range leaves out undated deliverables.</span><button class="dm-link" data-monitor-clear="dates">Clear</button></div></div>';})():'')+'</div>'
  +'<div class="dm-pick'+(sel('inArxReviews').length?' on':'')+'"><button id="monitor-in-arx" aria-pressed="'+!!sel('inArxReviews').length+'" title="MIDP deliverables in open or closed ARX reviews in Autodesk, including those later sent to SAPAC.">In ARX reviews <em>'+(H.getReviews()?.source==='forma'?num(except('inArxReviews').filter(r=>r.arxReviews?.length).length):'—')+'</em></button></div>'
  +'<div class="dm-pick'+(sel('internalOnly').length?' on':'')+'"><button id="monitor-internal-only" aria-pressed="'+!!sel('internalOnly').length+'" title="Internal ACC review exists, with no matched SAPAC or MACE submission in the current logs.">Internal only · not sent to SAPAC <em>'+num(except('internalOnly').filter(r=>r.internalOnly).length)+'</em></button></div>'
  +'<div class="dm-pick'+(sel('codeWrong').length?' on':'')+'"><button id="monitor-code-wrong" aria-pressed="'+!!sel('codeWrong').length+'" title="These deliverables carry a discipline code in their number that belongs to another tab than the one listing them. Building chilled water listed on another tab is counted as MECH. CHW, SWD and EL424 fire-alarm classifications are recognised. Company tabs in General are not treated as engineering disciplines. Model, general and cover-sheet codes are not checked.">Wrong discipline code <em>'+num(except('codeWrong').filter(r=>r.codeCheck==='wrong').length)+'</em></button></div>';
 const find=host.querySelector('[data-monitor-find]');if(find){find.focus();find.setSelectionRange(find.value.length,find.value.length);}
 if(openPick)document.dispatchEvent(new Event('m1-monitor-menu'));
}
function renderScope(rows){const {esc}=H,path=deliveryPath(filters),chip=(k,label,value,colour)=>'<span class="dm-chip">'+(colour?'<i style="background:'+colour+'"></i>':'')+'<b>'+label+'</b>'+esc(value)+'<button class="dm-link" data-monitor-clear="'+k+'" aria-label="Remove '+label+' filter">×</button></span>';
 $('monitor-crumbs').innerHTML='<button data-monitor-crumb="-1"'+(path.length?'':' class="here" aria-current="true"')+'>Whole project</button>'+path.map((k,i)=>'<s>›</s><button data-monitor-crumb="'+i+'"'+(i===path.length-1?' class="here" aria-current="true"':'')+' title="'+esc(full(k,sel(k)[0]))+'">'+esc(brief(k,sel(k)[0]))+'</button>').join('');
 $('monitor-chips').innerHTML=Object.keys(FIELDS).filter(k=>!path.includes(k)&&sel(k).length).map(k=>chip(k,FIELDS[k][0],k==='state'&&completedSelected()?'Completed':sel(k).length>2?sel(k).length+' '+FIELDS[k][1]:sel(k).map(v=>brief(k,v)).join(', '),k==='state'&&sel(k).length===1?STATE[sel(k)[0]]?.color:''))
  .join('')+(dated()?chip('dates','Planned',period()):'')+(filters.q?chip('q','Search',filters.q):'');
 $('monitor-denom').innerHTML=report?.loaded?'<strong>'+num(rows.length)+'</strong> of '+num(report.rows.length)+' project deliverables · '+pct(rows.length,report.rows.length)+' · <span class="dm-scopetext" title="Only green asset stages count as Original. All other deliverables count as Additional, including RIBA 2 and project general documents.">'+num(rows.filter(r=>deliveryValue(r,'deliveryScope')==='original').length)+' original · '+num(rows.filter(r=>deliveryValue(r,'deliveryScope')==='additional').length)+' additional</span>':'';
 return path;}
function renderStages(rows){
 const {stages,total}=stageQuantities(rows,report.sources);
 const labels={planned:'Planned · all selected MIDP deliverables, including undated ones',available:'Available · in open or closed ARX reviews',delivered:'Delivered · recorded ARX to SAPAC submission'};
 const cells=r=>STAGE_SCOPES.map(scope=>STAGE_MEASURES.map(measure=>{
  const n=r[scope][measure],stage=r.stage||'';
  if(n===null)return '<td class="pad-'+measure+'">—</td>';
  const label=H.esc('Open register · '+cellLabel({stage,scope,measure})+' · '+num(n));
  return '<td class="pad-'+measure+'"><button type="button" data-stage-code="'+H.esc(stage)+'" data-stage-scope="'+scope+'" data-stage-measure="'+measure+'" aria-controls="document-table" title="'+label+'" aria-label="'+label+'">'+num(n)+'</button></td>';
 }).join('')).join('');
 const headings=STAGE_SCOPES.map(k=>'<th colspan="3" scope="colgroup">'+k[0].toUpperCase()+k.slice(1)+'</th>').join('');
 const columns=STAGE_MEASURES.map(m=>'<th scope="col" class="pad-'+m+'" title="'+labels[m]+'" aria-label="'+labels[m]+'">'+m[0].toUpperCase()+'</th>').join('');
 $('stage-download').disabled=!total.total.planned;
 $('stage-summary').innerHTML='<table aria-label="Deliverables by stage and scope" aria-describedby="stage-key"><thead><tr><th rowspan="2" scope="col">Stage</th>'+headings+'</tr><tr>'+columns.repeat(3)+'</tr></thead><tbody>'+
 stages.map(r=>'<tr><th scope="row"><button class="dm-link" data-select-stage="'+H.esc(r.stage)+'" aria-pressed="'+(sel('stage').length===1&&sel('stage')[0]===r.stage)+'"><span class="stage-full">'+H.esc(r.label)+'</span><span class="stage-short">'+H.esc(r.stage==='XX'?'Gen':r.stage)+'</span></button></th>'+cells(r)+'</tr>').join('')+
 '</tbody><tfoot><tr><th scope="row">Total</th>'+cells(total)+'</tr></tfoot></table>';
}
function visibleStages(){return deliveryMatrixStages(report?.rows||[]).filter(s=>!sel('stage').length||sel('stage').includes(s));}
function render(){if(!H)return;if($('atm-reviews')?.open)renderAtmReviews();const {esc}=H,rows=selected(),counts=deliveryCounts(rows),path=renderScope(rows),k=currentSplit(),loaded=!!report?.loaded;
 renderFilters(rows);
 $('monitor-outlook').hidden=packageView||!loaded;
 if(loaded&&!packageView)renderStages(rows);
 if(loaded&&!packageView)updateCurve(rows,report);
 $('monitor-summary-title').textContent=path.length?brief(path.at(-1),sel(path.at(-1))[0])+' status':active()?'Selection status':'Project status';
 const rate=deliveryRates(counts);
 $('monitor-kpis').innerHTML=loaded?[['Completion','submitted to SAPAC or beyond',rate.completed],['Approval','approved by MACE',rate.approved]].map(([name,note,n])=>'<div title="'+esc(name+': '+num(n)+' of '+num(counts.total)+' selected deliverables '+note)+'"><span>'+name+'</span><strong>'+pct(n,counts.total)+'</strong><small>'+num(n)+' of '+num(counts.total)+' · '+note+'</small>'+(name==='Completion'&&rows.some(r=>r.maceOnly)?'<small class="dm-mace-note">Includes '+num(rows.filter(r=>r.maceOnly).length)+' with a MACE record only</small>':'')+'</div>').join(''):'';
 $('monitor-donut').innerHTML=ring(counts,15);
 $('monitor-legend').innerHTML=DELIVERY_STATES.map(s=>'<button data-monitor-state="'+s.key+'" aria-pressed="'+sel('state').includes(s.key)+'" title="'+esc(s.label)+'"'+(counts[s.key]?'':' class="zero"')+'><i style="background:'+s.color+'"></i><span>'+SHORT[s.key]+'</span><strong>'+num(counts[s.key])+'</strong><small>'+pct(counts[s.key],counts.total)+'</small></button>').join('');
 document.dispatchEvent(new Event('m1-monitor-summary'));
 $('monitor-legend-cap').textContent='% of '+num(counts.total)+' selected deliverables. Click a status to filter.';
 const typed=without('category'),types=deliveryGroups(typed,'category').sort((a,b)=>b.counts.total-a.counts.total),typeMax=Math.max(1,...types.map(g=>g.counts.total));
 $('monitor-types-sub').textContent=loaded?types.length+' MIDP categor'+(types.length===1?'y':'ies')+' · '+num(typed.length):'';
 // Square-root widths keep the small categories visible beside drawings; the quantity is always printed.
 $('monitor-types').innerHTML=types.map(g=>'<button class="dm-mini" data-monitor-type="'+esc(g.value)+'" aria-pressed="'+sel('category').includes(g.value)+'" title="'+esc(g.label+': '+num(g.counts.total)+' · '+pct(g.counts.total,typed.length)+' of '+num(typed.length))+'"><span>'+esc(g.label)+'</span><div class="dm-track">'+stack(g.counts,Math.max(2,Math.sqrt(g.counts.total/typeMax)*100))+'</div><b>'+num(g.counts.total)+'</b></button>').join('');
 const regional=without('region'),regions=deliveryGroups(regional,'region');
 $('monitor-regions-sub').textContent=loaded?'share of '+num(regional.length)+' deliverables · '+(sel('region').length?'click a card to add or remove it':'click cards to select one or more'):'';
 $('monitor-regions').innerHTML=regions.map(g=>'<div class="dm-region'+(sel('region').includes(g.value)?' sel':sel('region').length?' dim':'')+'" data-monitor-region="'+esc(g.value)+'" role="button" tabindex="0" aria-pressed="'+sel('region').includes(g.value)+'">'+ring(g.counts,17)+'<div><h3>'+esc(text('region',g.value))+'</h3><p>'+pct(g.counts.total,regional.length)+' of '+num(regional.length)+'</p><ul>'+DELIVERY_STATES.filter(s=>g.counts[s.key]).map(s=>'<li><i style="background:'+s.color+'"></i>'+SHORT[s.key]+'<b>'+num(g.counts[s.key])+'</b></li>').join('')+'</ul></div></div>').join('');
 for(const b of document.querySelectorAll('[data-monitor-split]'))b.setAttribute('aria-pressed',String(b.dataset.monitorSplit===k));
 for(const b of document.querySelectorAll('[data-monitor-scale]'))b.setAttribute('aria-pressed',String(b.dataset.monitorScale===scale));
 for(const b of document.querySelectorAll('[data-monitor-sort]'))b.setAttribute('aria-pressed',String(b.dataset.monitorSort===sort));
 const parties=[...new Set(rows.map(r=>r.actualOriginator))].filter(p=>palette.companies.has(p)).sort(cmp);
 $('monitor-companies').innerHTML=parties.length && (k==='asset'||k==='actualOriginator')?'<strong>Actual originator</strong>'+parties.map(p=>'<span>'+originatorDot(palette.companies.get(p))+esc(p)+'</span>').join(''):'';
 const top=deliveryGroups(rows,k),max=Math.max(1,...top.map(g=>g.counts.total));
 // Keep the project stage columns while asset/discipline filters narrow quantities. An explicit stage filter still applies.
 const stageList=k==='stage'?[]:visibleStages(),canCols=stageList.length>0,cols=canCols&&stageColumns?stageList:null;
 const below=HIERARCHY.includes(k)?HIERARCHY.slice(HIERARCHY.indexOf(k)+1).filter(x=>!(cols&&x==='stage')):[],nested=below.length>0;
 $('monitor-level-title').textContent=top.length+' '+(top.length===1?(k==='stage'?FIELDS[k][0]:FIELDS[k][0].toLowerCase()):FIELDS[k][1]);
 $('monitor-view').hidden=!canCols;for(const b of document.querySelectorAll('[data-monitor-view]'))b.setAttribute('aria-pressed',String((b.dataset.monitorView==='stage')===stageColumns));
 $('monitor-expand').hidden=!nested||!top.length;$('monitor-expand').textContent=expandAll?'Collapse all':'Expand all';$('monitor-expand').title='Show '+below.map(x=>FIELDS[x][1]).join(' and ')+' under each '+FIELDS[k][0].toLowerCase();
 const grid=cols?'grid-template-columns:minmax(210px,30%) repeat('+cols.length+',minmax(78px,1fr)) 54px 84px 84px':'';
 const head=cols?cols.map(c=>'<span class="dm-colhead" title="'+esc(stageLabel(c))+'">'+esc(STAGE_SHORT[c]||c)+' <b>'+num(rows.filter(r=>r.stage===c).length)+'</b></span>').join(''):'<span>'+'Status share of each row · quantities shown'+'</span>';
 $('monitor-bars').innerHTML=top.length?'<div class="dm-xscroll"><div'+(cols?' style="min-width:'+(490+cols.length*84)+'px"':'')+'><div class="dm-row dm-rowhead" style="'+grid+'"><span>'+FIELDS[k][0]+(nested?' › '+below.map(x=>FIELDS[x][0]).join(' › '):'')+'</span>'+head+'<span>Qty</span><span title="Submitted to SAPAC or beyond, as a share of the row">Completion</span><span title="Approved by MACE, as a share of the row">Approval</span></div><div class="dm-bars">'+barRows(rows,k,0,{},max,rows.length,cols,grid)+'</div></div></div>'
  :'<p class="dm-empty">'+(loaded?'No deliverables match. Clear a filter.':'Loading the current TIDPs…')+'</p>';
 // Nothing is shown while both logs are loaded. If either has a problem, only the two names appear: green loaded, red not.
 const logs=report?.sources.logs||[],sync=report?.sources.sync,logIssue=stage=>{const l=logs.find(x=>x.stage===stage),e=sync?.logs?.find(x=>x.stage===stage)?.error;return e?(l?'Latest ACC file not loaded: ':'Not loaded: ')+e:l?null:'Not loaded.';};
 const names=[['arxSapac','ARX–SAPAC'],['sapacMace','SAPAC–MACE']].map(([stage,name])=>({name,stage,issue:logIssue(stage),log:logs.find(x=>x.stage===stage)}));
 $('monitor-message').innerHTML=!loaded?'Loading the project delivery plan…':names.some(n=>n.issue)?names.map(n=>'<strong class="'+(n.issue?'dm-bad':'dm-good')+'" title="'+esc(n.issue||'Loaded · log date '+n.log.asOf+' · '+num(n.log.matched)+' matched')+'">'+n.name+'</strong>').join(''):'';
 $('monitor-message').hidden=!$('monitor-message').innerHTML;
 arxNote();
 // Only the two source names: green when read within the last hour, red otherwise. The time is on hover.
 const synced=t=>!!t&&Date.now()-t<3600000;
 $('monitor-sources').innerHTML=report?[['TIDPs',report.sources.midp],['Tracker',report.sources.tracker]].map(([name,t])=>'<strong class="'+(synced(t)?'dm-good':'dm-bad')+'" title="'+esc(name+(t?' last read '+stamp(t)+' (Dubai)':' not loaded')+(synced(t)?'':' — not synced in the last hour'))+'">'+name+'</strong>').join(''):'';
 renderRegister(rows);renderExport(rows);
}
// One stacked status bar. labels=true prints quantities inside segments that are wide enough.
function statusBar(counts,max,tip,labels){const {esc}=H;return '<div class="dm-barbg"><div class="dm-stack" style="width:'+(scale==='qty'?Math.max(.6,counts.total/max*100):100)+'%">'+DELIVERY_STATES.filter(s=>counts[s.key]).map(s=>{const share=counts[s.key]/counts.total,wide=share*(scale==='qty'?counts.total/max:1);return '<button data-monitor-state="'+s.key+'" style="width:'+share*100+'%;background:'+s.color+'" aria-label="'+esc(tip+' — '+s.label+': '+counts[s.key])+'" title="'+esc(tip+' — '+s.label+': '+num(counts[s.key])+' of '+num(counts.total)+' ('+pct(counts[s.key],counts.total)+')')+'">'+(labels&&wide>.07?num(counts[s.key]):'')+'</button>';}).join('')+'</div></div>';}
// One row per group; a hierarchy row can open to show the next level inside it (asset → discipline → RIBA stage).
// With cols, RIBA stages are columns instead of the last nested level: one status bar and quantity per stage.
function barRows(list,level,depth,parent,max,total,cols,grid){const {esc}=H,after=HIERARCHY.includes(level)?HIERARCHY[HIERARCHY.indexOf(level)+1]:null,next=cols&&after==='stage'?null:after,where=g=>level==='asset'?(assets.get(g.value)?.region||'')+' '+g.label:g.label;
 // Opened levels are scaled to their own largest row, so a small asset's disciplines stay readable.
 const groups=deliveryGroups(list,level).sort(sort==='qty'?(a,b)=>b.counts.total-a.counts.total:(a,b)=>cmp(where(a),where(b)));if(depth)max=Math.max(1,...groups.map(g=>g.counts.total));
 const cells=cols?new Map(groups.map(g=>[g,cols.map(c=>deliveryCounts(g.rows.filter(r=>r.stage===c)))])):null,cellMax=cols?Math.max(1,...[...cells.values()].flat().map(c=>c.total)):0;
 return groups.map(g=>{const path={...parent,[level]:g.value},id=JSON.stringify(path),open=!!next&&expandAll!==expanded.has(id),label=text(level,g.value),info=assets.get(g.value),tip=Object.entries(path).map(([k,v])=>full(k,v)).join(' › ')+(info?.designer?' · Original designer: '+info.designer+' · '+info.basis:'');
  return '<div class="dm-row dm-depth'+depth+'" style="'+grid+'" data-monitor-group="'+esc(id)+'"><div class="dm-namecell" style="padding-left:'+depth*18+'px">'+(next?'<button class="dm-caret" data-monitor-expand="'+esc(id)+'" aria-expanded="'+open+'" aria-label="'+esc((open?'Hide':'Show')+' '+FIELDS[next][1]+' in '+label)+'">'+(open?'▾':'▸')+'</button>':'<span class="dm-caret"></span>')+'<button class="dm-name" data-monitor-drill title="'+esc(tip)+'">'+(level==='asset'?originatorCode(label.split(' · ')[0],palette.assets.get(g.value))+' '+esc(label.split(' · ').slice(1).join(' · '))+contractNameHtml(g.value)+(info?.designer==='Mixed'?'<small class="dm-warn">Mixed · '+esc(info.basis.split(' · ').at(-1))+'</small>':'')+(sel('region').length!==1&&info?'<small>'+esc(info.region)+'</small>':''):marker(level,g.value)+esc(label))+'</button></div>'
   +(cols?cols.map((c,i)=>{const counts=cells.get(g)[i],scope=stageGroupScope(g.rows,c,path.asset),scopeClass=scope==='contractual'?' dm-scope':scope==='additional'?' dm-additional':'',cellTip=tip+' › '+(STAGE_SHORT[c]||c)+(scope?' · '+scope+' stage':'');return counts.total?'<div class="dm-cell'+scopeClass+'" data-monitor-stage="'+esc(c)+'">'+statusBar(counts,cellMax,cellTip,false)+'<button class="dm-cellq" data-monitor-drill title="'+esc(cellTip+': '+num(counts.total)+' of '+num(g.counts.total))+'">'+num(counts.total)+'</button></div>':'<div class="dm-cell dm-none'+scopeClass+'" title="'+esc(cellTip+': no deliverables listed')+'">–</div>';}).join(''):statusBar(g.counts,max,tip,true))
   +'<span class="dm-q" title="'+esc(pct(g.counts.total,total)+' of '+num(total)+' selected deliverables')+'">'+num(g.counts.total)+'</span>'+[['Completion','submitted to SAPAC or beyond',deliveryRates(g.counts).completed],['Approval','approved by MACE',deliveryRates(g.counts).approved]].map(([name,note,n])=>'<span class="dm-p'+(n?' on':'')+'" title="'+esc(name+': '+num(n)+' of '+num(g.counts.total)+' '+note)+'">'+pct(n,g.counts.total)+' <small>'+num(n)+'</small></span>').join('')+'</div>'+(open?barRows(g.rows,next,depth+1,path,max,total,cols,grid):'');}).join('');}
async function exportPackages(){
 const button=$('monitor-register-excel'),data=packageData;
 const workflow=registerWorkflow?$('monitor-register-workflow').selectedOptions[0]?.textContent:'';
 const context=[...Object.keys(FIELDS).filter(k=>sel(k).length).map(k=>k==='state'&&completedSelected()?'Completed':sel(k).map(v=>brief(k,v)).join(', ')),
  dated()?'Planned '+period():'',evidence&&$('package-evidence').value?$('package-evidence').selectedOptions[0].textContent:'',filters.q,registerMode==='all'?'':registerMode==='mapped'?'Mapped':'No ARX–SAPAC match',workflow].filter(Boolean).join(' · ')||'Whole project';
 button.disabled=true;$('monitor-register-error').textContent='';
 try{await exportPackageXlsx(data,report.asOf,context,downloadName('Packages',{register:true}));}
 catch(e){$('monitor-register-error').textContent='Excel export failed: '+e.message;}
 finally{renderRegister();}
}
function logRows(){
 const mode=$('package-log-mode').value;
 return (evidence?.events||[]).filter(e=>mode==='all'||(mode==='excluded'?!!e.reason:!e.reason&&(mode==='active'||mode==='noRef'&&!e.reference||mode==='pending'&&!e.keys.length||mode==='conflict'&&e.trackerDate&&e.date!==e.trackerDate)));
}
function renderEvidence(){
 const {esc}=H,records=evidence.events.filter(e=>!e.reason),codes=evidence.byCode.size;
 $('package-log-caption').textContent='SAPAC project log · '+records.length+' submissions · '+codes+' MIDP packages · '+records.filter(e=>!e.keys.length).length+' to match · '+records.filter(e=>!e.reference).length+' without reference · Tracker '+source.midp.packageTracker.asOf+' / ACC '+(source.midp.packageTracker.accAsOf||'—');
 const [head,...body]=reviewTable(logRows());
 $('package-log-rows').innerHTML='<table><thead><tr>'+head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+body.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v||'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+(body.length?'':'<p>No matching records.</p>');
}
function renderPackages(rows,pending){
 const {esc}=H;
 if(evidence){
  renderEvidence();
  const mode=$('package-evidence').value;
  if(mode)rows=rows.filter(r=>evidenceFilter(evidence.byCode.get(r.packageCode)||[],mode));
 }
 packageData=deliveryPackages(rows,combineAssets);
 if(evidence)packageData=packageColumns(packageData,evidence.byCode,rows);
 const {packages,totals,headers}=packageData;
 $('package-count').textContent=num(packages.length);
 $('monitor-csv').disabled=$('monitor-register-excel').disabled=!packages.length;
 $('package-summary').textContent=evidence?'Package submissions can be partial. Only confirmed documents count toward completion.':'Completed includes submissions to SAPAC or beyond. In ARX reviews includes open and closed reviews.';
 $('monitor-register-sub').textContent=num(packages.length)+(packages.length===1?' package':' packages')+' · '+num(totals[4])+(totals[4]===1?' deliverable':' deliverables');
 $('monitor-register-note').textContent=(pending?num(pending)+' unmapped documents excluded. ':'')+'Select a total to open the register. Quantities are MIDP totals. See the project log for submitted quantities.';
 $('package-table').innerHTML=packages.length?'<table aria-label="Filtered delivery packages"><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+
 packages.map(({cells},index)=>'<tr>'+cells.map((v,i)=>'<td>'+(i===10?'<button class="dm-link" data-package-index="'+index+'" aria-label="Open '+esc(cells.slice(1,6).join(' · '))+' in register">'+num(v)+'</button>':i>10?esc(v||'—'):i>0&&i<6?esc(v):num(v))+'</td>').join('')+'</tr>').join('')+
 '</tbody><tfoot><tr><th colspan="6">'+num(packages.length)+(packages.length===1?' package':' packages')+' · Total</th>'+totals.map(n=>'<td>'+num(n)+'</td>').join('')+(evidence?'<td colspan="4"></td>':'')+'</tr></tfoot></table>':
 '<p class="dm-cap">'+(pending?'Unmapped submissions have no confirmed MIDP package. Switch to Overview to see them in the register.':'No MIDP packages match these filters.')+'</p>';
}
function renderRegister(){const {esc}=H,base=registerBase(),rows=selectedRegister(base),pages=Math.max(1,Math.ceil(rows.length/PAGE));page=Math.max(0,Math.min(page,pages-1));
 const choices=[...new Map(base.flatMap(r=>r.workflows.map(w=>[w.key,w]))).values()].sort((a,b)=>cmp(a.reference,b.reference));
 $('register-cell').hidden=!registerCell;
 $('register-cell').textContent=registerCell?cellLabel(registerCell)+'   ×':'';
 $('register-cell').title='Clear stage selection and show the full filtered register';
 $('monitor-register-workflow').innerHTML='<option value="">All review workflows</option>'+choices.map(w=>'<option value="'+esc(w.key)+'">'+esc((w.reference?'#'+w.reference+' · ':'')+(w.name||'Workflow not provided'))+'</option>').join('');
 if(registerWorkflow&&!choices.some(w=>w.key===registerWorkflow)){registerWorkflow='';page=0;return renderRegister();}$('monitor-register-workflow').value=registerWorkflow;
 for(const b of document.querySelectorAll('[data-register-mode]')){const mode=b.dataset.registerMode,n=selectedRegister(base,mode).length;b.setAttribute('aria-pressed',String(registerMode===mode));b.textContent=({all:'All',mapped:'Mapped',unmapped:'Unmapped',notLogged:packageView?'No file match':'Not in submission log'}[mode])+' · '+num(n);}
 const pending=rows.filter(r=>r.isUnmapped).length;
 const view=$('delivery-monitor');
 view.classList.toggle('show-packages',packageView);
 for(const b of view.querySelectorAll('[data-delivery-view]'))b.setAttribute('aria-pressed',String(packageView===(b.dataset.deliveryView==='packages')));
 $('package-combine').hidden=$('package-table').hidden=!packageView;
 $('package-log').hidden=$('package-evidence').hidden=!packageView||!evidence;
 $('document-table').hidden=packageView;
 $('register-heading').textContent=packageView?'Delivery packages':'Register';
 $('monitor-register-excel').textContent=packageView?'Export packages · Excel ↓':'Export register · Excel';
 $('package-summary').textContent='';$('package-count').hidden=!packageView;
 if(packageView){renderPackages(rows,pending);return;}
 packageData=null;
 $('monitor-register-sub').textContent=report?.loaded?num(rows.length-pending)+' MIDP deliverables'+(pending?' + '+num(pending)+' unmapped submitted documents':''):'';
 $('monitor-register-note').textContent='All page filters apply here. Matching and workflow selectors filter this register. Unmapped submissions are outside the MIDP progress totals. Formats and resubmissions are grouped under one document; workflow quantities show total / mapped / unmapped.';
 const workflows=r=>r.workflows.map(w=>'<div class="submission-workflow"><strong>'+esc(w.name||'Workflow not provided')+'</strong><small>'+esc(w.reference&&!/^\d+$/.test(w.reference)?w.reference+' · ':'')+(w.counts?''+w.counts.total+' / '+w.counts.mapped+' / '+w.counts.unmapped:'')+'</small></div>').join('')||'—';
 const files=r=>r.submissionFiles.length?'<details><summary>'+num(new Set(r.submissionFiles.map(f=>f.name)).size)+' submitted file names</summary>'+[...new Set(r.submissionFiles.map(f=>f.name))].map(n=>'<small>'+esc(n)+'</small>').join('')+'</details>':'';
 $('monitor-rows').innerHTML=rows.slice(page*PAGE,(page+1)*PAGE).map(r=>'<tr'+(r.maceOnly?' class="dm-mace-only"':'')+'><td><strong>'+esc(r.name)+'</strong><small>'+esc(r.description)+'</small>'+files(r)+'</td><td class="nw">'+esc(r.packageCode||'—')+'</td><td class="nw">'+(arxLinks(r)||'—')+'</td><td class="nw">'+esc(workflowNumbers(r)[1]||'—')+'</td><td>'+esc(r.category)+'</td><td class="nw" title="'+esc([r.assetLabel,r.originalDesigner,r.designBasis].filter(Boolean).join(' · '))+'">'+originatorCode(r.assetLabel.split(' · ')[0],palette.assets.get(r.scopeId))+'<small>'+esc(text('region',r.region))+'</small>'+contractNameHtml(r.scopeId)+'</td><td'+(r.codeCheck==='wrong'?' class="dm-codewrong" title="'+esc(r.codeNote)+'"':r.codeCheck==='not-applicable'?' title="'+esc(r.codeNote)+'"':'')+'>'+esc(r.discipline)+(r.codeCheck==='wrong'?'<small>'+(r.listedTab?'listed on '+esc(r.listedTab)+' tab':'number code differs')+'</small>':r.codeCheck==='not-applicable'?'<small>company tab</small>':'')+'</td><td class="nw" title="'+esc(stageLabel(r.stage))+'">'+esc(STAGE_SHORT[r.stage]||r.stage)+'</td><td>'+(r.isUnmapped?'Submitted · match pending':'<span class="monitor-status" data-status="'+r.state+'" title="'+esc(statusLabel(r.state))+'"><i style="background:'+STATE[r.state].color+'"></i>'+SHORT[r.state]+'</span>'+(r.maceOnly?'<small class="dm-mace-note">MACE record only</small>':''))+'</td><td>'+({mapped:'Mapped',unmapped:'Unmapped',notLogged:'Not in submission log'}[r.matchStatus])+'</td><td>'+workflows(r)+'</td><td class="nw">'+esc(r.plannedDate||'—')+'</td><td class="nw">'+esc(r.internalDate||'—')+'</td><td class="nw">'+esc(r.sapacDate||'—')+'</td><td class="nw">'+esc(r.maceDate||'—')+'</td><td>'+esc(r.evidence)+(r.outcome?'<small>'+esc(r.outcome)+'</small>':'')+'</td><td class="nw">'+(r.sourceUrl?'<a href="'+esc(r.sourceUrl)+'" target="_blank" rel="noopener">TIDP · '+esc(r.sheet)+' · '+esc(r.row)+' ↗</a>':r.isUnmapped?esc(r.sourceName)+'<small>Log rows '+esc([...new Set(r.submissionFiles.map(f=>f.sourceRow))].join(', '))+'</small>':esc([r.sheet,r.row].filter(Boolean).join(' · ')))+'</td></tr>').join('')||'<tr><td colspan="17">'+(report?.loaded?'No matching deliverables.':'Loading…')+'</td></tr>';
 $('monitor-page').textContent=(rows.length?num(page*PAGE+1)+'–'+num(Math.min(rows.length,(page+1)*PAGE)):'0')+' of '+num(rows.length);$('monitor-prev').disabled=page===0;$('monitor-next').disabled=page>=pages-1;$('monitor-csv').disabled=$('monitor-register-excel').disabled=!rows.length;}
function renderExport(rows){$('monitor-midp').disabled=midpExportBusy||!report?.loaded||!rows.length||invalidDates()||source.midp?.source?.kind!=='tidp-merge';const slides=1+progressExportPlan(rows,$('monitor-depth').value,exportStart(),stageColumns,visibleStages()).length;$('monitor-ppt').disabled=$('monitor-xlsx').disabled=!report?.loaded||!rows.length||invalidDates();$('monitor-ppt').textContent='PowerPoint · '+slides+' slide'+(slides===1?'':'s')+' ↓';}

let checkingArx=false,arxError=false;
function arxNote(){
 const note=$('arx-live-note'),snap=H.getReviews();
 note.hidden=!sel('inArxReviews').length;
 note.textContent=(checkingArx?'Checking APS… ':arxError?'APS refresh unavailable. ':'')+(snap?.source==='forma'?'ARX reviews · Last complete APS read '+stamp(snap.reportAt)+' Dubai · Open and closed reviews with a unique MIDP match.':'No verified APS review data available.');
}
async function checkArxReviews(){
 if(checkingArx)return;
 checkingArx=true;arxError=false;arxNote();
 try{await H.syncReviews();}catch{arxError=true;}
 finally{checkingArx=false;arxNote();if($('atm-reviews').open)renderAtmReviews();}
}
function arxLinks(row){
 return (row.arxReviews||[]).map(r=>{
  const url=window.M1.formaReviewUrl(r,H.config.projectId),label=H.esc('#'+r.id);
  return '<small title="'+H.esc([r.name,r.status,DateRules.dateKey(r.created)].filter(Boolean).join(' · '))+'">'+(url?'<a href="'+H.esc(url)+'" target="_blank" rel="noopener">'+label+' ↗</a>':label)+'</small>';
 }).join('');
}
function setupAtmReviews(view){
 const dialog=document.createElement('dialog');
 dialog.id='atm-reviews';dialog.className='dm-dialog';dialog.setAttribute('aria-labelledby','atm-title');
 dialog.innerHTML='<div class="atm-header"><h2 id="atm-title">ATM → ARX reviews</h2><button id="atm-download" class="dark-button">Export Excel ↓</button><button id="atm-close" aria-label="Close reviews">Close</button></div>'+
  '<p class="dm-dialog-note">ACC reviews whose name or workflow starts with ATM. Includes files already sent to SAPAC. These filters apply only to this list.</p>'+
  '<div class="atm-filters"><label>Submitted from<input type="date" id="atm-from"></label><label>To<input type="date" id="atm-to"></label><label>Review status<select id="atm-status"><option value="">All</option><option value="OPEN">Open</option><option value="CLOSED">Closed</option></select></label><label>Find<input type="search" id="atm-find" placeholder="Review, file or asset"></label><button id="atm-reset">Clear</button></div>'+
  '<p id="atm-count" role="status"></p><div id="atm-list"></div>';
 document.body.append(dialog);
 const other=$('export-reviews');
 other?.insertAdjacentHTML('beforebegin','<button type="button" data-atm-reviews>ATM → ARX reviews</button>');
 for(const b of [view.querySelector('[data-atm-reviews]'),other?.previousElementSibling]){
  b?.addEventListener('click',()=>{dialog.showModal();checkArxReviews();renderAtmReviews();});
 }
 $('atm-close').onclick=()=>dialog.close();
 dialog.oninput=renderAtmReviews;
 $('atm-reset').onclick=()=>{for(const el of dialog.querySelectorAll('input,select'))el.value='';renderAtmReviews();};
 $('atm-download').onclick=async()=>{
  const data=filteredAtmReviews(),fileName=excelFilename('ATM_to_ARX_Reviews',{date:DateRules.dateKey(Date.now()),filters:atmFilters()});
  if(!data.length)return;
  try{
   const XLSX=await import('./assets/xlsx.mjs');
   XLSX.writeFile(atmReviewWorkbook(XLSX,data),fileName);
  }catch(e){$('atm-count').textContent='Excel export failed. '+e.message;}
 };
}
function atmFilters(){return {from:$('atm-from').value,to:$('atm-to').value,status:$('atm-status').value,q:$('atm-find').value};}
function filteredAtmReviews(){
 const snap=H.getReviews(),data=snap?.source==='forma'?snap.reviews:[];
 return atmReviews(data.map(r=>({...r,date:DateRules.dateKey(r.created),closed:DateRules.dateKey(r.finished),url:window.M1.formaReviewUrl(r,H.config.projectId)})),
 atmFilters());
}
function renderAtmReviews(){
 const {esc}=H, data=filteredAtmReviews(),snap=H.getReviews(),files=data.reduce((n,r)=>n+r.files.length,0);
 const invalid=$('atm-to').value&&$('atm-from').value>$('atm-to').value;
 $('atm-download').disabled=!data.length||!!invalid;
 $('atm-count').textContent=invalid?'Choose an end date on or after the start date.':snap?.source!=='forma'?'ACC reviews are unavailable.':(checkingArx?'Checking APS… ':arxError?'Showing last saved APS data. ':'')+num(data.length)+(data.length===1?' review · ':' reviews · ')+num(files)+(files===1?' file':' files')+' including formats and repeat submissions · Snapshot '+stamp(snap.reportAt);
 $('atm-list').innerHTML=data.map(r=>'<details><summary><strong>#'+esc(r.id)+'</strong><span>'+esc(r.name)+'</span><span>'+esc(r.date)+'</span><span>'+esc(r.status)+'</span><b>'+num(r.files.length)+(r.files.length===1?' file':' files')+'</b></summary><p>'+esc([r.workflow,r.initiator].filter(Boolean).join(' · '))+
 (r.url?' · <a target="_blank" rel="noopener" href="'+esc(r.url)+'">Open ACC review ↗</a>':'')+'</p>'+
 r.files.map(f=>'<div class="atm-file"><span>'+esc(f.name)+'</span><span>'+esc(f.version?'V'+f.version:'')+'</span><span>'+esc(f.status)+'</span></div>').join('')+'</details>').join('');
}
