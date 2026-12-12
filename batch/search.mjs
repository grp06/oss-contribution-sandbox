import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const index = [
  { title: 'Node streams', url: 'https://nodejs.org/api/stream.html' },
  { title: 'Python asyncio', url: 'https://docs.python.org/3/library/asyncio.html' }
];

const providers = {
  local: async query => index.filter(row => row.title.toLowerCase().includes(query.toLowerCase()))
};

export async function batch(argv, env = process.env) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      list: { type: 'boolean' },
      help: { type: 'boolean' },
      provider: { type: 'string', default: 'local' }
    }
  });
  if (values.help) return 'node search.mjs [--list] [--provider local] <query>...';
  const allowed = env.SEARCH_PROVIDERS?.split(',').map(name => name.trim());
  const enabled = Object.keys(providers).filter(name => !allowed || allowed.includes(name));
  if (values.list) return enabled;
  if (!enabled.includes(values.provider)) throw new Error('Provider unavailable');
  if (!positionals.length || positionals.some(s => !s.trim())) throw new Error('Missing query');
  const rows = [];
  for (const query of positionals) {
    rows.push({ query, results: await providers[values.provider](query) });
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await batch(process.argv.slice(2))));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
