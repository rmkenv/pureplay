async function one(
  stock: Stock,
  kind: "daily" | "weekly",
  position: number,
  total: number
) {
  console.log(
    `[${position}/${total}] Starting ${stock.company} (${stock.ticker})`
  );

  let coverage = "";
  let sources: Source[] = [];

  const results = await Promise.allSettled([
    filings(stock),
    news(stock, kind === "weekly" ? 24 * 8 : env.newsHours),
    companyFeed(stock),
  ]);

  const filingResult =
    results[0].status === "fulfilled" ? results[0].value : null;

  if (filingResult) {
    coverage = filingResult.coverage;
    sources.push(...filingResult.items);
  } else {
    coverage =
      "Filing collection failed: " +
      (results[0].reason instanceof Error
        ? results[0].reason.message
        : String(results[0].reason));
  }

  if (results[1].status === "fulfilled") {
    sources.push(...results[1].value);
  } else {
    coverage +=
      " News collection failed: " +
      (results[1].reason instanceof Error
        ? results[1].reason.message
        : String(results[1].reason));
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
      (error instanceof Error ? error.message : String(error)) +
      "\n\nCollected evidence: " +
      sources.length +
      " source(s).";
  }

  console.log(
    `[${position}/${total}] Completed ${stock.ticker} — ${sources.length} sources`
  );

  return {
    stock,
    text,
    sources,
    coverage,
  };
}

export async function run(kind: "daily" | "weekly") {
  const date = iso();
  const packets: Awaited<ReturnType<typeof one>>[] = [];
  const total = stocks.length;
  let completed = 0;

  for (let i = 0; i < stocks.length; i += env.batchSize) {
    const batch = stocks.slice(i, i + env.batchSize);

    for (let j = 0; j < batch.length; j += env.concurrency) {
      const group = batch.slice(j, j + env.concurrency);

      const results = await Promise.all(
        group.map((stock, index) =>
          one(stock, kind, i + j + index + 1, total)
        )
      );

      packets.push(...results);
      completed += results.length;

      console.log(`Progress: ${completed}/${total} companies completed`);
    }
  }

  const title =
    kind === "weekly"
      ? `# PurePlay Weekly Market Briefing — ${date}`
      : `# PurePlay Daily Market Briefing — ${date}`;

  const sections = packets
    .map(
      (p) => `## ${p.stock.company} (${p.stock.ticker})
**Vertical:** ${esc(p.stock.vertical)}  
**Exchange/country:** ${p.stock.exchange} / ${p.stock.country}

${p.text}

**Automated coverage note:** ${p.coverage}

### Evidence
${
  p.sources.length
    ? p.sources
        .map(
          (s, i) =>
            `${i + 1}. [${esc(s.title)}](${s.url}) — ${s.source}${
              s.publishedAt ? ` (${s.publishedAt})` : ""
            }`
        )
        .join("\n")
    : "No sources were retrieved."
}
`
    )
    .join("\n---\n\n");

  const markdown = `${title}

_Generated ${new Date().toISOString()}. Research aid only; not investment advice._

${sections}`;

  const path = `output/${kind}/${date}.md`;

  await put(path, markdown, `docs: add ${kind} briefing for ${date}`);
  await prune(kind);

  return {
    kind,
    date,
    path,
    companies: packets.length,
  };
}
