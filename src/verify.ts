import type { Source, Stock } from './types.js';
import type { PriceSummary } from './prices.js';

export type Verification = {
  confidence: 'high' | 'medium' | 'low';
  sourceCount: number;
  duplicateSources: number;
  notes: string[];
};

export type VerifiedPacket = {
  stock: Stock;
  text: string;
  sources: Source[];
  coverage: string;
  price?: PriceSummary;
  confidence: Verification['confidence'];
  verification: Verification;
};

export function verifyEvidence(
  sources: Source[],
  coverage: string,
): Verification {
  const urls = sources
    .map(source => source.url)
    .filter(Boolean);

  const unique = new Set(urls);
  const notes: string[] = [];

  if (!sources.length) {
    notes.push('No evidence was retrieved.');
  }

  const lowerCoverage = coverage.toLowerCase();

  if (
    lowerCoverage.includes('failed') ||
    lowerCoverage.includes('no automatic')
  ) {
    notes.push(coverage);
  }

  const hasFiling = sources.some(
    source => source.kind === 'filing',
  );

  const hasNews = sources.some(
    source => source.kind === 'news',
  );

  let confidence: Verification['confidence'];

  if (sources.length === 0) {
    confidence = 'low';
  } else if (hasFiling && hasNews) {
    confidence = 'high';
  } else if (sources.length >= 2) {
    confidence = 'medium';
  } else {
    confidence = 'low';
  }

  return {
    confidence,
    sourceCount: sources.length,
    duplicateSources: urls.length - unique.size,
    notes,
  };
}
