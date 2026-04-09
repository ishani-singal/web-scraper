/**
 * src/index.js
 *
 * Main entry point for @ishani-singal/web-scraper.
 * Re-exports all public symbols from every module.
 *
 * Named sub-path imports (preferred — only loads what you need):
 *   require('@ishani-singal/web-scraper/puppeteer')  — Puppeteer/Chromium scraper
 *   require('@ishani-singal/web-scraper/scrapy')      — Scrapy microservice client
 *   require('@ishani-singal/web-scraper/grounding')   — Gemini Google Search grounding
 *   require('@ishani-singal/web-scraper/llm')         — Unified multi-provider LLM caller
 *   require('@ishani-singal/web-scraper/extract')     — HTML→Markdown + JSON parsing utils
 *
 * Barrel import (loads all):
 *   require('@ishani-singal/web-scraper')
 */

const puppeteer = require('./puppeteer');
const scrapy    = require('./scrapy-client');
const grounding = require('./grounding');
const llm       = require('./llm');
const extract   = require('./extract');

module.exports = {
  ...puppeteer,  // scrapeLocation, scrapeLocations, scrapePageHtml, closeBrowser
  ...scrapy,     // fetchWithScrapy
  ...grounding,  // callGeminiWithGrounding
  ...llm,        // callLLM, isRateLimitError, MODEL_MAP
  ...extract,    // htmlToMarkdown, extractJSON, parseLLMArray, normalise, normaliseEventItems
};
