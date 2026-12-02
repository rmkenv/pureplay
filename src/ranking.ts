import type { Source } from './types.js';
import type { PriceSummary } from './prices.js';

export function materialityScore(
  sources: Source[],
  price?: PriceSummary,
): number {
  const filings = sources.filter(
    source => source.kind === 'filing',
  ).length;

  const news = sources.filter(
    source => source.kind === 'news',
  ).length;

  const priceMove = Math.abs(
    price?.weeklyChangePct || 0,
  );

  return (
    filings * 5 +
    news * 2 +
    (priceMove >= 10
      ? 8
      : priceMove >= 5
        ? 4
        : 0)
  );
}
