import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type AgentState = {
  version: 1;
  lastRun?: string;
  lastKind?: 'daily' | 'weekly';
  seenSources: Record<string, string>;
  runs: Array<{
    date: string;
    kind: 'daily' | 'weekly';
    companies: number;
    verified: number;
  }>;
};

const emptyState = (): AgentState => ({
  version: 1,
  seenSources: {},
  runs: [],
});

export function loadAgentState(): AgentState {
  const path = resolve(process.cwd(), 'state/agent-state.json');

  if (!existsSync(path)) {
    return emptyState();
  }

  try {
    return {
      ...emptyState(),
      ...JSON.parse(readFileSync(path, 'utf8')),
    };
  } catch {
    return emptyState();
  }
}

export function updateAgentState(
  state: AgentState,
  kind: 'daily' | 'weekly',
  packets: Array<{
    sources: Array<{ url: string }>;
    confidence: string;
  }>,
  date: string,
): AgentState {
  const next: AgentState = {
    ...state,
    lastRun: new Date().toISOString(),
    lastKind: kind,
    seenSources: { ...state.seenSources },
    runs: [...state.runs],
  };

  for (const packet of packets) {
    for (const source of packet.sources) {
      if (source.url) {
        next.seenSources[source.url] = date;
      }
    }
  }

  next.runs.push({
    date,
    kind,
    companies: packets.length,
    verified: packets.filter(
      packet => packet.confidence === 'high',
    ).length,
  });

  next.runs = next.runs.slice(-90);

  return next;
}
