// Reuse the existing project illustrations and instructions; give each task one home.
export function organizeTeamWorkspace({duties,nav,start,guide,actions,H}){
 const folderPanel=document.createElement('div');folderPanel.id='duties-finder-panel';
 const [journey,tasks,finder,help]=[...start.children];
 folderPanel.append(finder);
 const disclosure=(title,node)=>{const d=document.createElement('details');d.className='team-disclosure';const s=document.createElement('summary');s.textContent=title;d.append(s,node);return d;};
 // Keep the seven illustrated stops. Move supporting reference material below the journey.
 const side=journey.querySelector('.tw-side'),top=journey.querySelector('.tw-top'),library=document.createElement('div');library.append(side,top);journey.append(disclosure('Reference, incoming information & archive',library));
 journey.querySelector('h2').textContent='From working files to published information';
 journey.insertAdjacentHTML('beforeend','<p class="guide-return"><strong>Changes requested?</strong> Correct the files and resubmit. Publication follows MACE approval.</p>');
 // The six-step review diagram retains its role timings, now beside the folder journey.
 const reviewFlow=guide.querySelector('#guide-panel-0');if(reviewFlow)start.append(disclosure('Review responsibilities & response times',reviewFlow));
 const folderShortcuts=guide.querySelector('#guide-panel-3');if(folderShortcuts)folderPanel.append(disclosure('Other project destinations',folderShortcuts));
 // Tasks already explained in Weekly actions / Submit & review do not need a second copy.
 const articles=[...tasks.querySelectorAll('article')];for(const [i,a] of articles.entries())if(![3,4].includes(i))a.remove();
 tasks.querySelector('h2').textContent='Find received information & delivery lists';
 start.append(disclosure('Quick help & project terms',help),disclosure('Find incoming information & TIDPs',tasks));
 guide.querySelector('.guide-tabs')?.remove();
 const prepare=guide.querySelector('#guide-panel-1'),roles=guide.querySelector('#guide-panel-2');
 for(const p of [prepare,roles,reviewFlow,folderShortcuts])if(p){p.hidden=false;p.removeAttribute('role');p.removeAttribute('aria-labelledby');}
 if(roles)guide.append(disclosure('Reviewer & Document Control duties',roles));
 // Add real folder snapshots beside preparation and reviewer guidance.
 const preview=(file,alt)=>'<figure class="tw-shot"><img src="'+new URL('assets/acc/'+file+'.png',import.meta.url).href+'" alt="'+alt+'" loading="lazy" width="388" height="550"><figcaption>ACC example · 1 Dec 2026 · select to enlarge</figcaption></figure>';
 if(prepare){prepare.classList.add('team-prepare');prepare.insertAdjacentHTML('beforeend','<aside class="team-preparation-shot">'+preview('review','ACC review folder structure')+'</aside>');}
 folderPanel.insertAdjacentHTML('beforeend','<div class="team-reference-shots">'+preview('review','Upload destination in ACC')+preview('approved','Approved destination in ACC')+'</div>');
 if(roles)roles.insertAdjacentHTML('beforeend','<div class="team-reference-shots">'+preview('approved','Internally approved review folder')+preview('sapac','SAPAC submission folder')+'</div>');
 // Keep owner-authored additions, but hide empty placeholders and repeated default instructions.
 const notes=document.createElement('details');notes.className='team-disclosure';notes.innerHTML='<summary>Additional team instructions</summary>';
 for(const id of ['duties-panels','procedure-content']){const n=duties.querySelector('#'+id);if(n)notes.append(n);}
 actions.querySelectorAll(':scope > section').forEach(n=>{if(!n.classList.contains('tw-weekly'))n.remove();});actions.append(notes);
 const tidyNotes=()=>{let visible=0;for(const a of notes.querySelectorAll('article')){const t=a.textContent;const defaultCopy=/M1 team content to be added|The project owner can add the required workflow|The dashboard flags models whose ACC update/.test(t);a.hidden=defaultCopy;if(!defaultCopy)visible++;}notes.hidden=!visible;};
 new MutationObserver(tidyNotes).observe(notes,{childList:true,subtree:true});tidyNotes();
 const manage=document.createElement('details');manage.className='team-manage';manage.innerHTML='<summary>Manage workspace</summary><div>'+[['/admin/content','Edit team instructions'],['/admin/progress-requests','Team progress requests'],['/admin/reminders','Reminder settings']].map(([path,title])=>'<a href="'+H.esc(H.config.apiOrigin+path)+'" target="_blank" rel="noopener">'+title+'</a>').join('')+'</div>';
 duties.querySelector('.page-heading a')?.remove();duties.querySelector('.page-heading').append(manage);
 for(const a of actions.querySelectorAll('a'))if(/\/admin\/(reminders|progress-requests|content)$/.test(a.href))a.remove();
 const tabs=[['duties-sharing-tab','Weekly actions',actions],['duties-folders-tab','File journey',start],['duties-guide-tab','Submit & review',guide],['duties-finder-tab','Folder finder',folderPanel]];
 duties.append(folderPanel);nav.innerHTML=tabs.map(([id,title,p])=>'<button type="button" role="tab" id="'+id+'" aria-controls="'+p.id+'">'+title+'</button>').join('');
 const activate=i=>{tabs.forEach(([id,,p],j)=>{p.hidden=i!==j;p.setAttribute('role','tabpanel');p.setAttribute('aria-labelledby',id);const b=document.getElementById(id);b.setAttribute('aria-selected',String(i===j));b.tabIndex=i===j?0:-1;});};
 tabs.forEach(([id],i)=>document.getElementById(id).onclick=()=>activate(i));
 nav.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const current=tabs.findIndex(([,,p])=>!p.hidden),i=e.key==='Home'?0:e.key==='End'?3:(current+(e.key==='ArrowRight'?1:3))%4;activate(i);document.getElementById(tabs[i][0]).focus();};
 // Weekly tasks are compact rows with an action, thumbnail and optional walkthrough.
 for(const li of actions.querySelectorAll('.tw-step')){const text=li.querySelector('.tw-step-text'),heading=text.querySelector('h3'),links=text.querySelector('.tw-links'),plain=text.querySelector('.tw-plain'),detail=document.createElement('div');
   while(text.firstChild)detail.append(text.firstChild);text.append(heading,plain,links);text.append(disclosure('Steps & responsibilities',detail));
   const more=li.querySelector('.tw-step-more');if(more)detail.append(more);
 }
 // One image viewer for all retained snapshots. Native dialog supports Escape and focus return.
 const modal=document.createElement('dialog');modal.className='team-snapshot-dialog';modal.innerHTML='<button type="button" aria-label="Close snapshot">Close</button><img alt=""><p></p>';duties.append(modal);modal.querySelector('button').onclick=()=>modal.close();
 const wireShots=()=>{for(const img of duties.querySelectorAll('.tw-shot img')){if(img.parentElement.tagName==='BUTTON')continue;const b=document.createElement('button');b.type='button';b.className='team-snapshot-open';b.setAttribute('aria-label','Enlarge: '+img.alt);img.before(b);b.append(img);b.onclick=()=>{const large=modal.querySelector('img');large.src=img.src;large.alt=img.alt;modal.querySelector('p').textContent=img.closest('figure').querySelector('figcaption')?.textContent||'';modal.showModal();};}};
 new MutationObserver(wireShots).observe(start,{childList:true,subtree:true});wireShots();activate(0);
 duties.classList.add('team-compact');
}
