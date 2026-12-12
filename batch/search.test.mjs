import assert from 'node:assert/strict';
import test from 'node:test';
import { batch } from './search.mjs';

test('the default is local and order includes empty results and repeats', async () => {
  const queries = ['Python', 'missing', 'NODE', 'Python'];
  const rows = await batch(queries, {});
  assert.deepEqual(rows.map(row => row.query), queries);
  assert.deepEqual(rows.map(row => row.results.map(x => x.title)), [
    ['Python asyncio'], [], ['Node streams'], ['Python asyncio']
  ]);
});

test('listing and execution respect the same allowlist', async () => {
  assert.deepEqual(await batch(['--list'], { SEARCH_PROVIDERS: 'local' }), ['local']);
  assert.deepEqual(await batch(['--list'], { SEARCH_PROVIDERS: '' }), []);
  await assert.rejects(batch(['node'], { SEARCH_PROVIDERS: '' }), /unavailable/);
  await assert.rejects(batch(['--provider', 'unknown', 'node'], {}), /unavailable/);
});

test('empty batches and blank queries are rejected', async () => {
  await assert.rejects(batch([], {}), /Missing query/);
  await assert.rejects(batch(['node', ' '], {}), /Missing query/);
});
