import type { Source, Stock } from './types.js';
import type { PriceSummary } from './prices.js';

export type Verification = { confidence: 'high' | 'medium' | 'low'; sourceCount: number; duplicateSources: number; notes: string[] };
export type VerifiedPacket = { stock: Stock; text: string; sources: Source[]; coverage: string; price?: PriceSummary; confidence: Verification['confidence']; verification: Verification };

export function verifyEvidence(sources: Source[], coverage: string): Verification {
  const urls = sources.map(source => source.url).filter(Boolean);
  const unique = new Set(urls);
  const notes: string[] = [];
  if (!sources.length) notes.push('No evidence was retrieved.');
  if (coverage.toLowerCase().includes('failed') || coverage.toLowerCase().includes('no automatic')) notes.push(coverage);
  const hasFiling = sources.some(source => source.kind === 'filing');
  const hasNews = sources.some(source => source.kind === 'news');
  const confidence = sources.length === 0 ? 'low' : hasFiling && hasNews ? 'high' : sources.length >= 2 ? 'medium' : 'low';
  return { confidence, sourceCount: sources.length, duplicateSources: urls.length - unique.size, notes };
}
