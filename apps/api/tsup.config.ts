import { defineConfig } from 'tsup';

/**
 * Production bundle: the workspace packages (@lb/*) are compiled in, so the server ships as one file;
 * npm dependencies stay external and come from node_modules.
 */
export default defineConfig({
  entry: ['src/server.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/^@lb\//],
  // bundled CommonJS (pg, prisma runtime pieces) calls require(); give the ESM bundle a real one
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
});
