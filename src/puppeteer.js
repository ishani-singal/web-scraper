/**
 * src/puppeteer.js
 *
 * Headless Chrome scraper using puppeteer-core + @sparticuz/chromium.
 * @sparticuz/chromium bundles a Chromium binary inside the npm package itself,
 * so it is always available after `npm install` — no separate download step,
 * no cache path issues, no build-vs-runtime filesystem split problems.
 *
 * Only active when PLAYWRIGHT_ENABLED=true env var is set.
 * Uses a singleton browser instance with concurrency cap of 1 (Render free tier).
 */

let puppeteer;
let chromium;
try {
  puppeteer = require('puppeteer-core');
  chromium = require('@sparticuz/chromium');
} catch {
  // packages not installed — all exports become no-ops
}

let _browser = null;
let _browserClosing = false;
let _browserLaunchPromise = null; // serializes concurrent launch attempts

async function getBrowser() {
  if (_browser && !_browserClosing) return _browser;
  // If a launch is already in progress, wait for it instead of starting another.
  // _browserLaunchPromise must be assigned synchronously (before any await) so
  // that concurrent callers all see it and wait rather than racing.
  if (_browserLaunchPromise) return _browserLaunchPromise;
  _browserClosing = false;
  _browserLaunchPromise = (async () => {
    const executablePath = await chromium.executablePath();
    const b = await puppeteer.launch({
      args: [
        ...chromium.args,
        '--disable-dev-shm-usage',
        '--single-process',
        '--disable-extensions',       // fewer CDP round-trips during page init
        '--disable-background-networking', // reduces Network.enable cost
      ],
      defaultViewport: chromium.defaultViewport,
      executablePath,
      headless: chromium.headless,
      protocolTimeout: 120000, // CDP message timeout — covers Network.enable, Target.createTarget, Runtime.callFunctionOn
    });
    _browser = b;
    _browserLaunchPromise = null;
    b.on('disconnected', () => { _browser = null; });
    return b;
  })();
  _browserLaunchPromise.catch(() => { _browserLaunchPromise = null; });
  return _browserLaunchPromise;
}

/**
 * Open one page, extract a location string, close the page.
 * Returns a trimmed location string or null.
 */
async function scrapeLocation(url) {
  if (!process.env.PLAYWRIGHT_ENABLED || !puppeteer || !chromium) return null;

  let page;
  try {
    const browser = await getBrowser();
    page = await browser.newPage();
    page.setDefaultNavigationTimeout(12000);

    // Spoof a real browser to avoid anti-bot blocking
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');

    // Block heavy resources to keep memory low and speed up load
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      if (['image', 'media', 'font', 'stylesheet', 'other'].includes(req.resourceType())) {
        req.abort();
      } else {
        req.continue();
      }
    });

    // Try domcontentloaded first; if that times out fall back to just getting
    // whatever the page has so far rather than failing completely.
    try {
      await page.goto(url, { timeout: 12000, waitUntil: 'domcontentloaded' });
    } catch {
      // Ignore navigation timeout — extract from whatever loaded
    }

    // 1. JSON-LD Event schema — most reliable across sites
    const jsonLdLocation = await page.evaluate(() => {
      const scripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (const s of scripts) {
        try {
          const obj = JSON.parse(s.textContent);
          const items = Array.isArray(obj) ? obj
            : (obj['@graph'] ? obj['@graph'] : [obj]);
          for (const item of items) {
            if (item['@type'] !== 'Event') continue;
            if (item.location?.['@type'] === 'VirtualLocation') return 'Virtual';
            const loc = item.location?.name
              || item.location?.address?.streetAddress
              || item.location?.address?.addressLocality
              || item.location?.address?.addressRegion;
            if (loc) return loc;
          }
        } catch { /* continue */ }
      }
      return null;
    }).catch(() => null);
    if (jsonLdLocation) return jsonLdLocation.trim();

    // 2. lu.ma __NEXT_DATA__
    if (/lu\.ma|luma\.com/i.test(url)) {
      const lumaLoc = await page.evaluate(() => {
        const s = document.getElementById('__NEXT_DATA__');
        if (!s) return null;
        try {
          const data = JSON.parse(s.textContent);
          const ev = data?.props?.pageProps?.initialData?.data?.event;
          if (!ev) return null;
          if (ev.location_type === 'online') return 'Virtual';
          const geo = ev.geo_address_info;
          if (geo) return geo.city_state || geo.city || geo.address || null;
          return ev.location || null;
        } catch { return null; }
      }).catch(() => null);
      if (lumaLoc) return lumaLoc.trim();
    }

    // 3. Eventbrite selectors
    if (/eventbrite\.com/i.test(url)) {
      const ebLoc = await page.evaluate(() => {
        const selectors = [
          '[data-testid="location-info"] p',
          '.event-details__data--location',
          '[class*="LocationCard"] p',
          '[class*="location"] address',
          'address',
        ];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (el) {
            const text = el.innerText.trim();
            if (text && text.length > 3 && !/online|virtual/i.test(text)) return text;
          }
        }
        return null;
      }).catch(() => null);
      if (ebLoc) return ebLoc.trim();
    }

    // 4. Meetup selectors
    if (/meetup\.com/i.test(url)) {
      const muLoc = await page.evaluate(() => {
        const selectors = [
          '[data-testid="venue-name-link"]',
          '[class*="venueDisplay"] span',
          '[class*="event-info"] address',
          '.venueDisplay span',
        ];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (el) {
            const text = el.innerText.trim();
            if (text && text.length > 3 && !/online|virtual/i.test(text)) return text;
          }
        }
        return null;
      }).catch(() => null);
      if (muLoc) return muLoc.trim();
    }

    // 5. Generic text regex — "Location:", "Venue:", "Address:" patterns
    const genericLoc = await page.evaluate(() => {
      const body = document.body?.innerText || '';
      const patterns = [
        /(?:^|\n)\s*(?:location|venue|address)\s*[:\-]\s*(.+)/im,
      ];
      for (const re of patterns) {
        const m = body.match(re);
        if (m) {
          const candidate = m[1].trim().split('\n')[0].trim();
          if (candidate.length > 3 && candidate.length < 120
            && !/online|virtual|zoom|teams|webinar/i.test(candidate)) {
            return candidate;
          }
        }
      }
      return null;
    }).catch(() => null);
    if (genericLoc) return genericLoc.trim();

    return null;
  } catch (err) {
    console.warn(`[puppeteer] scrapeLocation failed for ${url}: ${err.message}`);
    return null;
  } finally {
    try { if (page) await page.close(); } catch { /* ignore */ }
  }
}

