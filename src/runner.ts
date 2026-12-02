import { stocks, env } from './config.js';
import { filings, news, companyFeed } from './sources.js';
import { summarize } from './ollama.js';
import { put, list, remove } from './github.js';
import type { Stock, Source } from './types.js';

const iso = () => new Date().toISOString().slice(0, 10);
const esc = (s: string) => s.replaceAll('|', '\\|');

async function one(stock: Stock, kind: 'daily' | 'weekly', position: number, total: number) {
  console.log('[' + position + '/' + total + '] Starting ' + stock.company + ' (' + stock.ticker + ')');
  let coverage = '';
  let sources: Source[] = [];
  const results = await Promise.allSettled([filings(stock), news(stock, kind === 'weekly' ? 192 : env.newsHours), companyFeed(stock)]);
  if (results[0].status === 'fulfilled') { coverage = results[0].value.coverage; sources.push(...results[0].value.items); }
  else coverage = 'Filing collection failed: ' + String(results[0].reason);
  if (results[1].status === 'fulfilled') sources.push(...results[1].value);
  else coverage += ' News collection failed: ' + String(results[1].reason);
  if (results[2].status === 'fulfilled') sources.push(...results[2].value);
  let text = '';
  try { text = await summarize({ stock, sources, filingCoverage: coverage }, kind); }
  catch (e) { text = '**Automated summary unavailable.** ' + String(e) + '\n\nCollected evidence: ' + sources.length + ' source(s).'; }
  console.log('[' + position + '/' + total + '] Completed ' + stock.ticker + ' — ' + sources.length + ' sources');
  return { stock, text, sources, coverage };
}

export async function run(kind: 'daily' | 'weekly') {
  const date = iso();
  const packets: Awaited<ReturnType<typeof one>>[] = [];
  const total = stocks.length;
  let completed = 0;
  console.log('Starting ' + kind + ' briefing for ' + total + ' companies; concurrency=' + env.concurrency);
  for (let i = 0; i < stocks.length; i += env.batchSize) {
    const batch = stocks.slice(i, i + env.batchSize);
    for (let j = 0; j < batch.length; j += env.concurrency) {
      const group = batch.slice(j, j + env.concurrency);
      const results = await Promise.all(group.map((stock, index) => one(stock, kind, i + j + index + 1, total)));
      packets.push(...results);
      completed += results.length;
      console.log('Progress: ' + completed + '/' + total + ' companies completed');
    }
  }
  const title = kind === 'weekly' ? '# PurePlay Weekly Market Briefing — ' + date : '# PurePlay Daily Market Briefing — ' + date;
  const sections = packets.map(p => {
    const evidence = p.sources.length ? p.sources.map((s, i) => (i + 1) + '. [' + esc(s.title) + '](' + s.url + ') — ' + s.source + (s.publishedAt ? ' (' + s.publishedAt + ')' : '')).join('\n') : 'No sources were retrieved.';
    return '## ' + p.stock.company + ' (' + p.stock.ticker + ')\n**Vertical:** ' + esc(p.stock.vertical) + '  \n**Exchange/country:** ' + p.stock.exchange + ' / ' + p.stock.country + '\n\n' + p.text + '\n\n**Automated coverage note:** ' + p.coverage + '\n\n### Evidence\n' + evidence + '\n';
  }).join('\n---\n\n');
  const markdown = title + '\n\n_Generated ' + new Date().toISOString() + '. Research aid only; not investment advice._\n\n' + sections;
  const path = 'output/' + kind + '/' + date + '.md';
  await put(path, markdown, 'docs: add ' + kind + ' briefing for ' + date);
  await prune(kind);
  console.log('Saved ' + path);
  return { kind, date, path, companies: packets.length };
}

async function prune(kind: 'daily' | 'weekly') {
  const cutoff = Date.now() - env.retentionDays * 86400000;
  for (const file of await list('output/' + kind)) {
    const match = file.name.match(/(\d{4}-\d{2}-\d{2})\.md$/);
    if (!match || Date.parse(match[1] + 'T00:00:00Z') >= cutoff) continue;
    try {
      const response = await fetch('https://api.github.com/repos/' + process.env.GITHUB_OWNER + '/' + process.env.GITHUB_REPO + '/contents/' + file.path, { headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN, 'X-GitHub-Api-Version': '2022-11-28' } });
      const metadata = await response.json() as { sha: string };
      await remove(file.path, metadata.sha);
    } catch (error) { console.error('Retention failed for ' + file.path, error); }
  }
}

if (process.argv[1]?.endsWith('runner.ts')) run(process.argv[2] === 'weekly' ? 'weekly' : 'daily').then(console.log).catch(error => { console.error(error); process.exit(1); });
