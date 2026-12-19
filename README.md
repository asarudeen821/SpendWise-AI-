# SpendWise AI

Full-stack **MERN** SaaS spend management platform (MongoDB + Mongoose, Express 5, React 18 + Vite 8, Node.js).

## Project Structure

```text
SpendWise-AI-/
├── .github/workflows/ci.yml              # GitHub Actions CI (frontend + backend)
├── .gitignore                            # Root monorepo ignore rules
├── package.json                          # Monorepo convenience scripts
├── README.md
├── csk_coders_super_kings_frontend/      # React 18 + Vite 8 + TypeScript + Tailwind SPA
│   ├── index.html
│   ├── package.json
│   ├── vercel.json                       # Vercel Vite + SPA rewrite config
│   ├── vite.config.ts
│   ├── public/
│   ├── scripts/
│   └── src/
└── csk_coders_super_kings_backend/       # Express 5 + TypeScript + Mongoose (MongoDB) API
    ├── api/index.ts                      # Vercel serverless entrypoint
    ├── content/                          # Help center markdown content
    ├── docs/                             # API & encryption docs
    ├── Dockerfile                        # Multi-stage production container
    ├── ecosystem.config.js               # PM2 config for VPS hosting
    ├── package.json
    ├── server.ts                         # Standalone Node server entrypoint
    ├── tsconfig.json
    ├── tsconfig.build.json
    ├── vercel.json                       # Vercel serverless rewrite config
    └── src/
```

## Deploy on Vercel

Import this GitHub repository into **two** Vercel projects:

### 1. Backend API Project
- **Root Directory**: `csk_coders_super_kings_backend`
- **Environment Variables**:
  - `NODE_ENV=production`
  - `MONGODB_URI=mongodb+srv://...` (MongoDB Atlas connection string — allow `0.0.0.0/0` in Atlas Network Access)
  - `JWT_SECRET=<random 32+ chars>`
  - `TOKEN_ENC_KEY=<64 hex chars>`
  - `WEB_ORIGIN=https://<your-frontend-project>.vercel.app` (supports comma-separated origins; trailing slashes are ignored)
  - `API_BASE_URL=https://<your-backend-project>.vercel.app`
  - `COOKIE_SECURE=true`
  - `COOKIE_SAMESITE=none` (required when frontend and backend are on separate `*.vercel.app` domains so refresh cookies persist on page reload)
  - `TRUST_PROXY=1`
  - Optional: `GEMINI_API_KEY`, `GROQ_API_KEY`, `SMTP_URL` / `SMTP_HOST`, `GOOGLE_CLIENT_ID`, `MICROSOFT_CLIENT_ID`
- After deploying, run once locally against Atlas to sync indexes:
  ```bash
  cd csk_coders_super_kings_backend
  MONGODB_URI="mongodb+srv://..." npm run db:indexes
  ```

### 2. Frontend Project
- **Root Directory**: `csk_coders_super_kings_frontend`
- **Framework Preset**: `Vite`
- **Build Command**: `npm run build`
- **Output Directory**: `dist`
- **Environment Variables**:
  - `VITE_ENABLE_MSW=false`
  - `VITE_API_BASE=https://<your-backend-project>.vercel.app/api`

## Local Development

```bash
# Install dependencies
npm --prefix csk_coders_super_kings_backend install
npm --prefix csk_coders_super_kings_frontend install

# Prepare local MongoDB (127.0.0.1:27017)
npm run db:indexes
npm run db:seed:reset

# Run backend & frontend (in separate terminals)
npm run dev:backend
npm run dev:frontend

# Typecheck & build both
npm run typecheck
npm run build
```

## Authentication
Both **company emails** and **personal emails** (such as Gmail, Outlook, Yahoo) are supported for sign-up, login, verification, password reset, and Google/Microsoft OAuth.
