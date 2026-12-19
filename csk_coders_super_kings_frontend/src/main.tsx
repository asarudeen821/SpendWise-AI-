import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from '@/App';
import { bootstrapSession } from '@/lib/bootstrapSession';
import { env } from '@/lib/env';
import '@/styles/globals.css';
import '@/styles/design.css';

async function start() {
  // Mock /api in the browser until the backend is ready (VITE_ENABLE_MSW=false to turn off)
  // import.meta.env.DEV checked here directly so production builds drop MSW entirely
  if (import.meta.env.DEV && env.enableMsw) {
    const { worker } = await import('@/mocks/browser');
    await worker.start({ onUnhandledFrame: 'bypass', quiet: true });
  }

  // Ask the server whether this browser is still signed in. Guards wait for the answer.
  void bootstrapSession();

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
