import { requireLicense } from "../../../../src/lib/auth";
import { sql } from "@vercel/postgres";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ ok: false, error: "Method not allowed" });

  try {
    const auth = await requireLicense(req);
    if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

    const token = auth.tokenRow.token;
    const id = req.query.id;

    const { rows } = await sql`SELECT status, output_video_url FROM jobs WHERE id=${String(id)} AND token=${token} LIMIT 1;`;
    const job = rows[0];
    if (!job) return res.status(404).json({ ok: false, error: "Job not found" });
    if (job.status !== "succeeded") return res.status(400).json({ ok: false, error: "Job not succeeded yet" });
    if (!job.output_video_url) return res.status(404).json({ ok: false, error: "No output url" });

    res.writeHead(302, { Location: job.output_video_url });
    res.end();
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
}
