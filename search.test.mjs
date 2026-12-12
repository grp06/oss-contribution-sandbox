import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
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

const page = { title: 'Test runner', url: 'https://nodejs.org/api/test.html' };

function mockParallel({ results = [page], replies = {}, onSearch } = {}) {
  const calls = [];
  const fetch = async (url, { method, headers, body, signal }) => {
    assert.equal(url, 'https://mcp.parallel.ai/mcp');
    assert.equal(headers['User-Agent'], 'oss-contribution-sandbox/1.0.0');
    assert.ok(signal instanceof AbortSignal);
    const request = body && JSON.parse(body);
    const action = request?.method ?? method;
    if (action !== 'initialize') {
      assert.equal(headers['Mcp-Session-Id'], 'mock-session');
      assert.equal(headers['MCP-Protocol-Version'], '2025-03-26');
    }
    if (request) assert.equal(request.jsonrpc, '2.0');
    calls.push(action);
    if (action === 'initialize') {
      assert.deepEqual(request.params.clientInfo, { name: 'oss-contribution-sandbox', version: '1.0.0' });
      return Response.json({ jsonrpc: '2.0', id: request.id, result: { protocolVersion: '2025-03-26' } },
        { headers: { 'Mcp-Session-Id': 'mock-session' } });
    }
    if (action === 'notifications/initialized') assert.equal(request.id, undefined);
    if (action === 'tools/call') {
      assert.equal(request.params.name, 'web_search');
      onSearch?.(request.params.arguments);
    }
    if (replies[action]) return replies[action](request, signal);
    if (action === 'tools/call') {
      return Response.json({ jsonrpc: '2.0', id: request.id, result: { structuredContent: { results } } });
    }
    assert.ok(['notifications/initialized', 'DELETE'].includes(action));
    return new Response(null, { status: 202 });
  };
  return { calls, fetch };
}

const parallelArgs = ['--provider', 'parallel'];
const expectedCalls = ['initialize', 'notifications/initialized', 'tools/call', 'DELETE'];

test('Parallel is listed without keys, but only runs when selected and allowed', async () => {
  const mock = mockParallel();
  assert.deepEqual(await search(['--list'], {}, mock), ['local', 'parallel']);
  assert.deepEqual(await search(['--list'], { SEARCH_PROVIDERS: 'parallel' }, mock), ['parallel']);
  await assert.rejects(search(['node'], { SEARCH_PROVIDERS: 'parallel' }, mock), /unavailable/);
  await assert.rejects(search([...parallelArgs, 'node'], { SEARCH_PROVIDERS: 'local' }, mock), /unavailable/);
  assert.equal((await search(['node'], {}, mock)).length, 1);
  assert.match(await search(['--help'], {}, mock), /local\|parallel.*--site/);
  assert.deepEqual(mock.calls, []);
  assert.deepEqual(await search([...parallelArgs, 'test runner'], { SEARCH_PROVIDERS: 'parallel' }, mock), [page]);
  assert.deepEqual(mock.calls, expectedCalls);
});

test('Parallel returns the matching SSE reply without EOF and cancels the reader', async () => {
  let canceled = false;
  const mock = mockParallel({ replies: {
    'tools/call': ({ id }) => new Response(new ReadableStream({
      start(controller) {
        const encode = part => controller.enqueue(new TextEncoder().encode(part));
        encode(': comment\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r');
        encode('\ndata: {"jsonrpc":"2.0","id":999,"result":{}}\n\n');
        encode(`data: {"jsonrpc":"2.0","id":${id},\r\ndata: "result":`);
        encode(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ results: [page] }) }] }));
        encode('}\r\n\r');
      },
      cancel() { canceled = true; }
    }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } })
  } });
  assert.deepEqual(await search([...parallelArgs, 'test runner'], {}, mock), [page]);
  assert.equal(canceled, true);
  assert.deepEqual(mock.calls, expectedCalls);
});

