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

test('parallel is discoverable without setup and obeys the execution allowlist', async () => {
  const offline = () => assert.fail('listing and local execution must not use the network');
  assert.deepEqual(await batch(['--list'], {}, offline), ['local', 'parallel']);
  assert.deepEqual(await batch(['--list'], { SEARCH_PROVIDERS: ' parallel ' }, offline), ['parallel']);
  await assert.rejects(batch(['--provider', 'parallel', 'node'], { SEARCH_PROVIDERS: 'local' }, offline),
    /Provider unavailable/);
  await assert.rejects(batch(['node'], { SEARCH_PROVIDERS: 'parallel' }, offline), /Provider unavailable/);
  assert.deepEqual(await batch(['site:nodejs.org'], {}, offline), [
    { query: 'site:nodejs.org', results: [{ title: 'Node streams', url: 'https://nodejs.org/api/stream.html' }] }
  ]);
  await assert.rejects(batch(['node site:nodejs.org/api'], {}, offline), /bare domain/);
});
