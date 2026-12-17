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
  const REVEAL='.page-heading,.m1-project-cover,.dm-head,.kpi-strip,.panel,.dm-card,.dm-region,.charts>*,.duty-card,.guide,.models-bottom>*,.masterplan-pending article,footer';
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
   el.dataset.pmCounted='1';const from=lastValue.has(key)?lastValue.get(key):0;lastValue.set(key,target);
   if(from===target||!isFinite(target))return;
   const fmt=v=>m[1]+(commas?v.toLocaleString('en-US',{minimumFractionDigits:decimals,maximumFractionDigits:decimals}):v.toFixed(decimals))+m[3];
   const ease=p=>1-Math.pow(1-p,4),t0=performance.now(),dur=Math.min(1400,600+Math.log10(Math.abs(target-from)+1)*220);
   // Stops at once if app.js writes a new value into the same element.
   const step=now=>{if(el.textContent!==el.dataset.pmTick)return;const p=Math.min(1,(now-t0)/dur);el.textContent=p<1?fmt(from+(target-from)*ease(p)):text;el.dataset.pmTick=el.textContent;if(p<1)requestAnimationFrame(step);};
   el.textContent=fmt(from);el.dataset.pmTick=el.textContent;requestAnimationFrame(step);
  }
  const COUNT='.kpi strong,.dm-kpis strong,.pm-glance strong,.dc-series strong';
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
