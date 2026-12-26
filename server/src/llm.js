// Minimal client for any OpenAI-compatible chat API (Groq, Gemini, OpenRouter...).
// Every caller must cope with null: the app keeps working without the model.
import { config } from './config.js';

const sent = [];
let blockedUntil = 0;

export const llmEnabled = () => Boolean(config.llm.apiKey);

/** priority 'low' (commentary) leaves headroom for moderation and questions. */
export async function complete(system, user, { timeoutMs = 4000, maxTokens = 600, priority = 'high' } = {}) {
  if (!llmEnabled()) return null;
  const now = Date.now();
  while (sent.length && now - sent[0] > 60000) sent.shift();
  const cap = priority === 'low' ? Math.ceil(config.llm.rpm / 2) : config.llm.rpm;
  if (now < blockedUntil || sent.length >= cap) return null;
  sent.push(now);
  try {
    const res = await fetch(`${config.llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.llm.apiKey}` },
      body: JSON.stringify({
        model: config.llm.model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: 0.6,
        max_tokens: maxTokens,
        ...(config.llm.reasoningEffort ? { reasoning_effort: config.llm.reasoningEffort } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 429) {
      blockedUntil = Date.now() + (Number(res.headers.get('retry-after')) || 30) * 1000;
    }
    if (!res.ok) {
      console.error(`llm: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
      return null;
    }
    const body = await res.json();
    return body.choices?.[0]?.message?.content?.trim() || null;
  } catch (e) {
    console.error('llm:', e.message);
    return null;
  }
}

export function parseJson(text) {
  if (!text) return null;
  const match = /\{[\s\S]*\}/.exec(text);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

/** True if every number written in text appears in the allowed data. */
export function numbersGrounded(text, data) {
  const allowed = new Set(JSON.stringify(data).match(/\d+(\.\d+)?/g) || []);
  return (text.match(/\d+(\.\d+)?/g) || []).every((n) => allowed.has(n));
}
