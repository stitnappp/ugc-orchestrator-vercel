# UGC Orchestrator (Vercel.app + Vercel Postgres + Veo)

Ini versi yang **Vercel-ready**:
- Backend: **Next.js API Routes** (serverless)
- DB: **Vercel Postgres** via `@vercel/postgres`
- Provider: **Veo 3.1** via Gemini API (async operation)
- Polling: **client polling** (UI nge-refresh status tiap beberapa detik), jadi gak butuh worker/poller long-running.

## Deploy (Vercel)
1. Buat repo GitHub, push project ini.
2. Di Vercel: Import repo.
3. Add Storage: **Vercel Postgres** (Create database).
4. Set Environment Variables:
   - `ADMIN_SECRET`
   - `GEMINI_API_KEY`
   - `VEO_MODEL` (opsional)
   - (Vercel akan inject `POSTGRES_URL` otomatis saat Postgres terpasang)
5. Deploy.

## Setup Database (sekali)
Di Vercel Postgres console, jalankan SQL di `sql/schema.sql`.

## Endpoints
### Customer
- `POST /api/auth/verify` header `x-license-token`
- `POST /api/jobs` body JSON `{ prompt, imageBase64, imageMime, provider }` header `x-license-token`
- `GET /api/jobs/:id` header `x-license-token`
- `GET /api/jobs/:id/download` header `x-license-token` (redirect ke `video.uri`)

### Admin
Semua admin endpoint pakai header: `x-admin-secret: <ADMIN_SECRET>`
- `POST /api/admin/tokens` body `{ name, quota_total, provider_key }`
- `GET /api/admin/tokens`
- `POST /api/admin/tokens/revoke` body `{ token }`

## Catatan
- Input image dikirim sebagai base64 dari browser (simple & serverless-friendly). 
- Kuota terpotong saat submit job.


## Multi API Key (Auto-Fallback)
Supaya tools tetap jalan kalau 1 API key kena limit, set:

- `GEMINI_API_KEYS` = beberapa key dipisah koma (recommended)
- atau `GEMINI_API_KEY` = satu key saja

Prioritas pemilihan key:
1) `provider_key` per-customer (di DB, saat create token)
2) `GEMINI_API_KEYS` (pool)
3) `GEMINI_API_KEY` (single)

Fallback hanya terjadi untuk error quota/rate/permission/billing.