/**
 * Enrich a batch of events with missing locations.
 * @param {Array}  events      — Array of event objects with {id, url, location}
 * @param {number} concurrency — Max parallel pages (default 1 for Render free tier)
 * @returns {Array} [{id, location}] for each event that got a location scraped
 */
async function scrapeLocations(events, concurrency = 1) {
  if (!process.env.PLAYWRIGHT_ENABLED || !puppeteer || !chromium) return [];

  const candidates = events.filter(e => e && e.url && !e.location);
  if (candidates.length === 0) return [];

  console.log(`[puppeteer] Scraping locations for ${candidates.length} event(s), concurrency=${concurrency}`);

  const results = [];

  // Process in batches of `concurrency`
  for (let i = 0; i < candidates.length; i += concurrency) {
    const batch = candidates.slice(i, i + concurrency);
    const batchResults = await Promise.all(
      batch.map(async (ev) => {
        const location = await scrapeLocation(ev.url);
        return location ? { id: ev.id, location } : null;
      })
    );
    batchResults.forEach(r => { if (r) results.push(r); });
  }

  console.log(`[puppeteer] Enriched ${results.length}/${candidates.length} event location(s)`);
  return results;
}

/**
 * Render a full page with Puppeteer and return the outer HTML.
 * Waits for domcontentloaded so JS-rendered content is present.
 * Falls back to null on failure.
 *
 * @param {string} url
 * @returns {Promise<string|null>}
 */
async function scrapePageHtml(url) {
  if (!process.env.PLAYWRIGHT_ENABLED || !puppeteer || !chromium) return null;

  let page;
  try {
    const browser = await getBrowser();
    page = await browser.newPage();
    page.setDefaultNavigationTimeout(15000);

    // Spoof a real browser to avoid anti-bot blocking
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');

    // Block heavy resources — we only need the DOM
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      if (['image', 'media', 'font', 'stylesheet', 'other'].includes(req.resourceType())) {
        req.abort();
      } else {
        req.continue();
      }
    });

    try {
      await page.goto(url, { timeout: 15000, waitUntil: 'domcontentloaded' });
    } catch {
      // Ignore navigation timeout — extract from whatever loaded
    }
    const html = await page.content();
    return html || null;
  } catch (err) {
    console.warn(`[puppeteer] scrapePageHtml failed for ${url}: ${err.message}`);
    return null;
  } finally {
    try { if (page) await page.close(); } catch { /* ignore */ }
  }
}

/**
 * Close the shared browser (call on process exit / server shutdown).
 */
async function closeBrowser() {
  if (_browser) {
    _browserClosing = true;
    try { await _browser.close(); } catch { /* ignore */ }
    _browser = null;
  }
}

module.exports = { scrapeLocation, scrapeLocations, scrapePageHtml, closeBrowser };
