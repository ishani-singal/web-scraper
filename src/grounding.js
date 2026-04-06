/**
 * src/grounding.js
 *
 * Gemini Google Search grounding wrapper.
 * Wraps the Gemini generateContent call with { googleSearch: {} } tool enabled,
 * which allows the model to retrieve live web results before generating a response.
 *
 * Only Gemini supports Google Search grounding; passing useSearch=false produces
 * a plain Gemini call without web retrieval.
 *
 * Requires: GEMINI_API_KEY environment variable.
 * Peer dep:  @google/generative-ai >= 0.24.0
 */

let GoogleGenerativeAI;
try {
  ({ GoogleGenerativeAI } = require('@google/generative-ai'));
} catch {
  // package not installed — callGeminiWithGrounding becomes a no-op
}

/**
 * Call Gemini with optional Google Search grounding.
 *
 * @param {string} prompt
 * @param {object} opts
 * @param {string} [opts.apiKey]   - Gemini API key. Defaults to process.env.GEMINI_API_KEY.
 * @param {string} [opts.modelId]  - Gemini model ID. Defaults to 'gemini-2.5-flash'.
 * @param {boolean} [opts.useSearch] - Enable Google Search grounding. Defaults to false.
 * @returns {Promise<string>} Raw text response from the model.
 */
async function callGeminiWithGrounding(prompt, { apiKey, modelId = 'gemini-2.5-flash', useSearch = false } = {}) {
  if (!GoogleGenerativeAI) throw new Error('[grounding] @google/generative-ai is not installed');

  const key = apiKey || process.env.GEMINI_API_KEY;
  if (!key) throw new Error('[grounding] GEMINI_API_KEY is not set');

  const genAI = new GoogleGenerativeAI(key);
  const tools = useSearch ? [{ googleSearch: {} }] : [];
  const model = genAI.getGenerativeModel({ model: modelId, ...(tools.length ? { tools } : {}) });

  const result = await model.generateContent(prompt);
  return result.response.text();
}

module.exports = { callGeminiWithGrounding };
