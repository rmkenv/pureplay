import { env } from './config.js';
import { runResearchAgent } from './agent.js';
import { buildNewsletter } from './newsletter.js';
import { put, list, remove } from './github.js';
import type { VerifiedPacket } from './verify.js';

const esc = (value: string) =>
  String(value ?? '').replaceAll('|', '\\|');

function renderPacket(packet: VerifiedPacket): string {
  const evidence = packet.sources.length
    ? packet.sources
        .map(
          (source, index) =>
            `${index + 1}. [${esc(source.title)}](${source.url}) — ${source.source}${
              source.publishedAt
                ? ` (${source.publishedAt})`
                : ''
            }`,
        )
        .join('\n')
    : 'No sources were retrieved.';

  const verification = packet.verification.notes.length
    ? packet.verification.notes.join(' ')
    : 'Evidence was cross-checked across the retrieved source set.';

  const price = packet.price?.available
    ? `\n\n**Weekly price:** ${
        packet.price.weeklyChangePct ?? 'N/A'
      }% (${packet.price.startClose ?? 'N/A'} → ${
        packet.price.endClose ?? 'N/A'
      } ${packet.price.currency ?? ''})`
    : '';

  return `## ${packet.stock.company} (${packet.stock.ticker})
**Vertical:** ${esc(packet.stock.vertical)}  
**Exchange/country:** ${esc(packet.stock.exchange)} / ${esc(packet.stock.country)}  
**Evidence confidence:** ${packet.confidence}${price}

${packet.text}

**Coverage note:** ${packet.coverage}

**Verification note:** ${verification}

### Evidence
${evidence}
`;
}

async function prune(
  kind: 'daily' | 'weekly' | 'newsletter',
) {
  const cutoff =
    Date.now() - env.retentionDays * 86400000;

  for (const file of await list(`output/${kind}`)) {
    const match = file.name.match(
      /(\d{4}-\d{2}-\d{2})\.md$/,
    );

    if (
      !match ||
      Date.parse(`${match[1]}T00:00:00Z`) >= cutoff
    ) {
      continue;
    }

    try {
      const response = await fetch(
        `https://api.github.com/repos/${process.env.GITHUB_OWNER}/${process.env.GITHUB_REPO}/contents/${file.path}`,
        {
          headers: {
            Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
            'X-GitHub-Api-Version': '2022-11-28',
          },
        },
      );

      if (!response.ok) {
        continue;
      }

      const metadata =
        (await response.json()) as { sha?: string };

      if (metadata.sha) {
        await remove(file.path, metadata.sha);
      }
    } catch (error) {
      console.error(
        `Retention failed for ${file.path}`,
        error,
      );
    }
  }
}

export async function run(
  kind: 'daily' | 'weekly',
) {
  const result = await runResearchAgent(kind);

  const title =
    kind === 'weekly'
      ? '# PurePlay Weekly Market Briefing'
      : '# PurePlay Daily Market Briefing';

  const highConfidence = result.packets.filter(
    packet => packet.confidence === 'high',
  ).length;

  const markdown = `${title} — ${result.date}

_Generated ${new Date().toISOString()}. Research aid only; not investment advice._

_Agent plan: ${result.plan.length} research tasks. Verified high-confidence packets: ${highConfidence}._

${result.packets.map(renderPacket).join('\n---\n\n')}`;

  const path = `output/${kind}/${result.date}.md`;

  await put(
    path,
    markdown,
    `docs: add ${kind} briefing for ${result.date}`,
  );

  if (kind === 'weekly') {
    const newsletter = await buildNewsletter(
      result.packets,
      result.prices,
      result.date,
    );

    await put(
      `output/newsletter/${result.date}.md`,
      newsletter,
      `docs: add newsletter draft for ${result.date}`,
    );

    await prune('newsletter');
  }

  await put(
    'state/agent-state.json',
    JSON.stringify(result.state, null, 2) + '\n',
    'chore: update research agent state',
  );

  await prune(kind);

  console.log(
    `Saved ${path}; ${result.packets.length} companies; ${result.prices.length} price summaries`,
  );

  return {
    kind,
    date: result.date,
    path,
    companies: result.packets.length,
  };
}

if (process.argv[1]?.endsWith('runner.ts')) {
  run(
    process.argv[2] === 'weekly'
      ? 'weekly'
      : 'daily',
  )
    .then(console.log)
    .catch(error => {
      console.error(error);
      process.exit(1);
    });
}
