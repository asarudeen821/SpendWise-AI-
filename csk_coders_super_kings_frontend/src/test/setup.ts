import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { session } from '@/lib/session';
import { resetMockDb } from '@/mocks/handlers';
import { server } from '@/mocks/server';

// jsdom has no ResizeObserver; Radix (checkbox) needs one
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub;

// jsdom has no pointer capture; sonner's toasts call it when clicked (e.g. Undo)
Element.prototype.setPointerCapture ??= () => {};
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));

afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetMockDb();
  session.reset();
  localStorage.clear();
  sessionStorage.clear();
});

afterAll(() => server.close());
