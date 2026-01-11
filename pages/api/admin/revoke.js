import { requireAdmin } from "../../../src/lib/auth";
import { sql } from "@vercel/postgres";

export default async function handler(req, res) {
  const admin = requireAdmin(req);
  if (!admin.ok) return res.status(admin.status).json({ ok: false, error: admin.error });
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });

  try {
    const { token } = req.body || {};
    if (!token) return res.status(400).json({ ok: false, error: "Missing token" });

    const now = Date.now();
    const r = await sql`UPDATE license_tokens SET is_revoked=TRUE, revoked_at=${now} WHERE token=${String(token)};`;
    return res.json({ ok: true, changed: r.rowCount || 0 });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
}
