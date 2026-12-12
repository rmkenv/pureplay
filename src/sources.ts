import type { Source, Stock } from './types.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const decode = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&');
const clean = (s: string) => decode(s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const xml = (body: string, tag: string) => [...body.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi'))].map(m => clean(m[1]));
const first = (body: string, tag: string) => xml(body, tag)[0];

type FeedItem = { title: string; url: string; publishedAt?: string };

/** Parse RSS <item> or Atom <entry> blocks so title, link and date stay aligned per item. */
function feedItems(body: string, limit: number): FeedItem[] {
  const blocks = [...body.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map(m => m[2]);
  return blocks.slice(0, limit).map(block => {
    const atomHref = block.match(/<link[^>]*href="([^"]+)"/i)?.[1];
    return {
      title: first(block, 'title') || 'Untitled',
      url: first(block, 'link') || (atomHref ? decode(atomHref) : ''),
      publishedAt: first(block, 'pubDate') || first(block, 'published') || first(block, 'updated'),
    };
  });
}

async function get(url: string): Promise<string> {
  let last = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': process.env.SEC_USER_AGENT || 'PurePlayMarketBriefing/1.0 contact=replace@example.com', Accept: 'application/rss+xml, application/atom+xml, application/json, text/html;q=0.8' }, signal: controller.signal });
      if (r.ok) return await r.text();
      last = String(r.status) + ' ' + url;
      if (![408, 429, 500, 502, 503, 504].includes(r.status)) break;
    } catch (e) { last = e instanceof Error ? e.message : String(e); }
    finally { clearTimeout(timer); }
    await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
  }
  throw new Error(last);
}

let secMap: Record<string, { cik: string }> | null = null;
let secMapPromise: Promise<Record<string, { cik: string }>> | null = null;
async function secTickerMap() {
  if (secMap) return secMap;
  if (secMapPromise) return secMapPromise;
  secMapPromise = (async () => {
    const data = JSON.parse(await get('https://www.sec.gov/files/company_tickers.json')) as Record<string, { ticker: string; cik_str: number }>;
    const out: Record<string, { cik: string }> = {};
    for (const x of Object.values(data)) if (x?.ticker) out[x.ticker.toUpperCase()] = { cik: String(x.cik_str).padStart(10, '0') };
    secMap = out;
    return out;
  })();
  try { return await secMapPromise; } finally { secMapPromise = null; }
}

let filingFeeds: Array<{ exchange?: string; country?: string; url: string; name?: string }> | null = null;
function configuredFeeds() {
  if (!filingFeeds) {
    try { filingFeeds = JSON.parse(readFileSync(resolve(process.cwd(), 'config/filing-feeds.json'), 'utf8')); }
    catch { filingFeeds = []; }
  }
  return filingFeeds!;
}

const US_EXCHANGES = ['NASDAQ', 'NYSE', 'NYSEAMERICAN', 'NYSE AMERICAN', 'AMEX', 'OTC', 'OTCQB', 'OTCQX', 'OTCMKTS'];

export async function filings(stock: Stock): Promise<{ items: Source[]; coverage: string }> {
  const feed = configuredFeeds().find(x => (!x.exchange || x.exchange.toUpperCase() === stock.exchange.toUpperCase()) && (!x.country || x.country.toUpperCase() === stock.country.toUpperCase()));
  if (feed) {
    try {
      const body = await get(feed.url.replaceAll('{ticker}', encodeURIComponent(stock.ticker)));
      const items = feedItems(body, 15).map(item => ({ title: item.title, url: item.url || feed.url, publishedAt: item.publishedAt, source: feed.name || 'Configured filing feed', kind: 'filing' as const }));
      return { items, coverage: `Configured filing feed retrieved: ${feed.name || feed.url}.` };
    } catch (e) { return { items: [], coverage: `Configured filing feed failed: ${e instanceof Error ? e.message : String(e)}` }; }
  }
  const country = stock.country.toUpperCase();
  if (!['US', 'USA'].includes(country) && !US_EXCHANGES.includes(stock.exchange.toUpperCase())) return { items: [], coverage: 'No automatic SEC coverage: non-U.S. exchange or issuer; add an exchange/IR feed in config/filing-feeds.json.' };
  try {
    const map = await secTickerMap();
    const hit = map[stock.ticker.toUpperCase()] || map[stock.ticker.toUpperCase().replace(/[./]/g, '-')];
    if (!hit) return { items: [], coverage: 'SEC ticker map did not contain this symbol; verify the CIK or add a filing feed.' };
    const j = JSON.parse(await get(`https://data.sec.gov/submissions/CIK${hit.cik}.json`));
    const r = j.filings?.recent;
    if (!r?.form?.length) return { items: [], coverage: 'SEC EDGAR returned no recent filings for this issuer.' };
    const items: Source[] = [];
    for (let i = 0; i < Math.min(12, r.form.length); i++) {
      const doc = r.primaryDocument?.[i];
      const folder = `https://www.sec.gov/Archives/edgar/data/${Number(hit.cik)}/${String(r.accessionNumber[i]).replaceAll('-', '')}/`;
      items.push({ title: `${r.form[i]} filing`, url: doc ? folder + doc : folder, publishedAt: r.filingDate?.[i], source: 'SEC EDGAR', kind: 'filing', snippet: `${r.form[i]} filed ${r.filingDate?.[i] ?? 'unknown date'}` });
    }
    return { items, coverage: 'SEC EDGAR recent filings retrieved.' };
  } catch (e) { return { items: [], coverage: `SEC retrieval failed: ${e instanceof Error ? e.message : String(e)}` }; }
}

/** Strip "(formerly ...)", legal suffixes, etc. so the news query matches how outlets name the company. */
function searchName(company: string): string {
  return company.replace(/\([^)]*\)/g, ' ')
    .replace(/[,.]?\s+(Inc|Incorporated|Corp|Corporation|Ltd|Limited|PLC|AB|ASA|AG|SA|NV|SE|Oyj|A\/S|Co|LLC|Holdings?|Group)\.?$/i, '')
    .replace(/\s+/g, ' ').trim() || company;
}

export async function news(stock: Stock, hours: number): Promise<Source[]> {
  const vertical = stock.vertical.trim();
  const days = Math.max(1, Math.ceil(hours / 24));
  // Exact company name only. Combining a bare ticker with the vertical label as a required phrase
  // matched unrelated articles (e.g. any story containing "ANALYTICS").
  const q = encodeURIComponent(`"${searchName(stock.company)}" when:${days}d`);
  const body = await get(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`);
  return feedItems(body, 10).filter(item => item.url).map(item => ({ title: item.title, url: item.url, publishedAt: item.publishedAt, source: 'Google News RSS', kind: 'news' as const, snippet: `Assigned stocks.csv vertical: ${vertical}` }));
}

export async function companyFeed(stock: Stock): Promise<Source[]> {
  if (!stock.website) return [];
  try {
    const body = await get(stock.website);
    return [{ title: `${stock.company} website`, url: stock.website, source: 'Company website', kind: 'company', snippet: clean(body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')).slice(0, 500) }];
  } catch { return []; }
}
