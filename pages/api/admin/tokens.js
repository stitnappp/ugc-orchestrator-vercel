import { requireAdmin } from "../../../src/lib/auth";
import { sql } from "@vercel/postgres";
import { newId } from "../../../src/lib/id";

export default async function handler(req, res) {
  const admin = requireAdmin(req);
  if (!admin.ok) return res.status(admin.status).json({ ok: false, error: admin.error });

  try {
    if (req.method === "POST") {
      const { name = "customer", quota_total = 50, provider_key = null } = req.body || {};
      const qt = Number(quota_total);
      if (!Number.isFinite(qt) || qt <= 0) return res.status(400).json({ ok: false, error: "quota_total must be > 0" });

      const token = `lic_${newId("t").slice(-18)}`;
      const now = Date.now();

      await sql`
        INSERT INTO license_tokens (token, name, quota_total, quota_used, is_revoked, provider_key, created_at)
        VALUES (${token}, ${String(name)}, ${qt}, 0, FALSE, ${provider_key ? String(provider_key) : null}, ${now});
      `;

      return res.json({ ok: true, token, name, quota_total: qt });
    }

    if (req.method === "GET") {
      const { rows } = await sql`
        SELECT token, name, quota_total, quota_used, is_revoked, created_at, revoked_at
        FROM license_tokens
        ORDER BY created_at DESC
        LIMIT 200;
      `;
      return res.json({ ok: true, items: rows });
    }

    return res.status(405).json({ ok: false, error: "Method not allowed" });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
}
