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
