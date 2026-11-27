const { PHASE_DEVELOPMENT_SERVER } = require('next/constants');

/** @type {(phase: string) => import('next').NextConfig} */
module.exports = (phase) => ({
  output: 'export',
  // The static export goes to dist. `next dev` keeps its own files in .next
  // instead: `next build` empties dist, and if the dev server lived there too a
  // build would delete the running dev server's files (pages then fail to load).
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next' : 'dist',
  images: {
    unoptimized: true,
  },
  devIndicators: false,
});
