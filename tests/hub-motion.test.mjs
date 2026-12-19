import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css=readFileSync(new URL('../premium.css',import.meta.url),'utf8');

test('Hub motion ends: no animation runs for ever, and reduced motion stops it all',()=>{
 assert.doesNotMatch(css,/animation[^;}]*infinite/);
 assert.doesNotMatch(css,/pm-drift/);
 assert.match(css,/animation:pm-sweep [^;}]* 1 both/);
 const reduce=css.slice(css.indexOf('@media(prefers-reduced-motion:reduce)'));
 assert.match(reduce,/animation-iteration-count:1!important/);
 assert.match(reduce,/animation-duration:\.01ms!important/);
});
