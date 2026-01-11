import { requireLicense } from "../../../src/lib/auth";
import { sql } from "@vercel/postgres";
import { newId } from "../../../src/lib/id";
import { veoSubmit } from "../../../src/lib/veo";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "10mb"
    }
  }
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });

  try {
    const auth = await requireLicense(req);
    if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

    // quota check
    const token = auth.tokenRow.token;
    const fresh = await sql`SELECT quota_total, quota_used, is_revoked, provider_key FROM license_tokens WHERE token=${token} LIMIT 1;`;
    const lic = fresh.rows[0];
    if (!lic || lic.is_revoked) return res.status(403).json({ ok: false, error: "Token revoked/invalid" });
    if (Number(lic.quota_used) >= Number(lic.quota_total)) return res.status(403).json({ ok: false, error: "Quota exceeded" });

    const { prompt = "", imageBase64 = "", imageMime = "image/jpeg", provider = "veo" } = req.body || {};
    if (!prompt) return res.status(400).json({ ok: false, error: "Missing prompt" });
    if (!imageBase64) return res.status(400).json({ ok: false, error: "Missing imageBase64" });

    const jobId = newId("job");
    const now = Date.now();

    // consume quota (atomic-ish)
    await sql`UPDATE license_tokens SET quota_used = quota_used + 1 WHERE token=${token};`;

    await sql`
      INSERT INTO jobs (id, token, provider, status, progress, prompt, input_image_mime, created_at, updated_at)
      VALUES (${jobId}, ${token}, ${String(provider)}, 'queued', 0, ${String(prompt)}, ${String(imageMime)}, ${now}, ${now});
    `;

    // submit to Veo (Gemini)
    // Store per-customer key in provider_key, fallback to env
    let op;
    try {
      op = await veoSubmit({
        prompt: String(prompt),
        imageBase64: String(imageBase64),
        imageMime: String(imageMime),
        apiKey: lic.provider_key || null,
        model: process.env.VEO_MODEL
      });

      await sql`
        UPDATE jobs
        SET provider_job_id=${op.operationName}, status='running', updated_at=${Date.now()}
        WHERE id=${jobId};
      `;
    } catch (e) {
      await sql`
        UPDATE jobs
        SET status='failed', error=${String(e?.message || e)}, updated_at=${Date.now()}
        WHERE id=${jobId};
      `;
      return res.status(500).json({ ok: false, error: String(e?.message || e), job_id: jobId });
    }

    return res.json({ ok: true, job_id: jobId, status: "running", provider, provider_job_id: op.operationName });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
}
