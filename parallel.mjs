import packageInfo from './package.json' with { type: 'json' };

const endpoint = 'https://mcp.parallel.ai/mcp';
const { name, version } = packageInfo;
const protocolVersion = '2025-03-26';
const responseLimit = 1024 * 1024;

function searchArguments(query, domain) {
  const site = domain ? ` site:${domain}` : '';
  const limit = site ? 5 : 6;
  const minimum = site ? 2 : 3;
  const words = query.replace(/["“”]/g, '').replace(/\?$/, '')
    .replace(/^(?:(?:how|where) (?:do|can|should) (?:i|we|you)|what (?:is|are))\s+/i, '')
    .split(/\s+/).filter(Boolean);
  const base = words.slice(0, limit);
  const queries = new Set();

  if (base.length >= minimum) queries.add(base.join(' '));
  if (words.length > limit) queries.add(words.slice(-limit).join(' '));
  for (const context of [['website', 'general', 'overview'], ['website', 'reference', 'information']]) {
    if (queries.size >= 2) break;
    const prefix = base.slice(0, limit - 1);
    const suffix = context.slice(-Math.max(1, minimum - prefix.length));
    queries.add([...prefix, ...suffix].join(' '));
  }

  return {
    objective: query
      ? `Find web results for: ${query}${domain ? ` (only on ${domain} and its subdomains).` : ''}`
      : `Find an overview of the website at ${domain}.`,
    search_queries: [...queries].map(keywords => keywords + site)
  };
}

function closeBody(body) {
  void body?.cancel().catch(() => {});
}

async function readReply(response, id) {
  if (!response.body) throw new Error('Parallel MCP returned an empty response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const sse = response.headers.get('content-type')?.split(';')[0].trim() === 'text/event-stream';
  let bytes = 0;
  let buffer = '';
  let event = [];
  let trailingCR = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > responseLimit) throw new Error('Parallel MCP response exceeds 1 MiB');
      const chunk = decoder.decode(value, { stream: true });
      if (!chunk) continue;
      buffer += trailingCR && chunk.startsWith('\n') ? chunk.slice(1) : chunk;
      trailingCR = chunk.endsWith('\r');
      if (!sse) continue;

      const newline = /\r\n|\r|\n/g;
      let start = 0;
      for (let match; (match = newline.exec(buffer));) {
        const line = buffer.slice(start, match.index);
        start = newline.lastIndex;
        if (line === '' && event.length) {
          const message = JSON.parse(event.join('\n'));
          event = [];
          if (message?.id === id) return message;
        } else if (line === 'data' || line.startsWith('data:')) {
          event.push(line.slice(5).replace(/^ /, ''));
        }
      }
      buffer = buffer.slice(start);
    }
    if (!sse) {
      const message = JSON.parse(buffer + decoder.decode());
      if (message?.id === id) return message;
    }
    throw new Error('Parallel MCP did not return the matching reply');
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Parallel MCP returned malformed JSON');
    throw error;
  } finally {
    closeBody(reader);
  }
}

export async function parallelSearch(query, { domain, fetch = globalThis.fetch, timeoutMs = 20_000 } = {}) {
  const headers = {
    Accept: 'application/json, text/event-stream',
    'Content-Type': 'application/json',
    'User-Agent': `${name}/${version}`
  };
  const signal = AbortSignal.timeout(timeoutMs);
  async function post(method, params, id) {
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', method, params, id }),
        redirect: 'error',
        signal
      });
    } catch {
      if (signal.aborted) throw new Error('Parallel MCP request timed out');
      throw new Error(`Parallel MCP request failed (${method})`);
    }
    if (method === 'initialize') {
      const session = response.headers.get('mcp-session-id');
      if (session) headers['Mcp-Session-Id'] = session;
    }
    if (!response.ok || id === undefined) {
      closeBody(response.body);
      if (!response.ok) throw new Error(`Parallel MCP HTTP ${response.status} (${method})`);
      return;
    }
    const message = await readReply(response, id);
    if (message.error) throw new Error(`Parallel MCP RPC error (${method})`);
    if (!message.result) throw new Error(`Parallel MCP missing result (${method})`);
    return message.result;
  }

  try {
    const initialized = await post('initialize', { protocolVersion, capabilities: {}, clientInfo: { name, version } }, 1);
    if (initialized.protocolVersion !== protocolVersion) throw new Error('Parallel MCP returned an unsupported protocol version');
    headers['MCP-Protocol-Version'] = protocolVersion;
    await post('notifications/initialized');
    const result = await post('tools/call', { name: 'web_search', arguments: searchArguments(query, domain) }, 2);
    if (result.isError) throw new Error('Parallel web_search returned an error');
    let payload = result.structuredContent;
    if (!payload) {
      const content = result.content?.find(item => item.type === 'text');
      try {
        payload = JSON.parse(content?.text);
      } catch {
        throw new Error('Parallel web_search returned malformed results');
      }
    }
    if (!Array.isArray(payload?.results)) throw new Error('Parallel web_search returned malformed results');
    return payload.results.flatMap(item => {
      const { title, url } = item ?? {};
      const parsed = typeof url === 'string' && URL.canParse(url) && new URL(url);
      return parsed && ['http:', 'https:'].includes(parsed.protocol)
        ? [{ title: typeof title === 'string' ? title : url, url }]
        : [];
    });
  } catch (error) {
    if (signal.aborted) throw new Error('Parallel MCP request timed out');
    throw error;
  } finally {
    if (headers['Mcp-Session-Id']) {
      try {
        const response = await fetch(endpoint, {
          method: 'DELETE',
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(3000)
        });
        closeBody(response.body);
      } catch {}
    }
  }
}
