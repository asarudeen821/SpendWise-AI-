const NodeEnvironment = require('jest-environment-node').default;

/**
 * NodeEnvironment subclass that pre-registers pdfjs-dist's main-thread worker on the
 * test VM global so `pdf-parse` works inside Jest without `--experimental-vm-modules`
 * (which conflicts with `@scure/base`'s CommonJS compilation for `otplib`).
 */
class BackendTestEnvironment extends NodeEnvironment {
  async setup() {
    await super.setup();
    this.global.pdfjsWorker = require('pdfjs-dist/legacy/build/pdf.worker.mjs');
  }
}

module.exports = BackendTestEnvironment;
