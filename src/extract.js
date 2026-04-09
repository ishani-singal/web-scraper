/**
 * src/extract.js
 *
 * HTML-to-Markdown conversion and LLM output parsing utilities.
 * Pure, stateless helpers — no API keys or network calls.
 *
 * Requires peer dep: turndown (install in your consuming project)
 *
 * Usage:
 *   const { htmlToMarkdown, extractJSON, parseLLMArray, normalise, normaliseEventItems }
 *     = require('@ishani-singal/web-scraper/extract');
 */

const TurndownService = require('turndown');

const _td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-' });

// ── HTML → Markdown ────────────────────────────────────────────────────────────

/**
 * Convert raw HTML to Markdown for LLM consumption (up to 30 000 chars).
 * Preserves headings, lists, and links — far more token-efficient than raw HTML.
 * Also prepends compact ld+json blocks (high-signal structured data).
 *
 * @param {string} html
 * @returns {string|null}
 */
function htmlToMarkdown(html) {
  let extracts = '';
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { extracts += JSON.stringify(JSON.parse(m[1])) + '\n'; } catch {}
  }
  const stripped = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '');
  const markdown = _td.turndown(stripped).replace(/\n{3,}/g, '\n\n').trim();
  return (extracts + '\n' + markdown).trim().slice(0, 30000) || null;
}

// ── JSON parsing helpers ───────────────────────────────────────────────────────

/**
 * Strip markdown code fences and extract the first JSON array from LLM output.
 *
 * @param {string} text
 * @returns {string|null} raw JSON array string, or null
 */
function extractJSON(text) {
  const stripped = text
    .replace(/^```(?:json)?\s*/m, '')
    .replace(/\s*```\s*$/m, '');
  const match = stripped.match(/\[[\s\S]*\]/);
  return match ? match[0] : null;
}

/**
 * Parse LLM output into a JS array, tolerating markdown fences and object wrappers.
 *
 * @param {string} text
 * @returns {Array}
 */
function parseLLMArray(text) {
  if (!text) return [];
  const stripped = String(text)
    .replace(/^```(?:json)?\s*/m, '')
    .replace(/\s*```\s*$/m, '')
    .trim();
  try {
    const parsed = JSON.parse(stripped);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      for (const k of ['events', 'items', 'results', 'data']) {
        if (Array.isArray(parsed[k])) return parsed[k];
      }
    }
  } catch (_) {}
  const arrayChunk = extractJSON(stripped);
  if (!arrayChunk) return [];
  try {
    const parsed = JSON.parse(arrayChunk);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) { return []; }
}

// ── String utilities ───────────────────────────────────────────────────────────

/**
 * Lowercase alphanumeric only — used for dedup comparisons.
 *
 * @param {string} str
 * @returns {string}
 */
function normalise(str = '') {
  return str.toLowerCase().replace(/[^a-z0-9]/g, '').trim();
}

/**
 * Normalise a raw array of items from an LLM into the standard event shape,
 * stamping sourceId, source, and a deterministic id.
 *
 * @param {{ id: string, name: string }} source
 * @param {Array} items
 * @returns {Array}
 */
function normaliseEventItems(source, items = []) {
  return (Array.isArray(items) ? items : [])
    .filter(item => item && (item.title || item.name))
    .map(item => {
      const title = item.title || item.name;
      return {
        ...item,
        title,
        id:       `${source.id}-${normalise(title || '').slice(0, 30)}`,
        sourceId: source.id,
        source:   source.name,
        url:      item.url || source.url,
      };
    });
}

module.exports = {
  htmlToMarkdown,
  extractJSON,
  parseLLMArray,
  normalise,
  normaliseEventItems,
};
