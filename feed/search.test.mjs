import assert from 'node:assert/strict';
import test from 'node:test';
import { enrich } from './search.mjs';

const collect = (args, data, env = {}) => Array.fromAsync(enrich(args, data, env));

test('uses the local index by default and keeps record IDs in order', async () => {
  const rows = await collect([], ['{"id":"b","query":"Node"}', '', '{"id":"a","query":"unknown"}']);
  assert.deepEqual(rows, [
    {id:'b',results:[{title:'Node streams',url:'https://nodejs.org/api/stream.html'}]},
    {id:'a',results:[]}
  ]);
});

test('listing and execution obey the same allowlist', async () => {
  const env = { SEARCH_PROVIDERS: 'other' };
  assert.deepEqual(await collect(['--list'], [], env), [[]]);
  await assert.rejects(collect([], [], env), /unavailable/);
});

test('requires an ID and a nonempty query', async () => {
  await assert.rejects(collect([], ['{"id":"a","query":" "}']), /Expected/);
});
