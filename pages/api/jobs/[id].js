import { requireLicense } from "../../../src/lib/auth";
import { sql } from "@vercel/postgres";
import { veoStatus } from "../../../src/lib/veo";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ ok: false, error: "Method not allowed" });

  try {
    const auth = await requireLicense(req);
    if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

    const token = auth.tokenRow.token;
    const id = req.query.id;

    const { rows } = await sql`SELECT * FROM jobs WHERE id=${String(id)} AND token=${token} LIMIT 1;`;
    const job = rows[0];
    if (!job) return res.status(404).json({ ok: false, error: "Job not found" });

    // If running, do on-demand status check
    if ((job.status === "running" || job.status === "queued") && job.provider_job_id) {
      // get provider key
      const lic = await sql`SELECT provider_key FROM license_tokens WHERE token=${token} LIMIT 1;`;
      const apiKey = lic.rows[0]?.provider_key || null;

      const s = await veoStatus({ operationName: job.provider_job_id, apiKey });

      // update DB
      await sql`
        UPDATE jobs
        SET status=${s.status}, progress=${Number(s.progress || 0)}, output_video_url=${s.outputUrl || null}, error=${s.error || null}, updated_at=${Date.now()}
        WHERE id=${String(id)} AND token=${token};
      `;

      // refresh view
      const { rows: rows2 } = await sql`SELECT * FROM jobs WHERE id=${String(id)} AND token=${token} LIMIT 1;`;
      const job2 = rows2[0];
      return res.json({
        ok: true,
        job: {
          id: job2.id,
          provider: job2.provider,
          status: job2.status,
          progress: job2.progress,
          output_video_url: job2.output_video_url,
          error: job2.error,
          created_at: job2.created_at,
          updated_at: job2.updated_at
        }
      });
    }

    return res.json({
      ok: true,
      job: {
        id: job.id,
        provider: job.provider,
        status: job.status,
        progress: job.progress,
        output_video_url: job.output_video_url,
        error: job.error,
        created_at: job.created_at,
        updated_at: job.updated_at
      }
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
}
