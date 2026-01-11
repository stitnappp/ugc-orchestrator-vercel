import { sql } from "@vercel/postgres";

export async function requireLicense(req) {
  const token = req.headers["x-license-token"];
  if (!token) return { ok: false, status: 401, error: "Missing x-license-token" };

  const { rows } = await sql`SELECT * FROM license_tokens WHERE token = ${token} LIMIT 1;`;
  const row = rows[0];
  if (!row) return { ok: false, status: 401, error: "Invalid token" };
  if (row.is_revoked) return { ok: false, status: 403, error: "Token revoked" };

  return { ok: true, tokenRow: row };
}

export function requireAdmin(req) {
  const got = req.headers["x-admin-secret"];
  const secret = process.env.ADMIN_SECRET || "";
  if (!got || got !== secret) return { ok: false, status: 401, error: "Unauthorized admin" };
  return { ok: true };
}
