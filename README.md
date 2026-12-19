# SpendWise AI

Full-stack **MERN** SaaS spend management platform (MongoDB + Mongoose, Express 5, React 18 + Vite 8, Node.js).

## Project Structure

- `csk_coders_super_kings_frontend/` — React 18 + Vite 8 + TypeScript + Tailwind CSS frontend
- `csk_coders_super_kings_backend/` — Express 5 + TypeScript + Mongoose (MongoDB) backend API

## Deploy on Vercel

Import this GitHub repository into **two** Vercel projects:

### 1. Backend API Project
- **Root Directory**: `csk_coders_super_kings_backend`
- **Environment Variables**:
  - `NODE_ENV=production`
  - `MONGODB_URI=mongodb+srv://...` (MongoDB Atlas connection string)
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
# Backend (requires local MongoDB on 127.0.0.1:27017)
cd csk_coders_super_kings_backend
npm install
npm run db:indexes
npm run db:seed:reset
npm run dev

# Frontend
cd csk_coders_super_kings_frontend
npm install
npm run dev
```
