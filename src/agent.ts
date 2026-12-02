import { stocks, env } from './config.js';
import { summarize } from './ollama.js';
import {
  loadAgentState,
  updateAgentState,
  type AgentState,
} from './agent-state.js';
import {
  executeResearchTask,
  type ResearchTask,
} from './agent-tools.js';
import {
  verifyEvidence,
  type VerifiedPacket,
} from './verify.js';
import { materialityScore } from './ranking.js';

export function createResearchPlan(
  kind: 'daily' | 'weekly',
  state: AgentState,
): ResearchTask[] {
  return [...stocks]
    .map(stock => ({
      stock,
      kind,
      priority:
        state.runs.length === 0 ||
        !Object.keys(state.seenSources).length
          ? 'high' as const
          : 'normal' as const,
      reason:
        state.runs.length === 0
          ? 'Initial universe scan'
          : 'Check for new filings, news, and market changes',
    }))
    .sort((a, b) =>
      (a.priority === 'high' ? -1 : 1) -
      (b.priority === 'high' ? -1 : 1),
    );
}

export async function runResearchAgent(
  kind: 'daily' | 'weekly',
) {
  const date = new Date()
    .toISOString()
    .slice(0, 10);

  const state = loadAgentState();
  const plan = createResearchPlan(kind, state);
  const packets: VerifiedPacket[] = [];

  console.log(
    'Agent plan created: ' +
    plan.length +
    ' tasks',
  );

  for (
    let i = 0;
    i < plan.length;
    i += env.batchSize
  ) {
    const batch = plan.slice(
      i,
      i + env.batchSize,
    );

    for (
      let j = 0;
      j < batch.length;
      j += env.concurrency
    ) {
      const group = batch.slice(
        j,
        j + env.concurrency,
      );

      const results = await Promise.all(
        group.map(async (task, index) => {
          const evidence =
            await executeResearchTask(task);

          const verification = verifyEvidence(
            evidence.sources,
            evidence.coverage,
          );

          let text = '';

          try {
            text = await summarize(
              {
                stock: evidence.stock,
                sources: evidence.sources,
                filingCoverage: evidence.coverage,
              },
              kind,
            );
          } catch (error) {
            text =
              '**Automated summary unavailable.** ' +
              String(error) +
              '\n\nEvidence count: ' +
              evidence.sources.length;
          }

          const score = materialityScore(
            evidence.sources,
            evidence.price,
          );

          console.log(
            'Agent completed [' +
              (i + j + index + 1) +
              '/' +
              plan.length +
              '] ' +
              evidence.stock.ticker +
              ' confidence=' +
              verification.confidence +
              ' score=' +
              score,
          );

          return {
            ...evidence,
            text,
            confidence: verification.confidence,
            verification,
          };
        }),
      );

      packets.push(...results);
    }
  }

  const nextState = updateAgentState(
    state,
    kind,
    packets,
    date,
  );

  return {
    date,
    plan,
    packets,
    prices: packets.flatMap(packet =>
      packet.price ? [packet.price] : [],
    ),
    state: nextState,
  };
}
