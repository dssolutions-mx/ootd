import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// The repo root: web/ imports the CLI's core straight from ../src, so Turbopack and file tracing must see it.
const root = fileURLToPath(new URL('..', import.meta.url));

const config: NextConfig = {
  turbopack: { root },
  outputFileTracingRoot: root,
  // PGlite loads its wasm and data files relative to its own module; sharp is a native addon.
  serverExternalPackages: ['@electric-sql/pglite', 'sharp'],
  poweredByHeader: false,
  allowedDevOrigins: ['127.0.0.1'], // `next dev` otherwise blocks HMR when the app is opened via 127.0.0.1
  agentRules: false, // don't write AGENTS.md into the repo on every `next dev`
  experimental: {
    agentUpgrade: false,
    // Scan uploads a JPEG of at most 1600px (~0.3–1.5 MB) through a server action; the default cap is 1 MB.
    serverActions: { bodySizeLimit: '4mb' },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'same-origin' },
        ],
      },
    ];
  },
};

export default config;
