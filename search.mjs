import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const pages = [
  { title: 'Node.js test runner', url: 'https://nodejs.org/api/test.html' },
  { title: 'Python asyncio', url: 'https://docs.python.org/3/library/asyncio.html' }
];

const providers = {
  local: async query => pages.filter(page => page.title.toLowerCase().includes(query.toLowerCase()))
};

export async function search(argv, env = process.env) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      provider: { type: 'string', default: 'local' },
      list: { type: 'boolean' },
      help: { type: 'boolean' }
    }
  });
  if (values.help) return 'node search.mjs [--list] [--provider local] <query>';
  const allowed = env.SEARCH_PROVIDERS?.split(',').map(name => name.trim());
  const enabled = Object.keys(providers).filter(name => !allowed || allowed.includes(name));
  if (values.list) return enabled;
  if (!enabled.includes(values.provider)) throw new Error('Provider unavailable');
  const query = positionals.join(' ').trim();
  if (!query) throw new Error('Enter a search query');
  return providers[values.provider](query);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await search(process.argv.slice(2))));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
