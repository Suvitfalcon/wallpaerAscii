import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { SANDBOX_BOOT_SCRIPT } from '../../engines/widget-engine/sandbox/prelude';

/** Strict CSP for the production build (the dev server needs inline scripts for HMR, so it is skipped there). */
function productionCsp(): Plugin {
  // The widget sandbox iframe inherits this policy, so its one constant boot script is allowed by hash.
  const bootHash = createHash('sha256').update(SANDBOX_BOOT_SCRIPT).digest('base64');
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'sha256-${bootHash}'`,
    "worker-src blob:",
    "frame-src 'self' about:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ');
  return {
    name: 'ascii-live-csp',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' }
    ]
  };
}

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [react(), tailwindcss(), productionCsp()],
  resolve: {
    alias: { '@shared': path.resolve(import.meta.dirname, '../../shared') }
  },
  build: {
    outDir: path.resolve(import.meta.dirname, '../../dist/renderer'),
    emptyOutDir: true,
    target: 'chrome140'
  },
  server: { port: 5173, strictPort: true }
});
