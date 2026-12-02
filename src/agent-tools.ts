import { filings, news, companyFeed } from './sources.js';
import { getPriceSummary } from './prices.js';
import type { Stock, Source } from './types.js';
import type { PriceSummary } from './prices.js';

export type ResearchTask = {
  stock: Stock;
  kind: 'daily' | 'weekly';
  priority: 'high' | 'normal';
  reason: string;
};

export type CollectedEvidence = {
  stock: Stock;
  sources: Source[];
  coverage: string;
  price?: PriceSummary;
};

export async function executeResearchTask(
  task: ResearchTask,
): Promise<CollectedEvidence> {
  const results = await Promise.allSettled([
    filings(task.stock),

    news(
      task.stock,
      task.kind === 'weekly' ? 192 : 30,
    ),

    companyFeed(task.stock),

    task.kind === 'weekly'
      ? getPriceSummary(task.stock)
      : Promise.resolve(undefined),
  ]);

  const sources: Source[] = [];
  let coverage = '';

  if (results[0].status === 'fulfilled') {
    coverage = results[0].value.coverage;
    sources.push(...results[0].value.items);
  } else {
    coverage =
      'Filing collection failed: ' +
      String(results[0].reason);
  }

  if (results[1].status === 'fulfilled') {
    sources.push(...results[1].value);
  } else {
    coverage +=
      ' News collection failed: ' +
      String(results[1].reason);
  }

  if (results[2].status === 'fulfilled') {
    sources.push(...results[2].value);
  }

  const price =
    results[3].status === 'fulfilled'
      ? results[3].value
      : undefined;

  return {
    stock: task.stock,
    sources,
    coverage,
    price,
  };
}