test('Parallel search queries preserve the objective and fit the MCP word limits', async t => {
  for (const { query, domain } of [
    { query: 'asyncio' },
    { query: 'test runner' },
    { domain: 'nodejs.org' },
    { query: 'How do I skip a test in the Node.js test runner?' },
    { query: 'Node.js test runner mocking asynchronous timer behavior without waiting in tests', domain: 'nodejs.org' }
  ]) {
    await t.test(query ?? 'site only', async () => {
      const mock = mockParallel({ onSearch({ objective, search_queries: queries }) {
        assert.ok(objective.includes(query ?? domain));
        assert.ok(queries.length >= 2 && queries.length <= 3);
        assert.equal(new Set(queries).size, queries.length);
        for (const keywords of queries) {
          const words = keywords.split(/\s+/);
          assert.ok(words.length >= 3 && words.length <= 6, keywords);
          if (domain) assert.ok(words.includes(`site:${domain}`));
        }
        if (query?.endsWith('?')) assert.ok(queries.every(keywords => keywords.includes('Node.js')));
      } });
      await search([...parallelArgs, ...(domain ? ['--site', domain] : []), ...(query ? [query] : [])], {}, mock);
      assert.deepEqual(mock.calls, expectedCalls);
    });
  }
});

test('site filtering uses HTTP(S) hostname boundaries, not URL substrings', async () => {
  const subdomain = { url: 'https://docs.nodejs.org./test', title: null };
  const mock = mockParallel({ results: [
    page, subdomain,
    { url: 'https://evilnodejs.org/api/test.html' },
    { url: 'https://nodejs.org.example/api/test.html' },
    { url: 'https://nodejs.org@elsewhere.example/test' },
    { url: 'https://elsewhere.example/nodejs.org' },
    { url: 'javascript:alert(1)' },
    { url: 'not a URL' }
  ] });
  assert.deepEqual(await search([...parallelArgs, '--site', 'NODEJS.ORG.'], {}, mock),
    [page, { title: subdomain.url, url: subdomain.url }]);
  assert.deepEqual(await search(['--site', 'python.org'], {}, mock), [
    { title: 'Python asyncio', url: 'https://docs.python.org/3/library/asyncio.html' }
  ]);
  await assert.rejects(search([...parallelArgs, '--site', 'https://nodejs.org/api'], {}, mock), /bare domain/);
  assert.deepEqual(mock.calls, expectedCalls);
});

test('Parallel reports failures and still attempts cleanup', async t => {
  for (const [name, reply, error] of [
    ['HTTP', () => new Response(null, { status: 429 }), /HTTP 429/],
    ['network or proxy', () => { throw new TypeError('fetch failed'); }, /request failed/],
    ['timeout', async (_, signal) => delay(1000, null, { signal }), /timed out/],
    ['oversize', () => new Response(' '.repeat(1024 * 1024 + 1)), /exceeds 1 MiB/],
    ['RPC', ({ id }) => Response.json({ jsonrpc: '2.0', id, error: { code: -32603 } }), /RPC error/],
    ['tool', ({ id }) => Response.json({ jsonrpc: '2.0', id, result: { isError: true } }), /web_search returned an error/]
  ]) {
    await t.test(name, async () => {
      const mock = mockParallel({ replies: { 'tools/call': reply } });
      await assert.rejects(search([...parallelArgs, 'test runner'], {},
        { ...mock, timeoutMs: name === 'timeout' ? 50 : undefined }), error);
      assert.deepEqual(mock.calls, expectedCalls);
    });
  }
});

test('Parallel returns successful results even if session cleanup fails', async () => {
  const mock = mockParallel({ replies: {
    DELETE: () => { throw new TypeError('fetch failed'); }
  } });
  assert.deepEqual(await search([...parallelArgs, 'test runner'], {}, mock), [page]);
  assert.deepEqual(mock.calls, expectedCalls);
});
