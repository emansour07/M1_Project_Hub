import test from 'node:test';
import assert from 'node:assert/strict';
import {originatorCode,originatorDot,deliveryPalette} from '../company-core.mjs';

test('assignment overrides one region without affecting a shared short code', () => {
  const entries = [
    {scopeId:'north:P01', actualOriginator:'Amber Works', actualOriginatorColor:'#111111'},
    {scopeId:'south:P01', actualOriginator:'Amber Works', actualOriginatorColor:'#111111'}
  ];
  const settings = {
    companies:[{id:'cedar', name:'Cedar Studio', color:'#228844'}],
    assignments:[{assetId:'south:P01', companyId:'cedar'}]
  };
  const {assets,companies} = deliveryPalette(entries, settings);
  assert.deepEqual(assets.get('north:P01'), {party:'Amber Works', color:'#111111'});
  assert.deepEqual(assets.get('south:P01'), {party:'Cedar Studio', color:'#228844'});
  assert.deepEqual(companies.get('Cedar Studio'), {party:'Cedar Studio', color:'#228844'});
});

test('without settings, a missing color falls back to the same company name', () => {
  const {assets,companies} = deliveryPalette([
    {scopeId:'east:D01', actualOriginator:'Harbor Guild', actualOriginatorColor:''},
    {scopeId:'west:D02', actualOriginator:'Harbor Guild', actualOriginatorColor:'#336699'}
  ]);
  const expected = {party:'Harbor Guild', color:'#336699'};
  assert.deepEqual(assets.get('east:D01'), expected);
  assert.deepEqual(assets.get('west:D02'), expected);
  assert.deepEqual(companies.get('Harbor Guild'), expected);
});

test('rendering escapes HTML and rejects nonhex colors', () => {
  const label = '<img src=x>&';
  const escaped = '&lt;img src=x&gt;&amp;';
  const valid = originatorCode(label, {party:'Harbor Guild', color:'#336699'});
  assert.ok(valid.includes(escaped));
  assert.ok(!valid.includes('<img'));
  const invalid = {party:'Harbor Guild', color:'red;display:none'};
  assert.equal(originatorCode(label, invalid), escaped);
  assert.equal(originatorDot(invalid), '');
});
