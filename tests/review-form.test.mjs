import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
import {accountClient,signIn} from '../review-preview.mjs';
import {packageRoute} from '../review-pilot.mjs';
import {OperationsStore} from '../operations.mjs';

const html=readFileSync(new URL('../cloudflare/review-pilot.html',import.meta.url),'utf8');
const script=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));

test('the submission form script parses and every element it uses is on the page',()=>{
 new Script(script);
 const ids=new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]));
 const used=new Set([...script.matchAll(/\$\('([^']+)'\)/g)].map(m=>m[1]));
 assert.ok(used.size>40);
 for(const id of used)assert.ok(ids.has(id),'missing #'+id);
});

test('upload and submission alerts need confirmed states, respect mute and send no review details to the desktop',async()=>{
 const controls={alertMenu:{dataset:{}}},chimes=[],notes=[],settings=new Map();
 const $=id=>controls[id]??={hidden:false,focus(){this.focused=true},scrollIntoView(){}};
 const document={hidden:true,title:'M1',hasFocus:()=>false,addEventListener(){}};
 class Notification{
  static permission='granted';
  static requestPermission(){assert.fail('Notification permission must be user initiated')}
  constructor(title,opts){notes.push(this);this.title=title;this.options=opts}
  close(){this.closed=true}
 }
 class AudioContext{
  state='running';currentTime=1;
  createOscillator(){return {frequency:{},connect(){},start(time){chimes.push(time)},stop(){}}}
  createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}}}
 }
 const window={Notification,AudioContext,focus(){}};
 const localStorage={getItem:key=>settings.get(key),setItem:(key,value)=>settings.set(key,value)};
 const snippet=script.slice(script.indexOf('const normalTitle='),script.indexOf('let current=1'));
 const ui=new Script(snippet+';({filesReady,submissionDone})').runInNewContext({window,document,$,localStorage,Notification,setTimeout});
 $('milestone').hidden=true;
 ui.filesReady({count:2,native:false});
 ui.filesReady({count:2,native:true,directMessage:'Verify'});
 ui.submissionDone({state:'attention',number:10,review:'url'});
 ui.submissionDone({state:'review',name:'No number'});
 assert.equal($('milestone').hidden,true);
 assert.equal(chimes.length,0);
 assert.equal($('packageDesktop').checked,true);
 $('packageDesktop').checked=true;
 await $('packageDesktop').onchange();
 ui.filesReady({count:14,native:true,direct:true});
 await Promise.resolve();
 assert.match($('milestoneText').textContent,/14 files/);
 assert.equal(chimes.length,2);
 assert.match(document.title,/Files ready in 4.1/);
 assert.equal(notes.length,1);
 assert.equal(notes[0].options.silent,true);
 assert.equal(notes[0].options.requireInteraction,true);
 notes[0].onclick();
 assert.ok($('ready').focused);
 assert.equal(document.title,'M1');
 assert.ok($('milestone').hidden);
 $('packageSound').checked=false;$('packageSound').onchange();
 ui.submissionDone({state:'review',number:183,name:'Private package',review:'url'});
 await Promise.resolve();
 assert.match($('milestoneText').textContent,/#183/);
 assert.equal(notes.length,2);
 assert.doesNotMatch(JSON.stringify(notes[1]),/183|Private package/);
 assert.equal(notes[1].options.silent,true);
 assert.equal(chimes.length,2);
 $('milestoneGo').onclick();
 assert.ok($('job').focused);
 assert.ok(notes[1].closed);
 document.hidden=false;document.hasFocus=()=>true;
 ui.submissionDone({state:'review',number:184,name:'Linked',review:'url'},true);
 await Promise.resolve();
 assert.equal(notes.length,2);
 assert.equal($('milestoneTitle').textContent,'ACC review linked');
 await $('testDesktop').onclick();
 assert.equal(notes[2].title,'M1 · Test alert');
 notes[2].onclick();
 assert.equal(notes[2].closed,true);
 assert.equal($('milestone').hidden,false);
 document.hasFocus=()=>false;
 ui.submissionDone({state:'review',number:185,name:'Other app in front',review:'url'});
 await Promise.resolve();
 assert.equal(notes[3].title,'M1 · Submitted to ACC');
 $('packageDesktop').checked=false;await $('packageDesktop').onchange();
 assert.equal(notes[3].closed,true);
 ui.filesReady({count:2,native:true,direct:true});
 await Promise.resolve();
 assert.equal(notes.length,4);
});
test('back and return preserve the selection and never submit or reload a package',()=>{
 const controls={},element=()=>({
  children:[],style:{},setAttribute(){},removeAttribute(){},focus(){},scrollIntoView(){},
  closest(){return this},append(item){this.children.push(item)},replaceChildren(){this.children=[]},
  showModal(){this.open=true},close(){this.open=false}
 });
 const $=id=>controls[id]??=element();
 const buttons=['Details','Check','Start in ACC','In review'].map(textContent=>({...element(),textContent,parentElement:element()}));
 $('steps').children=buttons.map(button=>({querySelector:()=>button}));
 const cut=script.slice(script.indexOf('let current=1'),script.indexOf('async function req('));
 const run=new Script(cut+'\n;({step,setSaved:d=>saved=d})').runInNewContext({
  $,busy:false,node:(parent,tag,label)=>{const e=element();e.textContent=label;parent.append(e);return e},
  row(){},line(){},warningItems(){}
 });
 const files=[{name:'A.rvt'}];$('files').files=files;
 run.step(3);
 assert.equal(buttons[3].disabled,true);
 $('backStep').onclick();
 assert.equal($('currentStep').hidden,false);
 buttons[0].onclick();
 assert.equal($('backStep').hidden,true);
 $('currentStep').onclick();
 assert.equal($('currentStep').hidden,true);
 assert.equal($('files').files,files);
 run.setSaved({files,warnings:[],description:'Original'});
 for(const n of [3,4]){
  run.step(n);
  $('backStep').onclick();
  assert.equal($('pastTitle').textContent,buttons[n-2].textContent);
  assert.equal($('pastStep').open,true);
  $('laterStep').onclick();
  assert.equal($('pastStep').open,false);
  buttons[0].onclick();
  assert.equal($('pastTitle').textContent,'Details');
  $('closePast').onclick();
  assert.equal($('pastStep').open,false);
 }
});

