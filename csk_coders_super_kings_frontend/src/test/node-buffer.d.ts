// The app's tsconfig has no Node types. Tests that upload files use Node's own File and
// Blob (see pages/Onboarding.test.tsx); this is all they need from node:buffer.
declare module 'node:buffer' {
  export const Blob: typeof globalThis.Blob;
  export const File: typeof globalThis.File;
}
