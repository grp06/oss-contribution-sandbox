import assert from 'node:assert/strict';
import test from 'node:test';
import { search } from './search.mjs';

test('default search uses the local index without network access', async () => {
  assert.deepEqual(await search(['ASYNCIO'], {}), [
    { title: 'Python asyncio', url: 'https://docs.python.org/3/library/asyncio.html' }
  ]);
  assert.deepEqual(await search(['unlisted topic'], {}), []);
});

test('provider discovery and selection honor the allowlist', async () => {
  assert.deepEqual(await search(['--list'], { SEARCH_PROVIDERS: 'local' }), ['local']);
  assert.deepEqual(await search(['--list'], { SEARCH_PROVIDERS: '' }), []);
  await assert.rejects(search(['node'], { SEARCH_PROVIDERS: '' }), /unavailable/);
});

test('empty queries and unknown providers fail explicitly', async () => {
  await assert.rejects(search([], {}), /query/);
  await assert.rejects(search(['--provider', 'unknown', 'node'], {}), /unavailable/);
});
