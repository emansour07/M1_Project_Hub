// M1 Project Hub · premium layer: theme switch, motion and small presentation helpers.
// It only adds classes and decorative elements; data, rendering and navigation stay with app.js.
(()=>{
 const root=document.documentElement,KEY='m1-theme';
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const motion=()=>!reduce.matches;

 // ---- Theme ----
 const stored=()=>{try{return localStorage.getItem(KEY);}catch{return null;}};
 function setTheme(theme,animate){
  if(animate&&motion()){root.classList.add('theme-switching');clearTimeout(setTheme.t);setTheme.t=setTimeout(()=>root.classList.remove('theme-switching'),600);}
  root.dataset.theme=theme;try{localStorage.setItem(KEY,theme);}catch{}
  const b=document.getElementById('theme-toggle');if(b){const dark=theme==='dark';b.setAttribute('aria-pressed',String(dark));b.setAttribute('aria-label',dark?'Switch to light theme':'Switch to dark theme');b.title=dark?'Light theme':'Dark theme';}
  const meta=document.querySelector('meta[name=theme-color]');if(meta)meta.content=theme==='dark'?'#0a0f12':'#0b1316';
 }
 setTheme(stored()||root.dataset.theme||'light',false);
 document.addEventListener('click',e=>{if(e.target.closest('#theme-toggle'))setTheme(root.dataset.theme==='dark'?'light':'dark',true);});

 const ready=fn=>document.readyState==='loading'?document.addEventListener('DOMContentLoaded',fn,{once:true}):fn();
 ready(()=>{
  if(motion())root.classList.add('pm-motion');
  requestAnimationFrame(()=>requestAnimationFrame(()=>root.classList.add('pm-ready')));

  // ---- Scroll: progress bar, compact header, back to top ----
  const bar=document.createElement('div');bar.className='pm-progress';bar.setAttribute('aria-hidden','true');document.body.append(bar);
  const top=document.createElement('button');top.type='button';top.className='pm-top';top.setAttribute('aria-label','Back to top');
  top.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>';
  top.onclick=()=>scrollTo({top:0,behavior:motion()?'smooth':'auto'});document.body.append(top);
  let ticking=false;
  const onScroll=()=>{ticking=false;const y=scrollY,max=document.documentElement.scrollHeight-innerHeight;
   root.style.setProperty('--pm-scroll',max>0?Math.min(1,y/max).toFixed(4):0);root.classList.toggle('pm-scrolled',y>24);top.classList.toggle('show',y>900);};
  addEventListener('scroll',()=>{if(!ticking){ticking=true;requestAnimationFrame(onScroll);}},{passive:true});onScroll();

  // ---- Animate only on load and right after the user acts, not on the 30-second refresh ----
  let animTimer;const animateFor=ms=>{if(!motion())return;root.classList.add('pm-animate');clearTimeout(animTimer);animTimer=setTimeout(()=>root.classList.remove('pm-animate'),ms);};
  animateFor(4500);
  const userActed=e=>{if(e.target.closest&&e.target.closest('main,.workspace-nav,.topbar nav'))animateFor(1400);};
  addEventListener('pointerdown',userActed,true);addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key))userActed(e);},true);

  // ---- Reveal on scroll ----
  const REVEAL='.pm-fig,.pm-fig-head,.page-heading,.m1-project-cover,.dm-head,.kpi-strip,.panel,.dm-card,.dm-region,.charts>*,.duty-card,.guide,.models-bottom>*,.masterplan-pending article,footer';
  const io='IntersectionObserver' in window?new IntersectionObserver(list=>{for(const en of list)if(en.isIntersecting){en.target.classList.add('is-in');io.unobserve(en.target);}},{rootMargin:'0px 0px -6% 0px',threshold:.04}):null;
  const seen=new WeakSet(),loadedAt=performance.now();
  function prepare(scope){
   if(!motion()||!io)return;
   const items=[...(scope.querySelectorAll?scope.querySelectorAll(REVEAL):[])];if(scope.matches?.(REVEAL))items.unshift(scope);
   let i=0;for(const el of items){if(seen.has(el))continue;seen.add(el);
    const r=el.getBoundingClientRect();
    if(!el.offsetParent&&el.tagName!=='FOOTER'){el.classList.add('is-in');continue;} // hidden pages: shown instantly when opened
    const inView=r.top<innerHeight&&r.bottom>0;
    // After the first load, content redrawn in view (filters, the 30-second refresh) stays put instead of fading again.
    if(inView&&performance.now()-loadedAt>2500){el.classList.add('is-in');continue;}
    el.dataset.reveal='';el.style.setProperty('--pm-delay',Math.min(i++,6)*60+'ms');
    if(inView)requestAnimationFrame(()=>requestAnimationFrame(()=>el.classList.add('is-in')));else io.observe(el);}
  }

  // ---- Numbers count up the first time they appear ----
  const lastValue=new Map();
  const NUM=/^([^\d\-]*)(-?[\d,]*\.?\d+)(\s*%?[^\d]*)$/;
  function countUp(el){
   if(!motion()||el.dataset.pmCounted)return;const text=el.textContent.trim(),m=NUM.exec(text);if(!m)return;
   const key=(el.closest('[title],.kpi,.dm-kpis>div,.pm-glance>div')?.querySelector('span')?.textContent||'')+'|'+(el.closest('section,[id]')?.id||'');
   const target=parseFloat(m[2].replace(/,/g,'')),decimals=(m[2].split('.')[1]||'').length,commas=m[2].includes(',')||target>=1000;
   el.dataset.pmCounted='1';const seen=lastValue.has(key);lastValue.set(key,target);
   // Count up once, from zero, the first time a figure appears; later updates show at once.
   const from=0;if(seen||!isFinite(target)||target<=0)return;
   const fmt=v=>m[1]+(commas?v.toLocaleString('en-US',{minimumFractionDigits:decimals,maximumFractionDigits:decimals}):v.toFixed(decimals))+m[3];
   const ease=p=>1-Math.pow(1-p,4),t0=performance.now(),dur=Math.min(1400,600+Math.log10(Math.abs(target-from)+1)*220);
   // Stops at once if app.js writes a new value into the same element.
   const step=now=>{if(el.textContent!==el.dataset.pmTick)return;const p=Math.min(1,(now-t0)/dur);el.textContent=p<1?fmt(Math.max(0,Math.min(target,target*ease(p)))):text;el.dataset.pmTick=el.textContent;if(p<1)requestAnimationFrame(step);};
   el.textContent=fmt(from);el.dataset.pmTick=el.textContent;requestAnimationFrame(step);
  }
  const COUNT='.pm-fig strong,.kpi strong,.dm-kpis strong,.pm-glance strong,.dc-series strong';
  function counters(scope){if(!root.classList.contains('pm-animate'))return;for(const el of scope.querySelectorAll?scope.querySelectorAll(COUNT):[])countUp(el);}

  // ---- Cursor spotlight on cards ----
  document.addEventListener('pointermove',e=>{const c=e.target.closest?.('.panel,.dm-card,.kpi-strip,.dm-region');if(!c)return;if(!c.classList.contains('pm-spot'))c.classList.add('pm-spot');const r=c.getBoundingClientRect();c.style.setProperty('--mx',(e.clientX-r.left)+'px');c.style.setProperty('--my',(e.clientY-r.top)+'px');},{passive:true});

  // ---- Sliding indicator in the section bar ----
  function pill(){
   const nav=document.querySelector('.workspace-nav nav');if(!nav)return;
   let p=nav.querySelector('.pm-pill');if(!p){p=document.createElement('span');p.className='pm-pill';p.setAttribute('aria-hidden','true');nav.prepend(p);}
   const cur=nav.querySelector('a[aria-current=page],button[aria-pressed=true],button[aria-current=page]');
   if(!cur||!cur.offsetParent){p.style.opacity='0';return;}
   const first=!root.classList.contains('pm-pill-ready');if(first)p.style.transition='none';
   p.style.opacity='1';p.style.width=cur.offsetWidth+'px';p.style.height=cur.offsetHeight+'px';p.style.transform='translate('+cur.offsetLeft+'px,'+cur.offsetTop+'px)';
   if(first){p.offsetWidth;p.style.transition='';root.classList.add('pm-pill-ready');}
  }
  addEventListener('resize',()=>requestAnimationFrame(pill),{passive:true});

  // ---- Project glance over the cover image ----
  function glance(){
   const cover=document.querySelector('.m1-cover-visual'),kpis=document.getElementById('monitor-kpis');if(!cover||!kpis)return;
   const cards=[...kpis.children].filter(d=>d.querySelector('strong'));if(!cards.length)return;
   const read=i=>{const d=cards[i];if(!d)return null;const small=d.querySelector('small')?.textContent||'',m=small.match(/([\d,]+)\s+of\s+([\d,]+)/);return {label:d.querySelector('span')?.textContent||'',value:d.querySelector('strong')?.textContent||'',done:m?m[1]:'',total:m?m[2]:''};};
   const c=read(0),a=read(1);if(!c||!c.total)return;
   const pct=v=>Math.max(0,Math.min(1,parseFloat(v)/100||0));
   const items=[['Deliverables',c.total,'In the delivery plan',null],['Completion',c.value,c.done+' submitted to SAPAC or beyond',pct(c.value)],...(a?[['Approval',a.value,a.done+' approved by MACE',pct(a.value)]]:[])];
   let g=cover.querySelector('.pm-glance');const sig=JSON.stringify(items);if(g&&g.dataset.sig===sig)return;
   if(!g){g=document.createElement('div');g.className='pm-glance';g.setAttribute('aria-label','Delivery at a glance');cover.append(g);}
   g.dataset.sig=sig;const esc=s=>String(s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[ch]);
   g.innerHTML=items.map(([l,v,s,m])=>'<div><span>'+esc(l)+'</span><strong>'+esc(v)+'</strong><small>'+esc(s)+'</small>'+(m===null?'':'<div class="pm-meter"><i style="transform:scaleX('+Math.max(.015,m)+')"></i></div>')+'</div>').join('');
   counters(g);
  }

  // ---- Page change: soft entrance ----
  function enterPage(){const page=[...document.querySelectorAll('main > .page, main > section.page')].find(p=>!p.hidden&&p.offsetParent);if(!page||!motion())return;page.classList.remove('pm-enter');void page.offsetWidth;page.classList.add('pm-enter');animateFor(1600);requestAnimationFrame(()=>{prepare(page);counters(page);pill();});}
  addEventListener('hashchange',()=>setTimeout(enterPage,30));

  // ---- Live state for the connection dot ----
  const conn=document.getElementById('connection');
  const live=()=>root.classList.toggle('pm-live',!!conn&&/shared project view/i.test(conn.textContent));

  // ---- Theme switch in the header (the header is rebuilt by the workspace script, so it is re-added when needed) ----
  function toggle(){const host=document.querySelector('.topbar .header-actions');if(!host||host.querySelector('#theme-toggle'))return;
   const b=document.createElement('button');b.type='button';b.id='theme-toggle';b.className='theme-toggle';
   b.innerHTML='<svg class="pm-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></svg><svg class="pm-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>';
   host.prepend(b);setTheme(root.dataset.theme||'light',false);}

  // ---- Watch what app.js renders ----
  let queued=false;const pending=new Set();
  const flush=()=>{queued=false;for(const n of pending){prepare(n);counters(n);}pending.clear();toggle();glance();pill();live();};
  new MutationObserver(list=>{for(const m of list){if(m.type==='childList')for(const n of m.addedNodes){if(n.nodeType===1)pending.add(n);}else if(m.target.nodeType===1&&m.target.matches('[aria-current],[aria-pressed],#connection'))pending.add(m.target);}
   if(!queued){queued=true;requestAnimationFrame(flush);}}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-current','aria-pressed','hidden']});
  toggle();prepare(document.body);counters(document.body);glance();pill();live();
  // Fonts and the injected header can shift the section bar after load.
  setTimeout(pill,400);document.fonts?.ready?.then(pill);
 });
})();

