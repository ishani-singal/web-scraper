/**
 * src/index.js
 *
 * Main entry point for @ishan/web-scraper.
 * Re-exports all public symbols from the three scraper modules.
 *
 * Named sub-path imports (preferred — only loads what you need):
 *   require('@ishan/web-scraper/puppeteer')     — Puppeteer/Chromium scraper
 *   require('@ishan/web-scraper/scrapy')         — Scrapy microservice client
 *   require('@ishan/web-scraper/grounding')      — Gemini Google Search grounding
 *
 * Barrel import (loads all):
 *   require('@ishan/web-scraper')
 */

const puppeteer  = require('./puppeteer');
const scrapy     = require('./scrapy-client');
const grounding  = require('./grounding');

module.exports = {
  ...puppeteer,   // scrapeLocation, scrapeLocations, scrapePageHtml, closeBrowser
  ...scrapy,      // fetchWithScrapy
  ...grounding,   // callGeminiWithGrounding
};
