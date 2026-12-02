# PurePlay Market Briefing Agent

This repository creates evidence-linked daily and weekly Markdown briefings for the listed companies in `config/stocks.csv`. Vercel provides the reliable cron trigger, GitHub Actions provides a long-running worker, GitHub stores the Markdown, and Ollama performs the synthesis.

## What it does

- Reads the provided 339-row stock universe and processes currently `listed` companies.
- Retrieves recent SEC EDGAR filings when the company can be matched to the SEC ticker map.
- Retrieves recent news through Google News RSS, preserving article links.
- Supports exchange- or country-specific RSS/Atom filing feeds through `config/filing-feeds.json`.
- Sends only the collected evidence to Ollama and asks for a restrained, source-linked briefing.
- Commits `output/daily/YYYY-MM-DD.md` every day and `output/weekly/YYYY-MM-DD.md` every Monday.
- Deletes briefing files older than 90 days after each successful run.
- Uses bounded concurrency and per-company fallbacks so one bad website, feed, or model response does not cancel the entire run.

The system does not claim universal regulatory coverage for every exchange. For non-U.S. issuers, add an authoritative exchange, regulator, or company IR filing feed to `config/filing-feeds.json`; the briefing will state when coverage is missing or failed.

## Deploy to GitHub and Vercel

1. Create a GitHub repository and upload the contents of this folder.
2. In the repository, create an Actions secret named `BRIEFING_GITHUB_TOKEN` with `Contents: Read and write` permission. This is used by the worker to commit output.
3. Add `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `SEC_USER_AGENT`, and optional `OLLAMA_TIMEOUT_MS` as GitHub Actions secrets. The Ollama endpoint must be reachable from GitHub-hosted runners.
4. Import that repository into Vercel. The included `vercel.json` registers daily and weekly cron jobs that dispatch the GitHub workflow.
5. In Vercel project settings, add `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, `GITHUB_WORKFLOW_FILE`, and `CRON_SECRET`. The Vercel token needs GitHub Actions: Read and write permission so it can dispatch the workflow.
6. Deploy, then test `GET /api/health` and manually invoke `/api/dispatch/daily` with `Authorization: Bearer <CRON_SECRET>`.

## Ollama recommendation

Use a model with a sufficiently large context window because the universe is broad. The default is `qwen2.5:14b`, but the worker should use the model available on your Ollama host. Keep temperature low; the prompt is deliberately evidence-first and prohibits invented facts. A local laptop's `localhost` Ollama URL cannot be reached by GitHub Actions or Vercel; use a secured remote Ollama host or a private network gateway. Set `SEC_USER_AGENT` to an identifiable value containing a monitored email address; SEC may reject generic clients.

## Filing-feed configuration

`config/filing-feeds.json` accepts RSS or Atom feed URLs. `{ticker}` is replaced with the company ticker. Example:

```json
[
  { "exchange": "LSE", "url": "https://example.com/filings/{ticker}.xml", "name": "Exchange announcements" },
  { "country": "CA", "url": "https://example.com/issuer/{ticker}/rss", "name": "Canadian regulator feed" }
]
```

Use only feeds that are authoritative or clearly attributable. A configured feed matching a company takes precedence over SEC retrieval.

## Local checks

```bash
npm install
npm run typecheck
npm run dev
```

For local generation, export the variables in `.env` and run `npm run run:daily` or `npm run run:weekly`. The local process still commits to GitHub, so use a test repository first.

## Operating cautions

This is a research and editorial aid, not investment advice. News RSS results can be duplicated or incomplete, and an article is not treated as verified fact merely because it appears in a feed. Review the weekly Markdown before publishing the newsletter.
