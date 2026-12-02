// Pruebas de punta a punta contra una instalación en marcha (docker compose o `pnpm dev`).
//   E2E_BASE_URL=http://localhost:8088 E2E_PASSWORD=<contraseña de los usuarios de demostración> pnpm --filter @empresa/e2e e2e
// Nunca contra producción: ventas.spec.ts crea pedidos y solo corre con E2E_ESCRITURAS=1 (rama test o réplica local).
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    locale: 'es-CO',
    timezoneId: 'America/Bogota',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    launchOptions: process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {},
  },
});
