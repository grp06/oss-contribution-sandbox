import assert from 'node:assert/strict';
import test from 'node:test';
import { enrich, PARALLEL_URL, USER_AGENT } from './search.mjs';

const collect = (args, data, env = {}, options) => Array.fromAsync(enrich(args, data, env, options));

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

const reply = (results, sse = false) => {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { results } } });
  return sse
    ? new Response(`event: message\ndata: ${body}\n\n`, { headers: { 'content-type': 'text/event-stream' } })
    : new Response(body, { headers: { 'content-type': 'application/json' } });
};

test('parallel is listed and blocked by the allowlist in discovery and execution', async () => {
  assert.deepEqual(await collect(['--list'], []), [['local', 'parallel']]);
  const env = { SEARCH_PROVIDERS: 'local' };
  assert.deepEqual(await collect(['--list'], [], env), [['local']]);
  let called = false;
  const fetch = async () => { called = true; };
  await assert.rejects(collect(['--provider', 'parallel'], ['{"id":"a","query":"x"}'], env, { fetch }), /unavailable/);
  assert.equal(called, false);
});

test('parallel sends only search terms and keeps IDs and order', async () => {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, init, body: JSON.parse(init.body) });
    const query = requests.at(-1).body.params.arguments.objective;
    return reply([{ url: `https://example.com/${query}`, title: `About ${query}`, excerpts: ['secret?'] }], requests.length % 2 === 0);
  };
  const input = [
    '{"id":"z","query":"first","note":"private"}',
    '{"id":"a","query":"second","email":"me@example.com"}'
  ];
  const rows = await collect(['--provider', 'parallel'], input, {}, { fetch });
  assert.deepEqual(rows, [
    { id: 'z', results: [{ title: 'About first', url: 'https://example.com/first' }] },
    { id: 'a', results: [{ title: 'About second', url: 'https://example.com/second' }] }
  ]);
  for (const [i, query] of ['first', 'second'].entries()) {
    const { url, init, body } = requests[i];
    assert.equal(url, PARALLEL_URL);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['User-Agent'], USER_AGENT);
    assert.equal(init.headers.Authorization, undefined);
    assert.deepEqual(body.params, { name: 'web_search', arguments: { objective: query, search_queries: [query] } });
    assert.doesNotMatch(init.body, /private|example\.com|"z"|"a"/);
  }
});

test('parallel parses text content when structured content is absent', async () => {
  const text = JSON.stringify({ results: [{ url: 'https://example.org', title: null, excerpts: [] }] });
  const fetch = async () => Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }] } });
  const rows = await collect(['--provider', 'parallel'], ['{"id":"a","query":"x"}'], {}, { fetch });
  assert.deepEqual(rows, [{ id: 'a', results: [{ title: 'https://example.org', url: 'https://example.org' }] }]);
});

test('parallel reports HTTP, JSON-RPC, tool, and network errors', async () => {
  const run = fetch => collect(['--provider', 'parallel'], ['{"id":"a","query":"x"}'], {}, { fetch });
  await assert.rejects(run(async () => new Response('busy', { status: 503 })), /HTTP 503/);
  await assert.rejects(run(async () => Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'bad args' } })), /bad args/);
  await assert.rejects(run(async () => Response.json({ jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text: 'rate limited' }] } })), /rate limited/);
  await assert.rejects(run(async () => new Response('not json')), /invalid response/);
  await assert.rejects(run(async () => new Response('event: ping\n\n', { headers: { 'content-type': 'text/event-stream' } })), /invalid response/);
  await assert.rejects(run(async () => { throw new TypeError('fetch failed'); }), /request failed: fetch failed/);
});

test('parallel times out', async () => {
  const fetch = (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  });
  await assert.rejects(
    collect(['--provider', 'parallel', '--timeout', '20'], ['{"id":"a","query":"x"}'], {}, { fetch }),
    /timed out after 20 ms/
  );
  await assert.rejects(collect(['--provider', 'parallel', '--timeout', '0'], [], {}), /--timeout/);
});

test('parallel returns the matching reply from a stream that stays open', { timeout: 5000 }, async () => {
  const reply = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { results: [{ url: 'https://example.com/é', title: 'Café' }] } } });
  const text = [
    ': keep-alive\r\n\r\n',
    'event: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\r\n\r\n',
    'event: message\ndata: {"jsonrpc":"2.0","id":7,"result":{}}\n\n',
    `event: message\ndata: ${reply}\n\n`
  ].join('');
  const bytes = new TextEncoder().encode(text);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 5) chunks.push(bytes.slice(i, i + 5));
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      if (chunks.length) controller.enqueue(chunks.shift());
      else return new Promise(() => {});
    },
    cancel() { cancelled = true; }
  });
  const fetch = async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  const rows = await collect(['--provider', 'parallel'], ['{"id":"a","query":"x"}'], {}, { fetch });
  assert.deepEqual(rows, [{ id: 'a', results: [{ title: 'Café', url: 'https://example.com/é' }] }]);
  assert.equal(cancelled, true);
});

test('parallel cancels the body of an HTTP error and times out a silent open stream', { timeout: 5000 }, async () => {
  let cancelled = false;
  const errorBody = new ReadableStream({ pull: () => new Promise(() => {}), cancel() { cancelled = true; } });
  const failing = async () => new Response(errorBody, { status: 502 });
  await assert.rejects(collect(['--provider', 'parallel'], ['{"id":"a","query":"x"}'], {}, { fetch: failing }), /HTTP 502/);
  assert.equal(cancelled, true);

  const silent = async (url, { signal }) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n'));
      signal.addEventListener('abort', () => controller.error(signal.reason));
    }
  }), { headers: { 'content-type': 'text/event-stream' } });
  await assert.rejects(
    collect(['--provider', 'parallel', '--timeout', '20'], ['{"id":"a","query":"x"}'], {}, { fetch: silent }),
    /timed out after 20 ms/
  );
});
