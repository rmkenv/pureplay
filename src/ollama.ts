import type { CompanyPacket } from "./types.js";
import { env } from "./config.js";

export async function summarize(
  packet: CompanyPacket,
  kind: "daily" | "weekly"
): Promise<string> {
  const base = process.env.OLLAMA_BASE_URL?.replace(/\/$/, "");

  if (!base) {
    throw new Error("OLLAMA_BASE_URL is not configured");
  }

  const prompt = `You are an evidence-first public markets research editor.
Write a concise ${kind} briefing for this company.

Do not invent facts, prices, outcomes, or causal claims.
Distinguish filings from news.
If sources are weak or missing, say so.

Include:
- What happened
- Why it may matter to the vertical
- Risks or questions
- Source links

Company: ${packet.stock.company} (${packet.stock.ticker})
Exchange: ${packet.stock.exchange}
Country: ${packet.stock.country}
Vertical: ${packet.stock.vertical}
Filing coverage: ${packet.filingCoverage}

Evidence:
${packet.sources
  .map(
    (s, i) =>
      `[${i + 1}] ${s.kind.toUpperCase()} ${s.title} | ${
        s.publishedAt || "undated"
      } | ${s.url}\n${s.snippet || ""}`
  )
  .join("\n")}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.ollamaTimeout);

  try {
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };

    if (process.env.OLLAMA_API_KEY) {
      headers.Authorization = `Bearer ${process.env.OLLAMA_API_KEY}`;
    }

    const response = await fetch(`${base}/api/generate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: process.env.OLLAMA_MODEL || "qwen2.5:14b",
        prompt,
        stream: false,
        options: {
          temperature: 0.1,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(
        `Ollama ${response.status}: ${await response.text()}`
      );
    }

    const result = (await response.json()) as {
      response?: string;
    };

    return result.response?.trim() || "No model response.";
  } finally {
    clearTimeout(timer);
  }
}
