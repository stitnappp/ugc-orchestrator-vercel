import { requireLicense } from "../../../src/lib/auth";
import { sql } from "@vercel/postgres";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });

  try {
    const auth = await requireLicense(req);
    if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

    const token = auth.tokenRow.token;
    const { rows } = await sql`SELECT token, name, quota_total, quota_used, is_revoked FROM license_tokens WHERE token=${token} LIMIT 1;`;
    const row = rows[0];

    return res.json({
      ok: true,
      token: row.token,
      name: row.name,
      quota: { used: row.quota_used, total: row.quota_total, left: Math.max(0, row.quota_total - row.quota_used) },
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
}
