import type { Source, Stock } from "./types.js";
import type { PriceSummary } from "./prices.js";
import { env } from "./config.js";

export type NewsletterPacket = {
  stock: Stock;
  text: string;
  sources: Source[];
  coverage: string;
};

function score(packet: NewsletterPacket): number {
  const filings = packet.sources.filter(
    (source) => source.kind === "filing"
  ).length;

  const news = packet.sources.filter(
    (source) => source.kind === "news"
  ).length;

  return filings * 5 + news * 2 + Math.min(packet.text.length / 500, 5);
}

function formatEvidence(packet: NewsletterPacket): string {
  const sources = packet.sources
    .slice(0, 6)
    .map(
      (source, index) =>
        `[${index + 1}] ${source.kind.toUpperCase()} | ` +
        `${source.title} | ` +
        `${source.publishedAt || "undated"} | ` +
        `${source.url}`
    )
    .join("\n");

  return `
COMPANY: ${packet.stock.company}
TICKER: ${packet.stock.ticker}
VERTICAL: ${packet.stock.vertical}
EXCHANGE: ${packet.stock.exchange}
COUNTRY: ${packet.stock.country}

COMPANY SUMMARY:
${packet.text}

SOURCE EVIDENCE:
${sources || "No source evidence retrieved."}
`;
}

function formatPriceEvidence(
  prices: PriceSummary[]
): string {
  const available = prices
    .filter((price) => price.available)
    .sort(
      (a, b) =>
        Math.abs(b.weeklyChangePct || 0) -
        Math.abs(a.weeklyChangePct || 0)
    )
    .slice(0, 30);

  if (!available.length) {
    return "No weekly price data was available.";
  }

  return available
    .map(
      (price) =>
        `${price.company} (${price.ticker}) | ` +
        `Vertical: ${price.exchange} | ` +
        `Weekly change: ${price.weeklyChangePct ?? "N/A"}% | ` +
        `Start close: ${price.startClose ?? "N/A"} | ` +
        `End close: ${price.endClose ?? "N/A"} | ` +
        `Weekly high: ${price.weeklyHigh ?? "N/A"} | ` +
        `Weekly low: ${price.weeklyLow ?? "N/A"} | ` +
        `Volume: ${price.weeklyVolume ?? "N/A"}`
    )
    .join("\n");
}

export async function buildNewsletter(
  packets: NewsletterPacket[],
  prices: PriceSummary[],
  date: string
): Promise<string> {
  const base = process.env.OLLAMA_BASE_URL?.replace(
    /\/$/,
    ""
  );

  if (!base) {
    throw new Error(
      "OLLAMA_BASE_URL is not configured"
    );
  }

  const candidates = [...packets]
    .sort((a, b) => score(b) - score(a))
    .slice(0, 40);

  const companyEvidence = candidates
    .map(formatEvidence)
    .join("\n---\n");

  const priceEvidence = formatPriceEvidence(prices);

  const prompt = `You are the senior editor of a weekly public-markets newsletter.

Using only the evidence provided below, create a concise,
publication-ready weekly newsletter for the PurePlay company universe.

Do not include every company. Select only the most meaningful developments.

Prioritize:
- Material regulatory filings
- Major contracts, partnerships, acquisitions, or funding
- Product launches
- Important company announcements
- Developments affecting an entire vertical
- Companies with multiple credible sources
- Significant weekly price movements

Do not invent facts, prices, causes, outcomes, or future events.
Do not make investment recommendations.
Do not imply that price movement proves causation.
If evidence is weak, say so.

Use exactly these sections:

## Executive Summary

Write 3–5 concise bullets.

## Market Performance This Week

Summarize the largest weekly gainers and decliners.
Mention closing price and weekly percentage change when available.
Discuss price and news relationships cautiously.
State when price data is unavailable.

## Biggest Developments

Select the 5–8 most important developments.

For each include:
- Company and ticker
- Vertical
- What happened
- Why it matters
- What to watch
- A source link

## Vertical Watch

Group meaningful developments by vertical.

## Companies to Watch Next Week

List 5–10 companies and explain why each deserves monitoring.

## Regulatory Filing Activity

Summarize the most important filing activity.
Mention when coverage is limited.

## Methodology and Disclaimer

State that this is an automated research aid based on public filings,
company announcements, market data, and news sources.
It is not investment advice.

Target length: 1,500–2,500 words.

COMPANY EVIDENCE:
${companyEvidence}

WEEKLY PRICE EVIDENCE:
${priceEvidence}`;

  const controller = new AbortController();

  const timer = setTimeout(
    () => controller.abort(),
    env.ollamaTimeout
  );

  try {
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };

    if (process.env.OLLAMA_API_KEY) {
      headers.Authorization =
        `Bearer ${process.env.OLLAMA_API_KEY}`;
    }

    const response = await fetch(
      `${base}/api/generate`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          model:
            process.env.OLLAMA_MODEL ||
            "qwen2.5:14b",
          prompt,
          stream: false,
          options: {
            temperature: 0.2,
          },
        }),
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      throw new Error(
        `Ollama ${response.status}: ` +
          `${await response.text()}`
      );
    }

    const result = (await response.json()) as {
      response?: string;
    };

    const body = result.response?.trim();

    if (!body) {
      throw new Error(
        "Ollama returned an empty newsletter."
      );
    }

    return `# PurePlay Weekly Newsletter — ${date}

_Generated ${new Date().toISOString()}. Research aid only; not investment advice._

${body}
`;
  } finally {
    clearTimeout(timer);
  }
}
