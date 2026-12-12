import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const pages = [
  { title: 'Node streams', url: 'https://nodejs.org/api/stream.html' },
  { title: 'Python asyncio', url: 'https://docs.python.org/3/library/asyncio.html' }
];

const providers = {
  local: async query => pages.filter(row => row.title.toLowerCase().includes(query.toLowerCase()))
};

export async function* enrich(argv, lines, env = process.env) {
  const { values } = parseArgs({ args: argv, options: {
    list: { type: 'boolean' },
    help: { type: 'boolean' },
    provider: { type: 'string', default: 'local' }
  }});
  if (values.help) {
    yield 'node search.mjs [--list] [--provider local] < records.jsonl';
    return;
  }
  const allowed = env.SEARCH_PROVIDERS?.split(',').map(name => name.trim());
  const enabled = Object.keys(providers).filter(name => !allowed || allowed.includes(name));
  if (values.list) {
    yield enabled;
    return;
  }
  if (!enabled.includes(values.provider)) throw new Error('Provider unavailable');
  for await (const line of lines) {
    if (!line.trim()) continue;
    const { id, query } = JSON.parse(line);
    if (typeof id !== 'string' || !id || typeof query !== 'string' || !query.trim()) {
      throw new Error('Expected an ID and query');
    }
    yield { id, results: await providers[values.provider](query) };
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
