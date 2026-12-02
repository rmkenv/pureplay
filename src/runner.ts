import { stocks, env } from "./config.js";
import {
  filings,
  news,
  companyFeed,
} from "./sources.js";
import { summarize } from "./ollama.js";
import { buildNewsletter } from "./newsletter.js";
import {
  getPriceSummaries,
} from "./prices.js";
import { put, list, remove } from "./github.js";
import type { Stock, Source } from "./types.js";
import type { PriceSummary } from "./prices.js";

const iso = () =>
  new Date().toISOString().slice(0, 10);

const escapeMarkdown = (value: string) =>
  value.replaceAll("|", "\\|");

async function processCompany(
  stock: Stock,
  kind: "daily" | "weekly",
  position: number,
  total: number
) {
  console.log(
    `[${position}/${total}] Starting ` +
      `${stock.company} (${stock.ticker})`
  );

  let coverage = "";
  let sources: Source[] = [];

  const results = await Promise.allSettled([
    filings(stock),
    news(
      stock,
      kind === "weekly"
        ? 192
        : env.newsHours
    ),
    companyFeed(stock),
  ]);

  if (results[0].status === "fulfilled") {
    coverage = results[0].value.coverage;
    sources.push(...results[0].value.items);
  } else {
    coverage =
      "Filing collection failed: " +
      String(results[0].reason);
  }

  if (results[1].status === "fulfilled") {
    sources.push(...results[1].value);
  } else {
    coverage +=
      " News collection failed: " +
      String(results[1].reason);
  }

  if (results[2].status === "fulfilled") {
    sources.push(...results[2].value);
  }

  let text = "";

  try {
    text = await summarize(
      {
        stock,
        sources,
        filingCoverage: coverage,
      },
      kind
    );
  } catch (error) {
    text =
      "**Automated summary unavailable.** " +
      String(error) +
      "\n\nCollected evidence: " +
      sources.length +
      " source(s).";
  }

  console.log(
    `[${position}/${total}] Completed ` +
      `${stock.ticker} — ${sources.length} sources`
  );

  return {
    stock,
    text,
    sources,
    coverage,
  };
}

export async function run(
  kind: "daily" | "weekly"
) {
  const date = iso();
  const total = stocks.length;

  const packets: Awaited<
    ReturnType<typeof processCompany>
  >[] = [];

  let completed = 0;

  console.log(
    `Starting ${kind} briefing for ${total} companies; ` +
      `concurrency=${env.concurrency}`
  );

  for (
    let i = 0;
    i < stocks.length;
    i += env.batchSize
  ) {
    const batch = stocks.slice(
      i,
      i + env.batchSize
    );

    for (
      let j = 0;
      j < batch.length;
      j += env.concurrency
    ) {
      const group = batch.slice(
        j,
        j + env.concurrency
      );

      const results = await Promise.all(
        group.map((stock, index) =>
          processCompany(
            stock,
            kind,
            i + j + index + 1,
            total
          )
        )
      );

      packets.push(...results);
      completed += results.length;

      console.log(
        `Progress: ${completed}/${total} ` +
          `companies completed`
      );
    }
  }

  let prices: PriceSummary[] = [];

  if (kind === "weekly") {
    console.log(
      "Collecting weekly price data..."
    );

    prices = await getPriceSummaries(
      stocks,
      env.concurrency
    );

    console.log(
      `Collected price data for ` +
        `${prices.filter((p) => p.available).length}/` +
        `${prices.length} companies`
    );
  }

  const title =
    kind === "weekly"
      ? `# PurePlay Weekly Market Briefing — ${date}`
      : `# PurePlay Daily Market Briefing — ${date}`;

  const sections = packets
    .map((packet) => {
      const evidence = packet.sources.length
        ? packet.sources
            .map(
              (source, index) =>
                `${index + 1}. [` +
                `${escapeMarkdown(source.title)}]` +
                `(${source.url}) — ${source.source}` +
                `${
                  source.publishedAt
                    ? ` (${source.publishedAt})`
                    : ""
                }`
            )
            .join("\n")
        : "No sources were retrieved.";

      return `## ${packet.stock.company} (${packet.stock.ticker})

**Vertical:** ${escapeMarkdown(packet.stock.vertical)}  
**Exchange/country:** ${packet.stock.exchange} / ${packet.stock.country}

${packet.text}

**Automated coverage note:** ${packet.coverage}

### Evidence

${evidence}
`;
    })
    .join("\n---\n\n");

  const markdown = `${title}

_Generated ${new Date().toISOString()}. Research aid only; not investment advice._

${sections}`;

  const briefingPath =
    `output/${kind}/${date}.md`;

  await put(
    briefingPath,
    markdown,
    `docs: add ${kind} briefing for ${date}`
  );

  console.log(`Saved ${briefingPath}`);

  let newsletterPath: string | undefined;

  if (kind === "weekly") {
    try {
      const newsletter =
        await buildNewsletter(
          packets,
          prices,
          date
        );

      newsletterPath =
        `output/newsletter/${date}.md`;

      await put(
        newsletterPath,
        newsletter,
        `docs: add newsletter draft for ${date}`
      );

      console.log(
        `Saved ${newsletterPath}`
      );
    } catch (error) {
      console.error(
        "Newsletter generation failed:",
        error
      );
    }
  }

  await prune("daily");
  await prune("weekly");
  await prune("newsletter");

  return {
    kind,
    date,
    path: briefingPath,
    newsletterPath,
    companies: packets.length,
  };
}

async function prune(
  folder: "daily" | "weekly" | "newsletter"
) {
  const cutoff =
    Date.now() -
    env.retentionDays * 86400000;

  const files = await list(
    `output/${folder}`
  );

  for (const file of files) {
    const match = file.name.match(
      /(\d{4}-\d{2}-\d{2})\.md$/
    );

    if (!match) continue;

    const fileDate = Date.parse(
      `${match[1]}T00:00:00Z`
    );

    if (fileDate >= cutoff) continue;

    try {
      const response = await fetch(
        `https://api.github.com/repos/` +
          `${process.env.GITHUB_OWNER}/` +
          `${process.env.GITHUB_REPO}/contents/` +
          `${file.path}`,
        {
          headers: {
            Authorization:
              `Bearer ${process.env.GITHUB_TOKEN}`,
            "X-GitHub-Api-Version":
              "2022-11-28",
          },
        }
      );

      if (!response.ok) {
        throw new Error(
          `GitHub request failed: ${response.status}`
        );
      }

      const metadata =
        (await response.json()) as {
          sha: string;
        };

      await remove(file.path, metadata.sha);
    } catch (error) {
      console.error(
        `Retention failed for ${file.path}:`,
        error
      );
    }
  }
}

if (process.argv[1]?.endsWith("runner.ts")) {
  const kind =
    process.argv[2] === "weekly"
      ? "weekly"
      : "daily";

  run(kind)
    .then((result) =>
      console.log("Run complete:", result)
    )
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
