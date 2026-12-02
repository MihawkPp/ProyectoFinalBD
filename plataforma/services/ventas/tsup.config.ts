import { defineConfig } from 'tsup';

// Empaqueta @empresa/shared (TS fuente) dentro del servicio; el resto de dependencias se instala con `pnpm deploy --prod`.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  splitting: false,
  sourcemap: true,
  noExternal: [/^@empresa\//],
});
