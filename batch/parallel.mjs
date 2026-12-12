import pkg from './package.json' with { type: 'json' };

const endpoint = 'https://mcp.parallel.ai/mcp';
const maxResponseBytes = 1024 * 1024;

function searchArguments({ text, domain }) {
  const terms = (text.replace(/["“”]/g, ' ').match(/\S+/g) ?? [])
    .filter(word => !/^site:/i.test(word));
  if (!terms.length) terms.push(domain ? 'site' : 'web');
  const site = domain ? [`site:${domain}`] : [];
  const limit = 6 - site.length;
  const minimum = 3 - site.length;
  const format = words => [...words, ...site].join(' ');
  const primary = terms.slice(0, limit);
  while (primary.length < minimum - 1) primary.push('information');
  if (primary.length < minimum) primary.push('overview');

  let alternate = terms.slice(-limit);
  if (alternate.length < minimum || format(alternate) === format(primary)) {
    alternate = terms.slice(0, limit - 1);
    while (alternate.length < minimum - 1) alternate.push('information');
    alternate.push(primary[alternate.length] === 'reference' ? 'overview' : 'reference');
  }
  return {
    objective: text
      ? `Find web results for this query: ${text}${domain ? `. Use only ${domain} or its subdomains.` : ''}`
      : `Find an overview of public pages on ${domain} or its subdomains.`,
    search_queries: [format(primary), format(alternate)]
  };
}

function release(stream) {
  void stream?.cancel().catch(() => {});
}

async function readReply(response, id) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Parallel MCP returned an empty response');
  const sse = response.headers.get('content-type')?.includes('text/event-stream');
  const decoder = new TextDecoder();
  let bytes = 0;
  let pending = '';
  let data = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      bytes += value?.byteLength ?? 0;
      if (bytes > maxResponseBytes) throw new Error('Parallel MCP response exceeded 1 MiB');
      pending += decoder.decode(value, { stream: !done });
      if (sse) {
        let end;
        while ((end = pending.search(/[\r\n]/)) !== -1) {
          if (pending[end] === '\r' && end === pending.length - 1 && !done) break;
          const line = pending.slice(0, end);
          pending = pending.slice(end + (pending.slice(end, end + 2) === '\r\n' ? 2 : 1));
          if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
          if (!line && data.length) {
            const reply = JSON.parse(data.join('\n'));
            data = [];
            if (reply?.id === id) return reply;
          }
        }
      } else {
        let reply;
        try {
          reply = JSON.parse(pending);
        } catch (error) {
          if (done) throw error;
        }
        if (reply?.id === id) return reply;
        if (reply !== undefined) break;
      }
      if (done) break;
    }
    throw new Error('Parallel MCP did not return the expected reply');
  } finally {
    release(reader);
    reader.releaseLock();
  }
}

function searchResults(result) {
  if (result?.isError) throw new Error('Parallel web_search returned an error');
  const text = result?.content?.find(item => item.type === 'text')?.text;
  const results = (result?.structuredContent ?? (text && JSON.parse(text)))?.results;
  if (!Array.isArray(results)) throw new Error('Parallel web_search returned invalid results');
  return results.flatMap(row => {
    if (typeof row?.title !== 'string' || typeof row.url !== 'string') return [];
    const url = URL.parse(row.url);
    return url && ['https:', 'http:'].includes(url.protocol)
      ? [{ title: row.title, url: row.url }]
      : [];
  });
}

export async function parallelSearch(queries, fetchImpl) {
  const headers = new Headers({
    'Accept': 'application/json, text/event-stream',
    'Content-Type': 'application/json',
    'User-Agent': `${pkg.name}/${pkg.version}`
  });
  let nextId = 0;
  async function rpc(method, params, notify = false) {
    const id = notify ? undefined : ++nextId;
    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: new Headers(headers),
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        redirect: 'error',
        signal: AbortSignal.timeout(20000)
      });
    } catch (cause) {
      throw new Error(`Parallel MCP request failed (${method})`, { cause });
    }
    if (method === 'initialize' && response.headers.has('Mcp-Session-Id')) {
      headers.set('Mcp-Session-Id', response.headers.get('Mcp-Session-Id'));
    }
    if (notify || !response.ok) release(response.body);
    if (!response.ok) throw new Error(`Parallel MCP HTTP ${response.status} (${method})`);
    if (notify) return;
    const reply = await readReply(response, id);
    if (reply.error || !Object.hasOwn(reply, 'result')) {
      throw new Error(`Parallel MCP RPC error (${method})`);
    }
    return reply.result;
  }

  try {
    const init = await rpc('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: pkg.name, version: pkg.version }
    });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(init?.protocolVersion)) {
      throw new Error('Parallel MCP returned an invalid protocol version');
    }
    headers.set('MCP-Protocol-Version', init.protocolVersion);
    await rpc('notifications/initialized', undefined, true);
    const rows = [];
    for (const query of queries) {
      const result = await rpc('tools/call', {
        name: 'web_search',
        arguments: searchArguments(query)
      });
      rows.push(searchResults(result));
    }
    return rows;
  } finally {
    if (headers.has('Mcp-Session-Id')) {
      try {
        const response = await fetchImpl(endpoint, {
          method: 'DELETE',
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(2000)
        });
        release(response.body);
      } catch {
      }
    }
  }
}
