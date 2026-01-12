/**
 * Veo 3.1 via Gemini API (Google AI for Developers)
 * Base: https://generativelanguage.googleapis.com/v1beta
 * Submit: POST /models/{model}:predictLongRunning
 * Poll:   GET  /{operation_name}
 *
 * IMPORTANT NOTE (Jan 2026 patch):
 * Many Veo endpoints are TEXT->VIDEO only and reject `imageBytes`.
 * To support "image as reference", we do:
 *   1) Gemini Vision (multimodal) -> produce a textual description of the image
 *   2) Veo (text-only) -> generate video from the combined prompt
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

// Default model for the "describe image" step.
// You can override via Vercel env: GEMINI_VISION_MODEL
const DEFAULT_VISION_MODEL = "gemini-1.5-flash";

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
  // Veo here is used as TEXT->VIDEO only.
  // We intentionally do NOT include imageBytes to avoid INVALID_ARGUMENT.
  return [{ prompt }];
}

async function geminiDescribeImage({ key, imageBase64, imageMime, userPrompt }) {
  const visionModel = (process.env.GEMINI_VISION_MODEL || DEFAULT_VISION_MODEL).trim();
  const mime = imageMime || "image/jpeg";

  // Keep it short & product-focused, so it works well for UGC prompts.
  const instruction =
    "You are a product visual analyst. Describe the product in the image for a UGC video script. " +
    "Return a concise description covering: product type, colors/materials, notable details/branding, " +
    "and what an unboxing might show. Avoid guessing model names if unclear.\n\n" +
    "If the user provided a prompt, use it as context:\n" +
    (userPrompt ? `USER_PROMPT: ${userPrompt}\n` : "USER_PROMPT: (none)\n");

  const resp = await fetch(`${BASE}/models/${encodeURIComponent(visionModel)}:generateContent`, {
    method: "POST",
    headers: {
      "x-goog-api-key": key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: instruction },
            { inline_data: { mime_type: mime, data: imageBase64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 256,
      },
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Gemini vision failed: ${resp.status} ${text}`);
  }

  const data = await resp.json();
  const out =
    data?.candidates?.[0]?.content?.parts?.map((p) => p?.text).filter(Boolean).join("\n") ||
    data?.candidates?.[0]?.output ||
    "";

  const cleaned = String(out).trim();
  if (!cleaned) throw new Error("Gemini vision returned empty description");
  return cleaned;
}

export async function veoSubmit({ prompt, imageBase64, imageMime, apiKey, model }) {
  const keys = getApiKeys(apiKey);
  const m = model || process.env.VEO_MODEL || "veo-3.1-generate-preview";

  return withFallback(async (key) => {
    let finalPrompt = String(prompt || "").trim();

    // If user supplied an image, use Gemini Vision to convert it into a reference description,
    // then generate video from text only.
    if (imageBase64) {
      const desc = await geminiDescribeImage({
        key,
        imageBase64,
        imageMime,
        userPrompt: finalPrompt,
      });

      finalPrompt = [
        finalPrompt || "Create a realistic UGC unboxing video for the product described below.",
        "\n---\nPRODUCT_REFERENCE_DESCRIPTION:\n" + desc,
        "\n---\nVIDEO_REQUIREMENTS:\n" +
          "Handheld smartphone footage, natural micro-shakes, soft daylight, realistic textures, " +
          "clear focus transitions, no text overlays or watermarks unless asked.",
      ].join("\n");
    }

    const resp = await fetch(`${BASE}/models/${encodeURIComponent(m)}:predictLongRunning`, {
      method: "POST",
      headers: {
        "x-goog-api-key": key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        instances: buildInstances({ prompt: finalPrompt }),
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
