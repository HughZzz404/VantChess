# Frontend migration target

This directory is the new standalone Vue 3 SPA target for XCHESS.

```powershell
cd frontend
npm install
npm run dev
```

The Vite dev server proxies `/api` and `/broadcasting` to Laravel on `http://127.0.0.1:8000`.

The existing `public/` application remains the current green baseline while the Laravel API is brought up. Do not delete it until the vertical-slice parity checks pass.