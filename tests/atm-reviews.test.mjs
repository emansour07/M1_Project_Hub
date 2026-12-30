import test from 'node:test';
import assert from 'node:assert/strict';
import { atmReviews } from '../delivery-gaps-ui.mjs';

const review = (id, changes = {}) => ({
  id,
  name: 'ATM sample',
  workflow: 'General',
  status: 'OPEN',
  files: [{ name: `${id}.pdf` }],
  date: '2030-01-15',
  ...changes
});

const summarize = result => result
  .map(({ id, files }) => ({ id, files: files.map(file => file.name).sort() }))
  .sort((a, b) => a.id.localeCompare(b.id));

test('a numbered review identifies the sender even with a shared workflow',()=>{
 const data=[review('a',{workflow:'MARINE_REVIEW',name:'04_FYY_ATM_SS1_MAR_Drawings_R01'}),
  review('b',{workflow:'ATM_MEP',name:'05_121_ARX_WT1_MEP_Models_R00'}),
  review('c',{workflow:'Generic',name:'02_102_ATM_ESU_MV_Drawings + DBR_R02'})];
 assert.deepEqual(summarize(atmReviews(data)).map(r=>r.id),['a','c']);
});
test('selects ATM reviews by token, status and inclusive dates', () => {
  const files = ['a.pdf', 'b.docx', 'c.xlsx', 'd.png', 'e.custom'].map(name => ({ name }));
  const reviews = [
    review('name', { name: 'aTm sample', date: '2030-01-01', files }),
    review('workflow', { name: 'Sample', workflow: 'atm_flow', date: '2030-01-31' }),
    review('prefix', { name: 'ATMX sample' }),
    review('middle', { name: 'Sample ATM review' }),
    review('void', { status: 'VOID' }),
    review('closed', { status: 'CLOSED' }),
    review('before', { date: '2029-12-31' }),
    review('after', { date: '2030-02-01' })
  ];
  const filters = { from: '2030-01-01', to: '2030-01-31', q: '' };

  assert.deepStrictEqual(summarize(atmReviews(reviews, { ...filters, status: 'OPEN' })), [
    { id: 'name', files: files.map(file => file.name).sort() },
    { id: 'workflow', files: ['workflow.pdf'] }
  ]);
  assert.deepStrictEqual(summarize(atmReviews(reviews, { ...filters, status: 'CLOSED' })), [
    { id: 'closed', files: ['closed.pdf'] }
  ]);
});

test('searches filename substrings and returns only matching files', () => {
  const reviews = [
    review('match', {
      files: [{ name: 'sample-needle.pdf' }, { name: 'other.docx' }, { name: 'needle.custom' }]
    }),
    review('miss', { files: [{ name: 'other.xlsx' }] }),
    review('void', { status: 'VOID', files: [{ name: 'needle.pdf' }] })
  ];

  const result = atmReviews(reviews, {
    from: '2030-01-15', to: '2030-01-15', status: 'OPEN', q: 'needle'
  });

  assert.deepStrictEqual(summarize(result), [
    { id: 'match', files: ['needle.custom', 'sample-needle.pdf'] }
  ]);
});
