import { useEffect, useMemo, useState } from "react";

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const res = String(r.result || "");
      // res = data:<mime>;base64,<...>
      const comma = res.indexOf(",");
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

export default function Home() {
  const [licenseToken, setLicenseToken] = useState("");
  const [quota, setQuota] = useState(null);
  const [prompt, setPrompt] = useState("UGC video unboxing, handheld, soft daylight, realistic");
  const [file, setFile] = useState(null);
  const [jobId, setJobId] = useState("");
  const [job, setJob] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    const saved = localStorage.getItem("licenseToken") || "";
    setLicenseToken(saved);
  }, []);

  useEffect(() => {
    if (licenseToken) localStorage.setItem("licenseToken", licenseToken);
  }, [licenseToken]);

  async function verify() {
    setErr("");
    setQuota(null);
    const r = await fetch("/api/auth/verify", {
      method: "POST",
      headers: { "x-license-token": licenseToken }
    });
    const j = await r.json();
    if (!j.ok) return setErr(j.error || "verify failed");
    setQuota(j.quota);
  }

  async function submit() {
    setErr("");
    if (!licenseToken) return setErr("Isi license token dulu");
    if (!file) return setErr("Pilih gambar dulu");
    const imageBase64 = await fileToBase64(file);

    const r = await fetch("/api/jobs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-license-token": licenseToken
      },
      body: JSON.stringify({
        provider: "veo",
        prompt,
        imageBase64,
        imageMime: file.type || "image/jpeg"
      })
    });

    const j = await r.json();
    if (!j.ok) return setErr(j.error || "submit failed");
    setJobId(j.job_id);
    setJob(null);
  }

  // polling job
  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    const tick = async () => {
      try {
        const r = await fetch(`/api/jobs/${jobId}`, {
          headers: { "x-license-token": licenseToken }
        });
        const j = await r.json();
        if (alive && j.ok) setJob(j.job);
        if (alive && j.ok && (j.job.status === "running" || j.job.status === "queued")) {
          setTimeout(tick, 2500);
        }
      } catch (e) {
        if (alive) setErr(String(e?.message || e));
      }
    };
    tick();
    return () => { alive = false; };
  }, [jobId, licenseToken]);

  return (
    <div className="wrap">
      <h1>UGC Orchestrator (Vercel + Veo)</h1>

      <section className="card">
        <h2>Customer</h2>
        <label>License token</label>
        <input value={licenseToken} onChange={(e) => setLicenseToken(e.target.value)} placeholder="lic_..." />
        <div className="row">
          <button onClick={verify}>Verify</button>
          <button onClick={submit}>Submit Job</button>
        </div>

        {quota && (
          <p className="muted">Quota: {quota.used}/{quota.total} (left {quota.left})</p>
        )}

        <label>Prompt</label>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} />

        <label>Image</label>
        <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />

        {jobId && <p className="muted">Job ID: <code>{jobId}</code></p>}

        {job && (
          <div className="job">
            <div><b>Status:</b> {job.status}</div>
            <div><b>Progress:</b> {job.progress}%</div>
            {job.error && <div className="err"><b>Error:</b> {job.error}</div>}
            {job.status === "succeeded" && job.output_video_url && (
              <div className="row">
                <a className="btn" href={`/api/jobs/${jobId}/download`} target="_blank" rel="noreferrer">Download / Open MP4</a>
                <a className="btn" href={job.output_video_url} target="_blank" rel="noreferrer">Direct video.uri</a>
              </div>
            )}
          </div>
        )}

        {err && <p className="err">{err}</p>}
      </section>

      <section className="card">
        <h2>Admin (buat jualan)</h2>
        <p className="muted">
          Admin endpoint pakai header <code>x-admin-secret</code>. UI admin sederhana sengaja nggak disediakan biar aman.
          Lu bisa pakai curl / Postman.
        </p>

        <pre className="pre">
{`# create token
curl -X POST /api/admin/tokens \
  -H "x-admin-secret: <ADMIN_SECRET>" \
  -H "Content-Type: application/json" \
  -d '{"name":"customer1","quota_total":50,"provider_key":""}'

# list token
curl -X GET /api/admin/tokens -H "x-admin-secret: <ADMIN_SECRET>"

# revoke
curl -X POST /api/admin/revoke \
  -H "x-admin-secret: <ADMIN_SECRET>" \
  -H "Content-Type: application/json" \
  -d '{"token":"lic_..."}'`}
        </pre>
      </section>
    </div>
  );
}
