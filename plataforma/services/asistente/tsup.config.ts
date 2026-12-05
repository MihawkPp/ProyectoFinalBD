import { cpSync } from 'node:fs';
import { defineConfig } from 'tsup';

// Empaqueta @empresa/shared (TS fuente) dentro del servicio; el resto de dependencias se instala con `pnpm deploy --prod`.
// La base de conocimiento y el system prompt se copian a dist/: la imagen Docker solo lleva dist/ y node_modules/.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  splitting: false,
  sourcemap: true,
  noExternal: [/^@empresa\//],
  onSuccess: async () => {
    cpSync('knowledge', 'dist/knowledge', { recursive: true });
    cpSync('prompts', 'dist/prompts', { recursive: true });
  },
});
