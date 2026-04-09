/**
 * src/llm.js
 *
 * Unified multi-provider LLM caller.
 * Supports Gemini (with/without Google Search grounding), OpenAI, and Anthropic.
 *
 * Requires peer deps for each provider you use:
 *   Gemini   — @google/generative-ai  (env: GEMINI_API_KEY)
 *   OpenAI   — openai                 (env: OPENAI_API_KEY)
 *   Anthropic — @anthropic-ai/sdk     (env: ANTHROPIC_API_KEY)
 *
 * Usage:
 *   const { callLLM, isRateLimitError } = require('@ishani-singal/web-scraper/llm');
 *
 *   const text = await callLLM('Summarise this page', {
 *     llmModel: 'gemini-2.5-flash',
 *     useSearch: false,
 *     onUsage: ({ model, callerLabel, promptTokens, completionTokens }) => { ... },
 *   });
 */

// ── Model registry ─────────────────────────────────────────────────────────────

const MODEL_MAP = {
  'gemini-2.5-flash':  { provider: 'gemini',    modelId: 'gemini-2.5-flash'           },
  'gemini-2.0-flash':  { provider: 'gemini',    modelId: 'gemini-2.0-flash'           },
  'gpt-4o':            { provider: 'openai',    modelId: 'gpt-4o'                     },
  'gpt-4o-mini':       { provider: 'openai',    modelId: 'gpt-4o-mini'                },
  'claude-3-5-sonnet': { provider: 'anthropic', modelId: 'claude-3-5-sonnet-20241022' },
  'claude-3-haiku':    { provider: 'anthropic', modelId: 'claude-3-haiku-20240307'    },
};

// ── Utilities ──────────────────────────────────────────────────────────────────

function isRateLimitError(err) {
  const msg = err && err.message ? String(err.message) : '';
  return !!(err && (err.status === 429 || /\b429\b|quota|rate limit|resource exhausted/i.test(msg)));
}

async function geminiWithRetry(fn, maxRetries = 2) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const is429 = err.status === 429 || (err.message && err.message.includes('429'));
      if (!is429 || attempt === maxRetries) throw err;
      const match = err.message && err.message.match(/retry\s+in\s+(\d+)/i);
      const waitSec = match ? parseInt(match[1], 10) + 1 : 15;
      console.warn(`[llm] Gemini 429 — waiting ${waitSec}s before retry ${attempt + 1}/${maxRetries}…`);
      await new Promise(r => setTimeout(r, waitSec * 1000));
    }
  }
}

// ── Main caller ────────────────────────────────────────────────────────────────

/**
 * Call an LLM and return the text response.
 *
 * @param {string} prompt
 * @param {object} [opts]
 * @param {string}   [opts.llmModel='gemini-2.5-flash']  — key from MODEL_MAP
 * @param {boolean}  [opts.useSearch=false]               — enable Gemini Google Search grounding
 * @param {boolean}  [opts.disableThinking=false]         — set Gemini thinkingBudget to 0
 * @param {number}   [opts.thinkingBudget]                — explicit Gemini thinkingBudget
 * @param {string}   [opts.callerLabel='Unknown']         — label passed to onUsage
 * @param {Function} [opts.onUsage]                       — called with { model, callerLabel, promptTokens, completionTokens }
 * @returns {Promise<string>}
 */
async function callLLM(prompt, {
  useSearch = false,
  llmModel = 'gemini-2.5-flash',
  disableThinking = false,
  thinkingBudget = undefined,
  callerLabel = 'Unknown',
  onUsage = null,
} = {}) {
  const spec = MODEL_MAP[llmModel] || MODEL_MAP['gemini-2.5-flash'];
  console.log(`[llm] provider=${spec.provider} model=${spec.modelId} useSearch=${useSearch} caller=${callerLabel}`);

  async function callDirect(s) {
    if (s.provider === 'openai') {
      if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set');
      const { OpenAI } = require('openai');
      const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const res = await client.chat.completions.create({
        model: s.modelId,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 4096,
      });
      return {
        text:             res.choices[0].message.content || '',
        promptTokens:     res.usage?.prompt_tokens     || 0,
        completionTokens: res.usage?.completion_tokens || 0,
      };
    }

    if (s.provider === 'anthropic') {
      if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
      const AnthropicSDK = require('@anthropic-ai/sdk');
      const AnthropicClass = AnthropicSDK.default || AnthropicSDK.Anthropic || AnthropicSDK;
      const client = new AnthropicClass({ apiKey: process.env.ANTHROPIC_API_KEY });
      const res = await client.messages.create({
        model: s.modelId,
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }],
      });
      return {
        text:             res.content[0].type === 'text' ? res.content[0].text : '',
        promptTokens:     res.usage?.input_tokens  || 0,
        completionTokens: res.usage?.output_tokens || 0,
      };
    }

    // Gemini (default)
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set');
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const tools = useSearch ? [{ googleSearch: {} }] : [];
    const genConfig = disableThinking
      ? { thinkingConfig: { thinkingBudget: 0 } }
      : thinkingBudget !== undefined
        ? { thinkingConfig: { thinkingBudget } }
        : {};
    const model = genAI.getGenerativeModel({ model: s.modelId, ...(tools.length ? { tools } : {}) });
    const result = await geminiWithRetry(() => model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: genConfig,
    }));
    const usage = result.response.usageMetadata || {};
    return {
      text:             result.response.text(),
      promptTokens:     usage.promptTokenCount     || 0,
      completionTokens: usage.candidatesTokenCount || 0,
    };
  }

  // Graceful quota fallback: 2.5-flash → 2.0-flash → gpt-4o-mini
  const QUOTA_FALLBACK_CHAIN = ['gemini-2.0-flash', 'gpt-4o-mini'];

  let result;
  let usedModelKey = llmModel;
  try {
    result = await callDirect(spec);
  } catch (directErr) {
    if (!isRateLimitError(directErr)) throw directErr;
    console.warn(`[llm] Quota exceeded for ${spec.modelId} — trying fallback chain`);
    for (const fallbackKey of QUOTA_FALLBACK_CHAIN) {
      if (fallbackKey === llmModel) continue;
      const fb = MODEL_MAP[fallbackKey];
      if (!fb) continue;
      try {
        console.warn(`[llm] Trying fallback model: ${fb.modelId}`);
        result = await callDirect(fb);
        usedModelKey = fallbackKey;
        break;
      } catch (fbErr) {
        if (!isRateLimitError(fbErr)) throw fbErr;
        console.warn(`[llm] Fallback ${fb.modelId} also rate-limited, trying next`);
      }
    }
    if (!result) throw directErr;
  }

  if (typeof onUsage === 'function') {
    try {
      onUsage({
        model:            usedModelKey,
        callerLabel,
        promptTokens:     result.promptTokens,
        completionTokens: result.completionTokens,
      });
    } catch (_) {}
  }

  return result.text;
}

module.exports = { callLLM, isRateLimitError, MODEL_MAP };
