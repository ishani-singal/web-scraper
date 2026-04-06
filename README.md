# @ishani-singal/web-scraper

Shared web-scraping toolkit used across projects. Bundles three independent tools:

| Tool | Module | Env var to activate |
|---|---|---|
| Puppeteer/Chromium headless scraper | `@ishani-singal/web-scraper/puppeteer` | `PLAYWRIGHT_ENABLED=true` |
| Scrapy Flask microservice client | `@ishani-singal/web-scraper/scrapy` | `SCRAPY_SERVICE_URL=http://...` |
| Gemini Google Search grounding | `@ishani-singal/web-scraper/grounding` | `GEMINI_API_KEY=...` |

## Installation

Add to `.npmrc` in the consuming project:
```
@ishani-singal:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NPM_TOKEN}
```

Then install:
```bash
npm install @ishani-singal/web-scraper
```

Install the peer deps you need:
```bash
npm install puppeteer-core @sparticuz/chromium   # for Puppeteer tier
npm install @google/generative-ai                # for Gemini grounding
```

## Usage

### Puppeteer scraper
```js
const { scrapePageHtml, scrapeLocations, closeBrowser } = require('@ishani-singal/web-scraper/puppeteer');

// Full page HTML (JS-rendered)
const html = await scrapePageHtml('https://lu.ma/some-event');

// Batch location enrichment
const enriched = await scrapeLocations(events, 1);

// Clean up on shutdown
process.on('SIGTERM', closeBrowser);
```

### Scrapy microservice client
```js
const { fetchWithScrapy } = require('@ishani-singal/web-scraper/scrapy');

// Returns raw HTML or null (falls back gracefully)
const html = await fetchWithScrapy('https://example.com');
```

### Gemini Google Search grounding
```js
const { callGeminiWithGrounding } = require('@ishani-singal/web-scraper/grounding');

const answer = await callGeminiWithGrounding('Find upcoming ML events in Seattle', {
  modelId: 'gemini-2.5-flash',
  useSearch: true,
});
```

## Python Scrapy microservice

The `scraper/` directory contains a Docker-deployable Flask service. Reference it from this package in a consuming project:

```yaml
# docker-compose.yml
services:
  scraper:
    build:
      context: ./node_modules/@ishani-singal/web-scraper/scraper
    ports:
      - "5001:5001"
    environment:
      - SCRAPY_TIMEOUT=15
```

Or copy the files to your project root before deployment:
```bash
cp -r node_modules/@ishani-singal/web-scraper/scraper ./scraper
```

## Environment variables

| Variable | Required for | Example |
|---|---|---|
| `PLAYWRIGHT_ENABLED` | Puppeteer tier | `true` |
| `SCRAPY_SERVICE_URL` | Scrapy client | `http://localhost:5001` |
| `SCRAPY_TIMEOUT` | Python service | `15` |
| `SCRAPY_SERVICE_PORT` | Python service | `5001` |
| `GEMINI_API_KEY` | Grounding | `AIza...` |

## Publishing

```bash
# Authenticate first
npm login --registry=https://npm.pkg.github.com

# Publish
npm publish
```