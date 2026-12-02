# PurePlay Market Briefing Agent

This repository generates evidence-linked daily and weekly Markdown briefings for the listed companies in `config/stocks.csv`. GitHub Actions performs the long-running scan and commits the results. Vercel is a read-only dashboard that displays the latest files.

## Architecture

- `config/stocks.csv`: 339-row universe with 222 listed companies.
- SEC EDGAR: recent filings for matched U.S. issuers.
- Google News RSS: recent news links.
- `config/filing-feeds.json`: optional authoritative non-U.S. filing feeds.
- Ollama: evidence-constrained summaries and newsletter drafting with optional API-key authentication.
- Agent loop: plans a task per company, collects filings/news/prices, verifies source coverage, ranks materiality, remembers source history, and publishes reviewable Markdown.
- GitHub Actions: daily and weekly schedules.
- GitHub: Markdown storage and 90-day retention.
- Vercel: read-only display at the root URL; it does not trigger jobs.

## Required GitHub secrets

Add these under repository Settings → Secrets and variables → Actions:

```text
GITHUB_TOKEN            Built-in Actions token; grant workflow Contents write permission
OLLAMA_BASE_URL         https://ollama.com for Ollama Cloud
OLLAMA_API_KEY          Ollama API key for cloud inference
OLLAMA_MODEL            Model available to the Ollama account
SEC_USER_AGENT          PurePlayMarketBriefing/1.0 your-email@example.com
```

For a local or private Ollama server, use its reachable HTTPS URL. GitHub Actions cannot reach `localhost` on your computer.

## Optional GitHub variable

Create an Actions variable named `MAX_COMPANIES`.

- Set it to `5` for a smoke test.
- Remove it or set it to `0` for the full 222-company scan.

The runner also prints progress for every company and uses a 60-second Ollama timeout so failed endpoints do not stall the entire job for hours.

## Vercel

Import the repository into Vercel. No Vercel cron variables are required. The root page reads the newest Markdown file from the public GitHub repository and displays it.

```text
https://pureplay-roan.vercel.app/
```

## Manual operation

Use GitHub → Actions → Generate daily briefing or Generate weekly briefing → Run workflow.

For local checks:

```bash
npm install
npm run typecheck
MAX_COMPANIES=5 npm run run:daily
```

The generated files are stored as:

```text
output/daily/YYYY-MM-DD.md
output/weekly/YYYY-MM-DD.md
output/newsletter/YYYY-MM-DD.md
state/agent-state.json
```

This is a research and editorial aid, not investment advice. Review the weekly file before publishing.
