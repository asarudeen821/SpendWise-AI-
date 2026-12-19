# GitHub Deployment Guide

This workspace contains two separate Git repositories:

- `csk_coders_super_kings_frontend` — React 18 + Vite 8 SPA (deploys to **GitHub Pages**)
- `csk_coders_super_kings_backend` — Express 5 + Node.js + MongoDB/Mongoose API (deploys to a Node/Docker host such as **Render**, **Railway**, **Fly.io**, or a VPS; GitHub Pages only serves static files)

## 1. Point Remotes to GitHub

Both repos currently have `origin` set to `scm.ckdigital.in`. Create two empty repositories on GitHub and push each folder:

```bash
# Frontend
cd csk_coders_super_kings_frontend
git remote set-url origin https://github.com/<your-username>/<frontend-repo>.git
git push -u origin HEAD:main

# Backend
cd ../csk_coders_super_kings_backend
git remote set-url origin https://github.com/<your-username>/<backend-repo>.git
git push -u origin HEAD:main
```

> Tip: Keep the original remote under another name with `git remote rename origin ckdigital` before running `git remote add origin ...` if you still need it.

### Optional: Clean Up Tracked Next.js Cache in Frontend

The frontend repo currently tracks leftover `.next/`, `next.config.ts`, and `next-env.d.ts` files from an earlier Next.js setup. To untrack the cache without breaking anything locally:

```bash
cd csk_coders_super_kings_frontend
git rm -r --cached .next
git commit -m "chore: stop tracking leftover .next cache"
```

## 2. Frontend → GitHub Pages

The workflow `.github/workflows/deploy-pages.yml` is already configured.

1. On GitHub, open the frontend repo → **Settings → Pages**.
2. Set **Source** to **GitHub Actions**.
3. (When your backend is live) Go to **Settings → Secrets and variables → Actions → Variables** and add:
   - `VITE_API_BASE` = `https://<your-backend-domain>/api`
4. Push to `main` (or run the workflow manually from the **Actions** tab).

The workflow builds with `VITE_BASE_PATH=/<repo-name>/`, copies `dist/index.html` to `dist/404.html` so React Router deep links work on GitHub Pages, and publishes `dist/`.

## 3. Backend → Render / Railway / Fly.io / VPS + MongoDB Atlas

1. Create a free MongoDB cluster on **MongoDB Atlas** and copy its `MONGODB_URI` connection string.
2. Connect the backend GitHub repository to your host (the included `Dockerfile` works on Render, Railway, Fly.io, and Cloud Run; for a VPS, use `pm2 start ecosystem.config.js`).
3. Set these required environment variables on the host:
   - `NODE_ENV=production`
   - `PORT=4000`
   - `MONGODB_URI=mongodb+srv://...`
   - `JWT_SECRET=<random 32+ char string>`
   - `TOKEN_ENC_KEY=<64 hex chars>`
   - `WEB_ORIGIN=https://<your-username>.github.io`
   - `API_BASE_URL=https://<your-backend-domain>`
   - `COOKIE_SECURE=true`
   - `TRUST_PROXY=1`
4. After first deploy, sync MongoDB indexes once:
   ```bash
   npm run db:indexes
   ```

The included `.github/workflows/ci.yml` automatically runs `npm ci`, `npm run typecheck`, `npm run build`, and unit tests on every push and pull request.
