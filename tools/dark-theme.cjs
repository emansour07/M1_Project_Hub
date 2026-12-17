// Generates theme-dark.css: dark-theme overrides for every colour that style.css sets directly.
// Run after changing style.css (postcss must be installed, e.g. npm i --no-save postcss):
//   node tools/dark-theme.cjs style.css theme-dark.css
const fs=require('fs'),postcss=require('postcss');
const src=fs.readFileSync(process.argv[2],'utf8');const root=postcss.parse(src);
const NAMED={white:'#ffffff',black:'#000000',whitesmoke:'#f5f5f5',gainsboro:'#dcdcdc'};
const hex2=h=>{h=h.slice(1);if(h.length<=4)h=[...h].map(c=>c+c).join('');const n=[0,2,4,6].map(i=>i<h.length?parseInt(h.slice(i,i+2),16):255);return {r:n[0],g:n[1],b:n[2],a:n[3]/255};};
// sRGB <-> OKLab
const lin=c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;},gam=c=>{c=c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055;return Math.round(Math.max(0,Math.min(1,c))*255);};
function toLab({r,g,b}){r=lin(r);g=lin(g);b=lin(b);const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);return {L:.2104542553*l+.793617785*m-.0040720468*s,A:1.9779984951*l-2.428592205*m+.4505937099*s,B:.0259040371*l+.7827717662*m-.808675766*s};}
function fromLab({L,A,B}){const l=(L+.3963377774*A+.2158037573*B)**3,m=(L-.1055613458*A-.0638541728*B)**3,s=(L-.0894841775*A-1.291485548*B)**3;return {r:gam(4.0767416621*l-3.3077115913*m+.2309699292*s),g:gam(-1.2684380046*l+2.6097574011*m-.3413193965*s),b:gam(-.0041960863*l-.7034186147*m+1.707614701*s)};}
function invert(c){const lab=toLab(c);const chroma=Math.hypot(lab.A,lab.B);
 let L;
 if(chroma>0.06&&lab.L>0.35&&lab.L<0.8){L=Math.min(.86,lab.L+.12);} // accents: brighten slightly
 else L=1.0-lab.L*0.765; // neutrals and tints: flip lightness
 if(chroma>0.06)return {...fromLab({L,A:lab.A,B:lab.B}),a:c.a};
 // Neutrals take the dark theme's cool slate tint.
 const t=Math.min(1,Math.max(0,(0.8-L)/0.6));return {...fromLab({L,A:lab.A*.5-.006*t,B:lab.B*.5-.012*t}),a:c.a};}
const fmt=c=>c.a>=.999?'#'+[c.r,c.g,c.b].map(x=>x.toString(16).padStart(2,'0')).join(''):'rgba('+c.r+','+c.g+','+c.b+','+(+c.a.toFixed(3))+')';
const RE=/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(white|black|whitesmoke|gainsboro)\b/g;
function mapValue(v){let changed=false;const out=v.replace(RE,m=>{let c;if(m.startsWith('#'))c=hex2(m);else if(NAMED[m])c=hex2(NAMED[m]);else{const n=m.match(/[\d.]+%?/g).map(parseFloat);c={r:n[0],g:n[1],b:n[2],a:n[3]??1};}
 const lab=toLab(c);const chroma=Math.hypot(lab.A,lab.B);
 if(c.a<1&&lab.L<0.3)return m; // dark veils keep their job
 if(c.a<1&&lab.L>0.95&&chroma<0.02)return m; // white glass sits on dark surfaces in both themes
 const o=invert(c);changed=true;return fmt(o);});return changed?out:null;}
const PROPS=/^(background|background-color|background-image|color|border|border-(top|right|bottom|left)(-color)?|border-color|outline|outline-color|fill|stroke|accent-color|caret-color|text-decoration-color|column-rule|--.*)$/;
let out='';
// :where() keeps each override at the base rule's own weight, so later premium rules still win.
function sel(s){return s.split(',').map(x=>{x=x.trim();if(/^(html|:root)\b/.test(x))return x.replace(/^(html|:root)/,':where(:root[data-theme=dark])');return ':where(:root[data-theme=dark]) '+x;}).join(',');}
function walk(node,wrap){node.each(child=>{
 if(child.type==='atrule'&&child.name==='media'){walk(child,[...wrap,'@media '+child.params]);return;}
 if(child.type==='atrule')return;
 if(child.type!=='rule')return;if(/@keyframes|^(from|to|\d+%)$/.test(child.selector))return;
 if(child.parent.type==='atrule'&&/keyframes/.test(child.parent.name))return;
 // A saturated solid fill with white text reads well in both themes, so it keeps its colours.
 let solid=false;{let bg=null,fg=null;child.walkDecls(d=>{if(/^background(-color)?$/.test(d.prop))bg=d.value;if(d.prop==='color')fg=d.value;});
 const one=v=>{if(!v)return null;const m=v.match(RE);if(!m||m.length!==1)return null;const t=m[0];return t.startsWith('#')?hex2(t):NAMED[t]?hex2(NAMED[t]):null;};
 const b=one(bg),f=one(fg);if(b&&f){const lb=toLab(b),lf=toLab(f);if(b.a>.95&&lb.L<.62&&Math.hypot(lb.A,lb.B)>.06&&lf.L>.9)solid=true;}}
 const decls=[];child.walkDecls(d=>{if(!PROPS.test(d.prop))return;if(solid&&/^(background(-color)?|color)$/.test(d.prop))return;if(/^--/.test(d.prop)&&child.selector.trim().match(/^(:root|html)$/))return;const v=mapValue(d.value);if(v)decls.push(d.prop+':'+v+(d.important?'!important':''));});
 if(!decls.length)return;
 // The header and the project cover are dark in both themes, so they keep their own colours.
 if(/\.topbar|\.brand|\.m1-cover|\.m1-project-cover|\.dark-button|\.submit-banner|\.submit-route|\.submit-types|#submit-open|#submit-access|\.tw-path|\.dc-tip/.test(child.selector))return;let r=sel(child.selector)+'{'+decls.join(';')+'}';for(const w of [...wrap].reverse())r=w+'{'+r+'}';out+=r+'\n';});}
walk(root,[]);fs.writeFileSync(process.argv[3],'/* Dark theme: generated from style.css by tools/dark-theme.cjs. Do not edit by hand; run it again after changing style.css. */\n'+out);console.log('rules',out.split('\n').length,'bytes',out.length);
