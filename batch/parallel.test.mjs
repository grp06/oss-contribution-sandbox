import assert from 'node:assert/strict';
import test from 'node:test';
import pkg from './package.json' with { type: 'json' };
import { batch } from './search.mjs';

const endpoint = 'https://mcp.parallel.ai/mcp';
const protocolVersion = '2025-03-26';
const sessionId = 'test-session';
const args = ['--provider', 'parallel'];

function mockServer(search, remove = () => new Response(null)) {
  const calls = [];
  const fetch = async (url, init) => {
    const { method, headers, body, signal } = init;
    const rpc = body && JSON.parse(body);
    calls.push(rpc?.method ?? method);
    assert.equal(url, endpoint);
    assert.equal(headers.get('User-Agent'), `${pkg.name}/${pkg.version}`);
    assert.equal(init.redirect, 'error');
    assert.ok(signal instanceof AbortSignal);
    if (rpc?.method === 'initialize') {
      assert.deepEqual(rpc.params.clientInfo, { name: pkg.name, version: pkg.version });
      return Response.json({ jsonrpc: '2.0', id: rpc.id, result: { protocolVersion } }, {
        headers: { 'Mcp-Session-Id': sessionId }
      });
    }
    assert.equal(headers.get('Mcp-Session-Id'), sessionId);
    assert.equal(headers.get('MCP-Protocol-Version'), protocolVersion);
    if (method === 'DELETE') return remove();
    if (rpc.method === 'notifications/initialized') {
      assert.equal(rpc.id, undefined);
      return new Response(null, { status: 202 });
    }
    assert.equal(rpc.method, 'tools/call');
    assert.equal(rpc.params.name, 'web_search');
    return search(rpc);
  };
  return { calls, fetch };
}

function reply(id, results) {
  return { jsonrpc: '2.0', id, result: { structuredContent: { results } } };
}

test('one session searches a batch in order, preserves intent, and enforces domain filters', async () => {
  const inputs = [
    ['rust', 'rust'],
    ['node streams', 'node streams'],
    ['site:nodejs.org', '', 'nodejs.org'],
    ['How do I pipe a readable stream into a writable stream?', 'How do I pipe a readable stream into a writable stream?'],
    ['How do I debug a stalled pipeline in Node.js streams? site:nodejs.org',
      'How do I debug a stalled pipeline in Node.js streams?', 'nodejs.org'],
    ['rust', 'rust']
  ];
  const rows = [
    { title: 'Node homepage', url: 'https://nodejs.org' },
    { title: 'Node docs', url: 'https://docs.nodejs.org/streams' },
    { title: 'Lookalike', url: 'https://notnodejs.org' },
    { title: 'Unrelated domain', url: 'https://nodejs.org.example.org' },
    { title: 'Invalid result', url: 'not a URL' }
  ];
  let index = 0;
  const { fetch, calls } = mockServer(({ params, id }) => {
    const [, text, domain] = inputs[index++];
    const { objective, search_queries: queries } = params.arguments;
    assert.match(objective, /^Find /);
    if (text) assert.ok(objective.includes(text));
    if (domain) assert.ok(objective.includes(domain));
    assert.equal(new Set(queries).size, 2);
    for (const query of queries) {
      const words = query.split(' ');
      assert.ok(words.length >= 3 && words.length <= 6, query);
      assert.deepEqual(words.filter(word => word.startsWith('site:')), domain ? [`site:${domain}`] : []);
    }
    return Response.json(reply(id, rows));
  });
  assert.deepEqual(await batch([...args, ...inputs.map(([query]) => query)], { SEARCH_PROVIDERS: 'parallel' }, fetch),
    inputs.map(([query, , domain]) => ({ query, results: rows.slice(0, domain ? 2 : 4) })));
  assert.deepEqual(calls, ['initialize', 'notifications/initialized', ...inputs.map(() => 'tools/call'), 'DELETE']);
});

function openStream(chunks, onCancel) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
    },
    cancel() {
      onCancel();
      return new Promise(() => {});
    }
  });
}

test('SSE skips notifications and unrelated IDs, reads split frames, and never waits for EOF', { timeout: 3000 }, async () => {
  let cancelled = false;
  const { fetch, calls } = mockServer(({ id }) => {
    const rpc = JSON.stringify(reply(id, [{ title: 'Café', url: 'https://example.com' }]));
    const stream = openStream([
      ': keepalive\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/message"}\r\n\r\n',
      `data: ${JSON.stringify(reply(id + 1, []))}\r\n\r\nevent: message\r\ndata: ${rpc.slice(0, 8)}`,
      `${rpc.slice(8)}\r\n\r`, '\n'
    ], () => { cancelled = true; });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
  }, () => { throw new Error('cleanup failed'); });
  assert.deepEqual(await batch([...args, 'café'], {}, fetch),
    [{ query: 'café', results: [{ title: 'Café', url: 'https://example.com' }] }]);
  assert.equal(cancelled, true);
  assert.equal(calls.at(-1), 'DELETE');
});

test('JSON replies are incremental and support MCP text content', { timeout: 3000 }, async () => {
  let cancelled = false;
  const { fetch, calls } = mockServer(({ id }) => {
    const rpc = JSON.stringify({ jsonrpc: '2.0', id, result: {
      content: [{ type: 'text', text: '{"results":[]}' }]
    } });
    return new Response(openStream([rpc.slice(0, 20), rpc.slice(20)], () => { cancelled = true; }),
      { headers: { 'Content-Type': 'application/json' } });
  });
  assert.deepEqual(await batch([...args, 'node streams'], {}, fetch), [{ query: 'node streams', results: [] }]);
  assert.equal(cancelled, true);
  assert.equal(calls.at(-1), 'DELETE');
});

test('HTTP, RPC, tool, oversized response, and proxy failures still attempt cleanup', async () => {
  for (const [search, expected] of [
    [() => new Response(null, { status: 429 }), /HTTP 429/],
    [({ id }) => Response.json({ jsonrpc: '2.0', id, error: { code: -32603, message: 'internal error' } }), /RPC error/],
    [({ id }) => Response.json({ jsonrpc: '2.0', id, result: { isError: true } }), /web_search returned an error/],
    [() => new Response(' '.repeat(1024 * 1024 + 1)), /exceeded 1 MiB/],
    [() => { throw new TypeError('proxy connection refused'); }, /request failed/]
  ]) {
    const { fetch, calls } = mockServer(search);
    await assert.rejects(batch([...args, 'node'], {}, fetch), expected);
    assert.equal(calls.at(-1), 'DELETE');
  }
});
