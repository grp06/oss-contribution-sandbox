import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { parallelSearch } from './parallel.mjs';

const pages = [
  { title: 'Node.js test runner', url: 'https://nodejs.org/api/test.html' },
  { title: 'Python asyncio', url: 'https://docs.python.org/3/library/asyncio.html' }
];

const providers = {
  local: async query => pages.filter(page => page.title.toLowerCase().includes(query.toLowerCase())),
  parallel: parallelSearch
};

function normalizeDomain(value) {
  const domain = value.toLowerCase().replace(/\.$/, '');
  if (domain.length > 253 || !domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error('Enter a bare domain for --site');
  }
  return domain;
}

export async function search(argv, env = process.env, options = {}) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      provider: { type: 'string', default: 'local' },
      site: { type: 'string' },
      list: { type: 'boolean' },
      help: { type: 'boolean' }
    }
  });
  if (values.help) return 'node search.mjs [--list] [--provider local|parallel] [--site <domain>] [<query>]\nLocal is the default; Parallel is keyless web search. --site limits results to the domain and its subdomains.';
  const allowed = env.SEARCH_PROVIDERS?.split(',').map(name => name.trim());
  const enabled = Object.keys(providers).filter(name => !allowed || allowed.includes(name));
  if (values.list) return enabled;
  if (!enabled.includes(values.provider)) throw new Error('Provider unavailable');
  const domain = values.site === undefined ? undefined : normalizeDomain(values.site);
  const query = positionals.join(' ').trim();
  if (!query && !domain) throw new Error('Enter a search query');
  const results = await providers[values.provider](query, { ...options, domain });
  return domain ? results.filter(({ url }) => {
    const host = new URL(url).hostname.replace(/\.$/, '');
    return host === domain || host.endsWith(`.${domain}`);
  }) : results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await search(process.argv.slice(2))));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
