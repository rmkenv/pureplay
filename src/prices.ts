import type { Stock } from "./types.js";

export type PriceSummary = {
  available: boolean;
  symbol: string;
  company: string;
  ticker: string;
  exchange: string;
  currency?: string;
  periodStart?: string;
  periodEnd?: string;
  startClose?: number;
  endClose?: number;
  weeklyChangePct?: number;
  weeklyHigh?: number;
  weeklyLow?: number;
  weeklyVolume?: number;
  source: string;
  error?: string;
};

type YahooChartResponse = {
  chart?: {
    result?: Array<{
      meta?: {
        currency?: string;
        symbol?: string;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
};

const YAHOO_SOURCE = "Yahoo Finance chart data";

const exchangeSuffixes: Record<string, string> = {
  LSE: ".L",
  AIM: ".L",
  STO: ".ST",
  OSE: ".OL",
  CPH: ".CO",
  HEL: ".HE",
  FRA: ".DE",
  XETRA: ".DE",
  PAR: ".PA",
  AMS: ".AS",
  BRU: ".BR",
  TYO: ".T",
  TSE: ".T",
  HKEX: ".HK",
  HKG: ".HK",
  TPEX: ".TW",
  TWSE: ".TW",
  TAIEX: ".TW",
  KRX: ".KS",
  KOSDAQ: ".KQ",
  SET: ".BK",
  ASX: ".AX",
  NZX: ".NZ",
  SGX: ".SI",
  JSE: ".JO",
  TSX: ".TO",
  CVE: ".V",
  CSE: ".CN",
  BSE: ".BO",
  NSE: ".NS",
  TASE: ".TA",
  IDX: ".JK",
  BIST: ".IS"
};

function loadSymbolMap(): Record<string, string> {
  const raw = process.env.PRICE_SYMBOL_MAP_JSON;

  if (!raw) {
    return {};
  }

  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    console.warn(
      "PRICE_SYMBOL_MAP_JSON is not valid JSON. Using exchange suffixes."
    );

    return {};
  }
}

function normalizeTicker(ticker: string): string {
  return ticker
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-")
    .replace("/", "-");
}

function getMapKeys(stock: Stock): string[] {
  return [
    `${stock.exchange}:${stock.ticker}`,
    `${stock.country}:${stock.ticker}`,
    stock.ticker,
    stock.company
  ];
}

function getYahooSymbol(stock: Stock): string {
  const symbolMap = loadSymbolMap();

  for (const key of getMapKeys(stock)) {
    if (symbolMap[key]) {
      return symbolMap[key];
    }
  }

  const ticker = normalizeTicker(stock.ticker);
  const suffix = exchangeSuffixes[stock.exchange.toUpperCase()] || "";

  return `${ticker}${suffix}`;
}

async function fetchChart(
  symbol: string
): Promise<YahooChartResponse> {
  const encodedSymbol = encodeURIComponent(symbol);

  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/` +
    `${encodedSymbol}?range=1mo&interval=1d&includePrePost=false`;

  let lastError = "Unknown Yahoo Finance error.";

  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      15000
    );

    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "PurePlayMarketBriefing/1.0"
        },
        signal: controller.signal
      });

      if (!response.ok) {
        lastError = `Yahoo Finance returned HTTP ${response.status}`;

        if (![408, 429, 500, 502, 503, 504].includes(response.status)) {
          break;
        }
      } else {
        return (await response.json()) as YahooChartResponse;
      }
    } catch (error) {
      lastError =
        error instanceof Error
          ? error.message
          : String(error);
    } finally {
      clearTimeout(timeout);
    }

    await new Promise((resolve) =>
      setTimeout(resolve, attempt * 1000)
    );
  }

  throw new Error(lastError);
}

function round(value: number, decimals = 2): number {
  const multiplier = 10 ** decimals;
  return Math.round(value * multiplier) / multiplier;
}

function emptyResult(
  stock: Stock,
  symbol: string,
  error: string
): PriceSummary {
  return {
    available: false,
    symbol,
    company: stock.company,
    ticker: stock.ticker,
    exchange: stock.exchange,
    source: YAHOO_SOURCE,
    error
  };
}

export async function getPriceSummary(
  stock: Stock
): Promise<PriceSummary> {
  const symbol = getYahooSymbol(stock);

  try {
    const data = await fetchChart(symbol);
    const result = data.chart?.result?.[0];

    if (!result) {
      return emptyResult(
        stock,
        symbol,
        "No Yahoo Finance price data was returned."
      );
    }

    const timestamps = result.timestamp || [];
    const quote = result.indicators?.quote?.[0];

    if (!quote || !timestamps.length) {
      return emptyResult(
        stock,
        symbol,
        "Price history was unavailable."
      );
    }

    const rows = timestamps
      .map((timestamp, index) => ({
        timestamp,
        close: quote.close?.[index] ?? null,
        high: quote.high?.[index] ?? null,
        low: quote.low?.[index] ?? null,
        volume: quote.volume?.[index] ?? null
      }))
      .filter(
        (row) =>
          row.close !== null &&
          Number.isFinite(row.close)
      );

    if (rows.length < 2) {
      return emptyResult(
        stock,
        symbol,
        "Fewer than two valid closing prices were returned."
      );
    }

    const weekAgo =
      Math.floor(Date.now() / 1000) -
      7 * 24 * 60 * 60;

    let weeklyRows = rows.filter(
      (row) => row.timestamp >= weekAgo
    );

    // If the current week has only one trading day, use
    // the most recent available trading observations.
    if (weeklyRows.length < 2) {
      weeklyRows = rows.slice(-6);
    }

    if (weeklyRows.length < 2) {
      return emptyResult(
        stock,
        symbol,
        "Not enough weekly observations were returned."
      );
    }

    const first = weeklyRows[0];
    const last = weeklyRows[weeklyRows.length - 1];

    const closes = weeklyRows
      .map((row) => row.close)
      .filter((value): value is number => value !== null);

    const highs = weeklyRows
      .map((row) => row.high)
      .filter((value): value is number => value !== null);

    const lows = weeklyRows
      .map((row) => row.low)
      .filter((value): value is number => value !== null);

    const volumes = weeklyRows
      .map((row) => row.volume)
      .filter((value): value is number => value !== null);

    const startClose = first.close as number;
    const endClose = last.close as number;

    const weeklyChangePct =
      startClose === 0
        ? undefined
        : ((endClose - startClose) / startClose) * 100;

    return {
      available: true,
      symbol: result.meta?.symbol || symbol,
      company: stock.company,
      ticker: stock.ticker,
      exchange: stock.exchange,
      currency: result.meta?.currency,
      periodStart: new Date(
        first.timestamp * 1000
      ).toISOString(),
      periodEnd: new Date(
        last.timestamp * 1000
      ).toISOString(),
      startClose: round(startClose),
      endClose: round(endClose),
      weeklyChangePct:
        weeklyChangePct === undefined
          ? undefined
          : round(weeklyChangePct),
      weeklyHigh: highs.length
        ? round(Math.max(...highs))
        : undefined,
      weeklyLow: lows.length
        ? round(Math.min(...lows))
        : undefined,
      weeklyVolume: volumes.length
        ? Math.round(
            volumes.reduce((sum, value) => sum + value, 0)
          )
        : undefined,
      source: YAHOO_SOURCE
    };
  } catch (error) {
    return emptyResult(
      stock,
      symbol,
      error instanceof Error
        ? error.message
        : String(error)
    );
  }
}

export async function getPriceSummaries(
  stocks: Stock[],
  concurrency = 3
): Promise<PriceSummary[]> {
  const results: PriceSummary[] = [];

  for (let i = 0; i < stocks.length; i += concurrency) {
    const group = stocks.slice(i, i + concurrency);

    const groupResults = await Promise.all(
      group.map((stock) => getPriceSummary(stock))
    );

    results.push(...groupResults);
  }

  return results;
}