// ---- Second pass: status figures, section icons, page badges and chart gradients ----
(()=>{
 const NS='http://www.w3.org/2000/svg';
 const I={
  layers:'<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17.5 9 5 9-5" opacity=".55"/>',
  pie:'<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  bars:'<path d="M5 20V11M10 20V5M15 20v-6M20 20V9"/>',
  map:'<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.6"/>',
  table:'<rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M3.5 9.5h17M9 9.5V20"/>',
  trend:'<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  calendar:'<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  check:'<path d="M12 3 20 6v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m8.8 12 2.3 2.3 4.3-4.6"/>',
  upload:'<path d="M12 16V4M6.5 9.5 12 4l5.5 5.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/>',
  cube:'<path d="m12 2.5 8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3z"/><path d="M12 21.5V12M20.5 7.3 12 12 3.5 7.3"/>',
  folder:'<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  book:'<path d="M5 4.5h10.5a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3z"/><path d="M5 16.5a3 3 0 0 1 3-3h10.5"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14a6.5 6.5 0 0 1 3 6"/>',
  spark:'<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  alert:'<path d="M12 3.5 21.5 20h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'
 };
 const svg=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(I[k]||I.spark)+'</svg>';
 const pickIcon=t=>{t=t.toLowerCase();
  return /stage|riba/.test(t)?['layers','violet']:/status|stand|health/.test(t)?['pie','']:/type|discipline|by /.test(t)?['bars','sky']:/region|asset|map|area|plan$/.test(t)?['map','gold']:/register|log|list|document|file/.test(t)?['table','']:/curve|outlook|planned vs|progress|trend|motion/.test(t)?['trend','violet']:/review|workflow|check|confirm|quality|assurance/.test(t)?['check','green']:/submit|upload|exchange/.test(t)?['upload','gold']:/model|federat/.test(t)?['cube','sky']:/deliverable|midp|tidp|calendar|date|look/.test(t)?['calendar','gold']:/team|people|organi|compan|owner/.test(t)?['users','violet']:/attention|overdue|risk|issue|rfi|clash/.test(t)?['alert','rose']:/original|folder|receiv|source/.test(t)?['folder','gold']:/reference|guide|knowledge|naming|code/.test(t)?['book','sky']:['spark',''];};
 const PAGE={midp:['calendar','gold'],reviews:['check',''],models:['cube','violet'],received:['folder','gold'],assurance:['check','rose'],knowledge:['book','violet'],submit:['upload','gold'],checker:['check',''],duties:['users','violet'],requirements:['book','']};

 function defs(){if(document.getElementById('pm-defs'))return;
  const s=document.createElementNS(NS,'svg');s.id='pm-defs';s.setAttribute('aria-hidden','true');s.setAttribute('width','0');s.setAttribute('height','0');s.style.cssText='position:absolute;width:0;height:0;overflow:hidden';
  const g=[['out','#a5b2c2','#6b7a8f'],['prog','#ffd27a','#d98b1f'],['sub','#3fe0c8','#0d7f72'],['mace','#ff8fb0','#a8264d'],['ok','#6fe3a8','#1d8a5c'],['ret','#ffb27a','#c85a1a']];
  s.innerHTML='<defs>'+g.map(([k,a,b])=>'<linearGradient id="pm-g-'+k+'" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient>').join('')+'</defs>';
  document.body.prepend(s);}

 function icons(){
  for(const h of document.querySelectorAll('.dm-cardhead h2,.panel-title h2')){if(h.querySelector('.pm-ico')||!h.textContent.trim())continue;
   const [k,c]=pickIcon(h.textContent);const b=document.createElement('span');b.className='pm-ico'+(c?' '+c:'');b.setAttribute('aria-hidden','true');b.innerHTML=svg(k);h.prepend(b);}
  for(const [id,[k,c]] of Object.entries(PAGE)){const head=document.querySelector('#'+id+'>.page-heading');if(!head)continue;const box=head.firstElementChild;if(!box||box.querySelector('.pm-badge'))continue;
   const b=document.createElement('span');b.className='pm-badge'+(c?' '+c:'');b.setAttribute('aria-hidden','true');b.innerHTML=svg(k);box.prepend(b);}
 }

 function figures(){
  const legend=document.getElementById('monitor-legend'),cover=document.querySelector('#overview>.m1-project-cover');if(!legend||!cover)return;
  const items=[...legend.querySelectorAll('button[data-monitor-state]')].map(b=>({state:b.dataset.monitorState,label:b.querySelector('span')?.textContent||'',value:b.querySelector('strong')?.textContent||'',pct:b.querySelector('small')?.textContent||'',pressed:b.getAttribute('aria-pressed')==='true'}));
  if(!items.length)return;
  const total=document.querySelector('#monitor-donut .dm-ring>div strong')?.textContent||'';
  if(!/\d/.test(total)){document.querySelector('#overview>.pm-figures')?.remove();return;}
  let band=document.querySelector('#overview>.pm-figures');const sig=JSON.stringify([items,total]);if(band&&band.dataset.sig===sig)return;
  const esc=s=>String(s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[ch]);
  const fresh=!band;if(fresh){band=document.createElement('section');band.className='pm-figures';band.setAttribute('aria-label','Status at a glance');cover.after(band);}
  band.dataset.sig=sig;
  band.innerHTML='<div class="pm-fig-head"><div><p class="eyebrow">Status at a glance</p><h2>Where every deliverable stands</h2></div><span>'+esc(total)+' deliverables</span></div><div class="pm-fig-row">'+items.map(it=>{const n=parseFloat(it.pct.replace(/[^\d.]/g,''))||0,w=it.pct.startsWith('<')?1.2:Math.max(n>0?1.2:0,n);
   return '<button type="button" class="pm-fig st-'+esc(it.state)+(it.value.trim()==='0'?' is-zero':'')+'" data-state="'+esc(it.state)+'" aria-pressed="'+it.pressed+'"><span class="pm-fig-label"><i></i>'+esc(it.label)+'</span><strong>'+esc(it.value)+'</strong><small>'+esc(it.pct)+' of the plan</small><span class="pm-fig-bar"><b style="width:'+w.toFixed(2)+'%"></b></span></button>';}).join('')+'</div>';
 }
 document.addEventListener('click',e=>{const f=e.target.closest?.('.pm-fig');if(!f)return;const b=document.querySelector('#monitor-legend button[data-monitor-state="'+CSS.escape(f.dataset.state)+'"]');if(b){b.click();document.getElementById('monitor-legend')?.closest('.dm-card')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}});

 function menus(){for(const m of document.querySelectorAll('.dm-menu')){if(m.dataset.pmFit)continue;const r=m.getBoundingClientRect();if(!r.width)continue;m.dataset.pmFit='1';const over=r.left+m.offsetWidth-(innerWidth-10);if(over>0)m.style.left=(-Math.min(over,r.left-10))+'px';}}
 let q=false;const run=()=>{q=false;defs();icons();figures();menus();};
 const start=()=>{run();new MutationObserver(()=>{if(!q){q=true;requestAnimationFrame(run);}}).observe(document.body,{childList:true,subtree:true});};
 document.readyState==='loading'?document.addEventListener('DOMContentLoaded',start,{once:true}):start();
})();
