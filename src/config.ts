import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Stock } from './types.js';

const root = resolve(process.cwd());
const csv = readFileSync(resolve(root, 'config/stocks.csv'), 'utf8');
function parse(line: string): string[] { const out: string[] = []; let cur = '', quoted = false; for (let i=0;i<line.length;i++) { const c=line[i]; if (c==='"' && line[i+1]==='"') { cur+='"'; i++; } else if (c==='"') quoted=!quoted; else if (c===',' && !quoted) { out.push(cur.trim()); cur=''; } else cur+=c; } out.push(cur.trim()); return out; }
const lines = csv.split(/\r?\n/).filter(Boolean).map(parse); const headers = lines.shift()!;
const listedStocks: Stock[] = lines.map(row => Object.fromEntries(headers.map((h,i)=>[h,row[i] ?? ''])) as Stock).filter(s => s.status === 'listed' && s.ticker && s.company && s.vertical);
const missingVertical = lines.filter(row => !row[headers.indexOf('vertical')] && row[headers.indexOf('status')] === 'listed');
if (missingVertical.length) throw new Error(`config/stocks.csv has ${missingVertical.length} listed company row(s) without a vertical.`);
const maxCompanies = Math.max(0, Number(process.env.MAX_COMPANIES || 0));
export const stocks = maxCompanies ? listedStocks.slice(0, maxCompanies) : listedStocks;
export const env = { batchSize: Math.max(1,Number(process.env.BATCH_SIZE || 40)), concurrency: Math.max(1,Number(process.env.COMPANY_CONCURRENCY || 3)), newsHours: Number(process.env.NEWS_LOOKBACK_HOURS || 30), retentionDays: Number(process.env.RETENTION_DAYS || 90), ollamaTimeout: Number(process.env.OLLAMA_TIMEOUT_MS || 60000), newsletterTimeout: Number(process.env.NEWSLETTER_TIMEOUT_MS || 600000) };
