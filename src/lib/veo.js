/**
 * Veo 3.1 via Gemini API (Google AI for Developers)
 * Base: https://generativelanguage.googleapis.com/v1beta
 * Submit: POST /models/{model}:predictLongRunning
 * Poll:   GET  /{operation_name}
 *
 * We send:
 *   instances: [{ prompt, image: { imageBytes, mimeType } }]
 *
 * Multi-API-key support (auto-fallback):
 * - If per-customer apiKey is provided (from DB provider_key), it is tried first.
 * - Otherwise, keys are read from:
 *     - GEMINI_API_KEYS (comma-separated), or
 *     - GEMINI_API_KEY (single)
 *
 * IMPORTANT: Do NOT expose keys to the frontend. Keep them in Vercel Env or DB.
 */

const BASE = "https://generativelanguage.googleapis.com/v1beta";

function getApiKeys(perCustomerKey) {
  if (perCustomerKey) return [perCustomerKey];

  const pool = (process.env.GEMINI_API_KEYS || "").trim();
  if (pool) return pool.split(",").map(k => k.trim()).filter(Boolean);

  const single = (process.env.GEMINI_API_KEY || "").trim();
  if (single) return [single];

  return [];
}

function isRetryable(msg) {
  // Retry/fallback only for quota/rate/permission-ish failures
  // (Providers sometimes return "Permission denied" for quota/billing issues)
  return /quota|limit|exceed|429|rate|resource exhausted|permission|billing/i.test(msg);
}

async function withFallback(fn, keys) {
  if (!keys.length) throw new Error("No Gemini API keys configured (set GEMINI_API_KEYS or GEMINI_API_KEY)");
  let lastErr = null;

  for (const key of keys) {
    try {
      return await fn(key);
    } catch (e) {
      lastErr = e;
      const msg = String(e?.message || e);
      if (!isRetryable(msg)) throw e;
      // continue to next key
    }
  }
  throw lastErr || new Error("All API keys exhausted");
}

function buildInstances({ prompt, imageBase64, imageMime }) {
  const inst = { prompt };
  if (imageBase64) {
    inst.image = {
      imageBytes: imageBase64,
      mimeType: imageMime || "image/jpeg",
    };
  }
  return [inst];
}

export async function veoSubmit({ prompt, imageBase64, imageMime, apiKey, model }) {
  const keys = getApiKeys(apiKey);
  const m = model || process.env.VEO_MODEL || "veo-3.1-generate-preview";

  return withFallback(async (key) => {
    const resp = await fetch(`${BASE}/models/${encodeURIComponent(m)}:predictLongRunning`, {
      method: "POST",
      headers: {
        "x-goog-api-key": key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        instances: buildInstances({ prompt, imageBase64, imageMime }),
      }),
    });

    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`Veo submit failed: ${resp.status} ${text}`);
    }

    const data = await resp.json();
    return { operationName: data.name };
  }, keys);
}

export async function veoStatus({ operationName, apiKey }) {
  const keys = getApiKeys(apiKey);

  return withFallback(async (key) => {
    const resp = await fetch(`${BASE}/${operationName}`, {
      headers: { "x-goog-api-key": key },
    });

    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`Veo status failed: ${resp.status} ${text}`);
    }

    const data = await resp.json();
    if (!data.done) {
      // operations often don't give %; we keep a coarse progress
      return { status: "running", progress: 10, outputUrl: null };
    }

    const videoUri =
      data?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri ||
      data?.response?.generatedVideos?.[0]?.video?.uri ||
      null;

    if (!videoUri) {
      return { status: "failed", progress: 0, error: "Operation done but no video uri found" };
    }

    return { status: "succeeded", progress: 100, outputUrl: videoUri };
  }, keys);
}
