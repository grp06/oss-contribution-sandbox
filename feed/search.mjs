import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const pages = [
  { title: 'Node streams', url: 'https://nodejs.org/api/stream.html' },
  { title: 'Python asyncio', url: 'https://docs.python.org/3/library/asyncio.html' }
];

export const PARALLEL_URL = 'https://mcp.parallel.ai/mcp';
export const USER_AGENT = 'oss-contribution-sandbox-feed/1.0 (+https://github.com/grp06/oss-contribution-sandbox)';

function parseEvent(event) {
  const data = event.split(/\r?\n/)
    .filter(line => line.startsWith('data:'))
    .map(line => line.slice(5).replace(/^ /, ''))
    .join('\n');
  return data ? JSON.parse(data) : undefined;
}

// The server may keep the stream open after replying, so stop at the matching
// reply instead of waiting for the body to end.
async function readSse(body, id) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = done ? '' : events.pop();
      for (const event of events) {
        const message = parseEvent(event);
        if (message?.id === id) return message;
      }
      if (done) throw new SyntaxError('no reply in event stream');
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

export async function parallelSearch(query, { fetch = globalThis.fetch, timeoutMs = 30000 } = {}) {
  const id = 1;
  let response, message, data;
  try {
    response = await fetch(PARALLEL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'User-Agent': USER_AGENT
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: 'web_search', arguments: { objective: query, search_queries: [query] } }
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) {
      response.body?.cancel().catch(() => {});
      throw new Error(`Parallel search failed with HTTP ${response.status}`);
    }
    const type = response.headers.get('content-type') ?? '';
    message = type.includes('text/event-stream') ? await readSse(response.body, id) : JSON.parse(await response.text());
  } catch (error) {
    if (error?.name === 'TimeoutError') throw new Error(`Parallel search timed out after ${timeoutMs} ms`);
    if (error instanceof SyntaxError) throw new Error(`Parallel search returned an invalid response: ${error.message}`);
    if (response && !response.ok) throw error;
    throw new Error(`Parallel search request failed: ${error?.message ?? error}`);
  }
  if (message.error) throw new Error(`Parallel search error: ${message.error.message}`);
  const result = message.result;
  if (result?.isError) {
    const detail = result.content?.map(part => part.text).filter(Boolean).join(' ');
    throw new Error(`Parallel search error: ${detail || 'unknown'}`);
  }
  try {
    data = result.structuredContent ?? JSON.parse(result.content.find(part => part.type === 'text').text);
  } catch {
    throw new Error('Parallel search returned an invalid response: missing results');
  }
  if (!Array.isArray(data?.results)) throw new Error('Parallel search returned an invalid response: missing results');
  return data.results
    .filter(row => typeof row?.url === 'string')
    .map(row => ({ title: row.title || row.url, url: row.url }));
}

const providers = {
  local: async query => pages.filter(row => row.title.toLowerCase().includes(query.toLowerCase())),
  parallel: parallelSearch
};

export async function* enrich(argv, lines, env = process.env, options = {}) {
  const { values } = parseArgs({ args: argv, options: {
    list: { type: 'boolean' },
    help: { type: 'boolean' },
    provider: { type: 'string', default: 'local' },
    timeout: { type: 'string' }
  }});
  if (values.help) {
    yield 'node search.mjs [--list] [--provider local|parallel] [--timeout ms] < records.jsonl';
    return;
  }
  const allowed = env.SEARCH_PROVIDERS?.split(',').map(name => name.trim());
  const enabled = Object.keys(providers).filter(name => !allowed || allowed.includes(name));
  if (values.list) {
    yield enabled;
    return;
  }
  if (!enabled.includes(values.provider)) throw new Error('Provider unavailable');
  const settings = { ...options };
  if (values.timeout !== undefined) {
    settings.timeoutMs = Number(values.timeout);
    if (!Number.isInteger(settings.timeoutMs) || settings.timeoutMs <= 0) {
      throw new Error('Expected --timeout to be a positive number of milliseconds');
    }
  }
  for await (const line of lines) {
    if (!line.trim()) continue;
    const { id, query } = JSON.parse(line);
    if (typeof id !== 'string' || !id || typeof query !== 'string' || !query.trim()) {
      throw new Error('Expected an ID and query');
    }
    yield { id, results: await providers[values.provider](query, settings) };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const lines = args.includes('--list') || args.includes('--help') ? [] : createInterface({ input: process.stdin });
  try {
    for await (const row of enrich(args, lines)) console.log(JSON.stringify(row));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    lines.close?.();
  }
}