test('the form signs out only on 401 and never shows a raw parser error',()=>{
 assert.match(script,/r\.status===401\)\{connected=false/);
 assert.doesNotMatch(script,/\[401,403\]\.includes/);
 assert.match(script,/try\{value=await r\.json\(\)\}catch\{\}/);
 assert.match(script,/Could not reach the M1 service/);
});

test('local uploads match each checked file by name and size, not by list position',()=>{
 assert.match(script,/x\.name===f\.name&&x\.size===f\.size/);
 assert.doesNotMatch(script,/\$\('files'\)\.files\[i\]/);
});

test('browser uploads directly in batches, renews expired URLs and never sends file bytes to the hub',async()=>{
 const snippet=script.slice(script.indexOf('async function uploadDirect('),script.indexOf('async function send('));
 const file=new Blob(['abcdefghijklm']),chunks=[],calls=[];
 let fail=false,renew=true;
 const upload=new Script(snippet+';uploadDirect').runInNewContext({
  $:()=>({}),mb:String,URL,AbortSignal,setTimeout,
  async req(path,data){
   calls.push(path);
   assert.equal(JSON.stringify(data),'{}');
   if(path.startsWith('upload-finish?'))return {};
   assert.match(path,/^upload-urls\?/);
   const first=Number(new URL('https://hub/'+path).searchParams.get('first'));
   return {chunkSize:2,urls:Array.from({length:Math.min(4,8-first)},(_,i)=>
    'https://example.s3-accelerate.amazonaws.com/upload?partNumber='+(first+i)+'&X-Amz-Signature=test')};
  },
  async fetch(raw,init){
   const url=new URL(raw);
   assert.equal(url.hostname,'example.s3-accelerate.amazonaws.com');
   assert.equal(init.method,'PUT');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
   assert.equal(init.headers,undefined);assert.equal(init.referrerPolicy,'no-referrer');
   const part=Number(url.searchParams.get('partNumber'));
   if(fail)return {status:400};
   if(part===4&&renew){renew=false;return {status:403}}
   chunks[part-1]=await init.body.text();return {ok:true};
  }
 });
 await upload(file,0,1,'?signature=ok');
 assert.equal(chunks.join(''),await file.text());
 assert.deepEqual(calls.map(x=>x.split('&first=')[1]),['1','4',undefined]);
 assert.match(calls.at(-1),/^upload-finish/);
 calls.length=0;fail=true;
 await assert.rejects(upload(file,0,1,'?signature=ok'),/Direct upload to Autodesk failed/);
 assert.equal(calls.length,1);
 assert.doesNotMatch(script,/req\('part'|application\/octet-stream/);
});
test('selected files can be added in batches and removed before transfer without changing originals',()=>{
 const controls={},element=()=>({
  children:[],setAttribute(){},focus(){},replaceChildren(){this.children=[]},
  querySelectorAll(){return []}
 });
 const $=key=>controls[key]??=element();
 let resets=0;
 const snippet=script.slice(script.indexOf('let localFiles='),script.indexOf("$('restoreFiles').onclick"));
 const ui=new Script(snippet+';({addLocal,files:()=>localFiles,folder:rows=>{local=false;folderFiles=rows;picked()}})').runInNewContext({
  $,local:true,busy:false,resetWorkflow(){resets++},resetGuide(){},compactPackage(){},resetInput(){},mb:String,
  node(parent,tag,text){const el=element();el.textContent=text;parent.children.push(el);return el}
 });
 const originals=['model.rvt','drawing.pdf','schedule.xlsx'].map(name=>({name,size:20}));
 ui.addLocal(originals.slice(0,2));ui.addLocal(originals.slice(2));
 assert.equal($('selectionRows').children.length,3);
 $('selectionRows').children[1].children[1].onclick();
 assert.equal(ui.files().length,2);
 assert.equal(ui.files()[1],originals[2]);assert.equal(originals.length,3);
 assert.equal(resets,1);
 $('selection').hidden=true;
 const versions=originals.map((f,i)=>({...f,sourceVersion:'v'+i}));
 ui.folder(versions);$('selectionRows').children[0].children[1].onclick();
 assert.deepEqual(versions.map(f=>f.sourceVersion),['v1','v2']);
 assert.equal(resets,2);
});
test('the form keeps the hub theme key and offers light and dark',()=>{
 assert.match(html,/localStorage\.getItem\('m1-theme'\)/);
 assert.match(html,/:root\[data-theme=dark\]\{/);
 assert.match(html,/prefers-color-scheme: dark/);
});

test('a missing or expired Autodesk sign-in is a 401 with a plain message',async()=>{
 assert.throws(()=>accountClient({id:'u',token:'t',expires:0}),e=>e.status===401&&e.code==='M1_SIGNIN');
 const s={id:'u',token:'t',expires:Date.now()+1000},late=accountClient(s);s.expires=0;
 await assert.rejects(late.token(),e=>e.code==='M1_SIGNIN'&&/Sign in again/.test(e.message));
});

test('an expired sign-in during staging asks to sign in and leaves the package as it was',async()=>{
 const db=new DatabaseSync(':memory:');
 const SQL={exec(q,...args){const st=db.prepare(q),rows=/^\s*SELECT|RETURNING/i.test(q)?st.all(...args):(st.run(...args),[]);return {toArray:()=>rows}}};
 const store=new OperationsStore(SQL);
 store.put({id:'review-pilot-v1',kind:'reviewPilot',state:'staging',email:'tester@example.test',actor:'u',signature:'sig',name:'ARX_RIBA4_ARC_Cover',workflow:{name:'ARX_ARCH_REVIEW'},files:[{name:'a.pdf',sourceId:'x'}]});
 const actor={id:'u',email:'tester@example.test',client:()=>{throw signIn('Your Autodesk sign-in expired. Sign in again.')}};
 const r=await packageRoute({SQL},new Request('https://example.test/api/review-preview/stage?signature=sig',{method:'POST',headers:{Origin:'https://example.test'},body:'{}'}),actor);
 assert.equal(r.status,401);
 assert.match((await r.json()).error,/Sign in again/);
 assert.equal(store.get('review-pilot-v1').state,'staging');
});

test('form keeps drawing cheap: no blurred page layers, live backdrop blur or endless decoration',()=>{
 const css=html.slice(html.indexOf('<style>'),html.indexOf('</style>'));
 assert.doesNotMatch(css,/filter:\s*blur\(/);
 assert.doesNotMatch(css,/backdrop-filter/);
 assert.doesNotMatch(css,/transition:\s*all/);
 const endless=css.match(/animation:[^;}]*infinite/g)||[];
 assert.deepEqual(endless.map(a=>a.split(' ')[0]),['animation:spin']);
});
