import submissionsHtml from './submissions.html';
import progressFormHtml from '../company/hub/templates/hub/progress_form.html';
import progressRequestsHtml from '../company/hub/templates/hub/progress_requests.html';
import {progressMailTick} from '../progress-requests.mjs';
import {syncIssues} from '../assurance.mjs';
import assuranceImportHtml from './assurance-import.html';
import {syncTidpBatch} from '../tidp-sync.mjs';
import {updateTidpDescriptions} from '../tidp-descriptions.mjs';
import {syncSubmissionLogs} from '../submission-sync.mjs';
import receivedImportHtml from '../company/hub/templates/hub/received_import.html';
import {recordLinkChanges} from '../review-package-folders.mjs';
import {DurableObject} from 'cloudflare:workers';
import {M1Application} from '../application.mjs';
import {syncModelSources,nextModelSyncAt} from '../progress.mjs';
import {ensureModelAlarm,runModelAlarm} from '../model-schedule.mjs';
import remindersHtml from './reminders.html';
import trackerEditorHtml from './tracker-editor.html';
import contentEditorHtml from './content-editor.html';
import adminHtml from './admin.html';
import requirementsHtml from '../company/hub/templates/hub/requirements.html';
import companyEditorHtml from '../company/hub/templates/hub/company_editor.html';
import operationsHtml from './operations.html';
import reviewPilotHtml from './review-pilot.html';
import {pilotRoute,pilotTick} from '../review-pilot.mjs';
import {TeamPreview,isTeamPreview} from '../review-preview.mjs';
import {pruneReviewSessions} from '../review-sessions.mjs';
import {scanApprovals,dispatchAlerts} from '../review-alerts.mjs';
import {dispatchInvitations} from '../review-invitations.mjs';
import {ReviewAPS} from '../review-pilot-aps.mjs';
const templates={submissionsHtml,progressFormHtml,progressRequestsHtml,assuranceImportHtml,receivedImportHtml,companyEditorHtml,operationsHtml,adminHtml,trackerEditorHtml,contentEditorHtml,remindersHtml,requirementsHtml};
export class M1State extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.storage=ctx.storage;this.application=new M1Application(ctx.storage,env,{...templates,reviewPilotHtml});}
 async fetch(request){const r=await this.application.fetch(request),h=new Headers(r.headers);h.set('X-M1-State-Release','2026-12-28-package-edit-v2');return new Response(r.body,{status:r.status,headers:h});}
 async tick(){await ensureModelAlarm(this.storage,this.application.env.FORMA_SYNC_ENABLED==='true');return this.application.tick();}
 async assuranceTick(){if(this.application.env.FORMA_SYNC_ENABLED==='true')return syncIssues(this.application.env);}
 async progressMailTick(){return progressMailTick(this.application.env);}
 async recentClosed(since){
  const source=this.application.env.BUCKET;
  const key='m1/shared-snapshot-v2.json';
  const tag=source.sql.exec('SELECT etag FROM objects WHERE key=?',key).toArray()[0]?.etag;
  if(!tag)return [];
  if(tag!==this.closedTag||since!==this.closedSince){
   const snapshot=await (await source.get(key))?.json();
   this.closedIds=(snapshot?.current?.reviews||[]).filter(r=>r.status==='CLOSED'&&r.finished>=since).map(r=>r.autodeskId);
   this.closedSince=since;this.closedTag=tag;
  }
  return this.closedIds;
 }
 async checkPilot(){
  const env=this.application.env;
  pruneReviewSessions(env.SQL);
  try{
   await Promise.all([pilotTick(env),scanApprovals(env.SQL,since=>state(env).recentClosed(since),new ReviewAPS(env))]);
  }finally{await Promise.all([dispatchAlerts(env),dispatchInvitations(env)])}
 }
 async editReviewLinks(review,version,edits,author){
  const env=this.application.env;
  const generation=(await (await env.BUCKET.get('m1/formats/state'))?.json())?.directory||'initial';
  return this.storage.transactionSync(()=>recordLinkChanges(env.SQL,review,version,edits,author,generation));
 }
 async teamPreview(request){
  if(!this.preview){
   const env=this.application.env;
   const origin=new URL(request.url).origin;
   env.readProject=async key=>{
    const r=await state(env).fetch(origin+'/api/'+key);
    if(!r.ok)throw Error('Refresh the M1 '+key+' and try again.');
    return r.json();
   };
   env.editReviewLinks=(...args)=>state(env).editReviewLinks(...args);
   this.preview=new TeamPreview(env,reviewPilotHtml);
  }
  return this.preview.run(request);
 }
 async ownerPilot(request){
  const env=this.application.env;
  // Read the existing project snapshots through the same project instance.
  // The isolated review store keeps a separate active package per signed-in member.
  env.readProject=async key=>{
   const r=await state(env).fetch(new URL('/api/'+key,request.url).href);
   if(!r.ok)throw Error('M1 '+key+' is unavailable.');
   return r.json();
  };
  return pilotRoute(this.application,request,true);
 }
 async midpTick(){if(this.application.env.FORMA_SYNC_ENABLED==='true'){await updateTidpDescriptions(this.application.env).catch(e=>console.error(e.message));return syncTidpBatch(this.application.env);}}
 // Runs with the per-minute jobs: the cron time is not on an exact minute, so a five-minute modulo never fires.
 // The sync itself only contacts ACC every six hours; in between it is one stored-state read.
 async submissionTick(){if(this.application.env.FORMA_SYNC_ENABLED==='true')return syncSubmissionLogs(this.application.env);}
 alarm(){const env=this.application.env;return runModelAlarm(this.storage,env.FORMA_SYNC_ENABLED==='true',()=>syncModelSources(env,false,36),()=>nextModelSyncAt(env));}
}
const state=env=>env.PROJECT_STATE.get(env.PROJECT_STATE.idFromName('m1'));
const pilot=env=>env.PROJECT_STATE.get(env.PROJECT_STATE.idFromName('m1-review-pilot-1'));
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(isTeamPreview(url))return pilot(env).teamPreview(request);
  if(url.pathname==='/admin/review-pilot'||url.pathname.startsWith('/api/review-pilot/')){
   // The existing owner guard checks the signed session against the main project's current owner credential.
   const guard=await state(env).fetch(new Request(url.origin+'/admin/received',{headers:{Cookie:request.headers.get('cookie')||''},redirect:'manual'}));
   await guard.body?.cancel();
   if(guard.status!==200)return pilotRoute({env},request,false);
   return pilot(env).ownerPilot(request);
  }
  const r=await state(env).fetch(request),h=new Headers(r.headers);
  if(url.pathname==='/admin/login'&&url.searchParams.get('pilot')==='1'){
   if(r.status===303&&h.get('location')==='/admin')h.set('location','/admin/review-pilot');
   if(h.get('Content-Type')?.includes('text/html')){
    h.delete('Content-Length');
    return new Response((await r.text()).replace('action="/admin/login"','action="/admin/login?pilot=1"'),{status:r.status,headers:h});
   }
  }
  h.set('X-M1-Worker','2026-12-28-package-edit-v2');
  return new Response(r.body,{status:r.status,headers:h});
 },
 scheduled:(event,env,ctx)=>ctx.waitUntil(Promise.allSettled([state(env).tick(),state(env).midpTick(),state(env).progressMailTick(),state(env).submissionTick(),pilot(env).checkPilot(),...(event.scheduledTime%300000===0?[state(env).assuranceTick()]:[])]))
};
