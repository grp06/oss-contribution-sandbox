import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { parallelSearch } from './parallel.mjs';

const index = [
  { title: 'Node streams', url: 'https://nodejs.org/api/stream.html' },
  { title: 'Python asyncio', url: 'https://docs.python.org/3/library/asyncio.html' }
];

const providers = {
  local: async queries => queries.map(({ text }) =>
    index.filter(row => row.title.toLowerCase().includes(text.toLowerCase()))),
  parallel: parallelSearch
};

function parseQuery(query) {
  const sites = query.match(/(?:^|\s)site:\S*/gi);
  if (!sites) return { text: query };
  const domain = sites[0].trim().slice(5).toLowerCase();
  if (sites.length !== 1 || domain.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain)) {
    throw new Error('Use one bare domain per query, e.g. site:example.com');
  }
  return { text: query.replace(sites[0], '').trim(), domain };
}

function matchesSite(url, domain) {
  const host = new URL(url).hostname.replace(/\.$/, '');
  return host === domain || host.endsWith(`.${domain}`);
}

export async function batch(argv, env = process.env, fetchImpl = globalThis.fetch) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      list: { type: 'boolean' },
      help: { type: 'boolean' },
      provider: { type: 'string', default: 'local' }
    }
  });
  if (values.help) {
    return 'node search.mjs [--list] [--provider local|parallel] <query>...\n' +
      'Default: local. Set SEARCH_PROVIDERS to restrict providers.\n' +
      'Parallel needs no API key. Add site:example.com inside a query to restrict either provider.';
  }
  const allowed = env.SEARCH_PROVIDERS?.split(',').map(name => name.trim());
  const enabled = Object.keys(providers).filter(name => !allowed || allowed.includes(name));
  if (values.list) return enabled;
  if (!enabled.includes(values.provider)) throw new Error('Provider unavailable');
  if (!positionals.length || positionals.some(s => !s.trim())) throw new Error('Missing query');
  const queries = positionals.map(parseQuery);
  const results = await providers[values.provider](queries, fetchImpl);
  return positionals.map((query, i) => ({
    query,
    results: queries[i].domain
      ? results[i].filter(row => matchesSite(row.url, queries[i].domain))
      : results[i]
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await batch(process.argv.slice(2))));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
