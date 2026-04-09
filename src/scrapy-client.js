/**
 * src/scrapy-client.js
 *
 * Thin Node.js client for the Python Scrapy Flask microservice (scraper/app.py).
 * Active only when SCRAPY_SERVICE_URL is set (e.g. http://localhost:5001).
 *
 * Falls back gracefully to null so the caller can try Puppeteer or plain fetch.
 */

const SCRAPY_URL = process.env.SCRAPY_SERVICE_URL || null;
const SCRAPY_TIMEOUT_MS = 18000; // ms — must be > SCRAPY_TIMEOUT in app.py (15s)
const SCRAPER_API_KEY = process.env.SCRAPER_API_KEY || null;

/**
 * Fetch a URL's HTML via the Scrapy microservice.
 * Returns the raw HTML string, or null on any failure.
 */
async function fetchWithScrapy(url) {
  if (!SCRAPY_URL) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SCRAPY_TIMEOUT_MS);

    const res = await fetch(`${SCRAPY_URL}/scrape`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(SCRAPER_API_KEY ? { 'X-Scraper-Key': SCRAPER_API_KEY } : {}),
      },
      body: JSON.stringify({ url }),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!res.ok) {
      console.warn(`[scrapy] Service returned HTTP ${res.status} for ${url}`);
      return null;
    }

    const data = await res.json();
    if (data.html) {
      console.log(`[scrapy] Fetched HTML for ${url} (${data.html.length} chars)`);
      return data.html;
    }

    if (data.error) {
      console.warn(`[scrapy] Fetch failed for ${url}: ${data.error}`);
    }
    return null;
  } catch (err) {
    if (err.name === 'AbortError') {
      console.warn(`[scrapy] Timed out fetching ${url}`);
    } else {
      console.warn(`[scrapy] Client error for ${url}: ${err.message}`);
    }
    return null;
  }
}

module.exports = { fetchWithScrapy };
