# SpendWise AI — frontend

React 18 + Vite + TypeScript, styled with Tailwind and shadcn/ui. The API is mocked with MSW during development, so no backend is needed.

## Get started

```bash
npm install
cp .env.example .env.local   # VITE_ENABLE_MSW=true turns on the mock API
npm run dev                  # http://localhost:3000
```

If port 3000 is already taken, run `npm run dev -- --port 3100`.

## Scripts

| Command             | What it does                    |
| ------------------- | ------------------------------- |
| `npm run dev`       | Start the dev server            |
| `npm run build`     | Type-check and build to `dist/` |
| `npm run typecheck` | TypeScript only                 |
| `npm run lint`      | oxlint                          |
| `npm run format`    | Prettier                        |
| `npm run test`      | Vitest in watch mode            |
| `npm run test:run`  | Vitest once                     |

A pre-commit hook (husky + lint-staged) runs oxlint and Prettier on staged files.

## Mock logins

Any password works except `wrong`.

| Email                | What happens                                       |
| -------------------- | -------------------------------------------------- |
| `dev@consultant.app` | Company picker as on the board (Acme Corp, Nova Retail) |
| `solo@consultant.app` | One company → its overview                        |
| `multi@consultant.app` | 3 companies, one paused → company picker         |
| `setup@consultant.app` | Owner of Acme Corp, not set up yet: open `/onboarding` |
| `new@consultant.app` | No companies → onboarding                          |
| `2fa@consultant.app` | 2-step check: code `482913`, backup `ABCD-2345`    |

## Folder layout

```
src/
  pages/        one file per screen (SignIn.tsx, Verify.tsx, …)
  components/   ui/ (shadcn), auth/, common/, layout/, routing/
  api/          API calls per area (auth.ts) + api.ts client
  hooks/        useSignIn, useVerify2fa, useSession, …
  lib/          session, paths, validation (zod), formatters
  mocks/        MSW handlers and mock data
  styles/       globals.css (design tokens)
  test/         test setup and helpers
```

Use the word "company" in UI text, never "merchant" or "tenant".
