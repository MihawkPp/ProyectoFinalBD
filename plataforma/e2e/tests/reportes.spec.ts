// Flujo 2: reportes (solo lectura). Laboratorio SQL con Q18 en dos partes y exportación CSV de una vista.
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { iniciarSesion, requiereCredenciales } from './helpers';

test.beforeEach(requiereCredenciales);

test('laboratorio: Q18 muestra el SQL, dos resultados y la interpretación', async ({ page }) => {
  await iniciarSesion(page, 'user_6'); // auditor
  await page.goto('/reportes/laboratorio?q=18');
  await expect(page.getByRole('heading', { name: /EXCEPT \/ INTERSECT/ })).toBeVisible();
  await expect(page.locator('pre code')).toContainText('INTERSECT');
  await page.getByRole('button', { name: 'Ejecutar' }).click();
  await expect(page.getByRole('heading', { name: /^Q18a:/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Q18b:/ })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'total_productos_compartidos' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Interpretación' })).toBeVisible();
});

test('vistas: filtrar alertas por sede y exportar CSV sin fórmulas', async ({ page }) => {
  await iniciarSesion(page, 'user_2'); // gerencia
  await page.goto('/reportes/vistas?reporte=alertas-reabastecimiento');
  await page.getByLabel('Sede', { exact: true }).selectOption({ label: 'Sede Norte' });
  await expect(page).toHaveURL(/id_sede=1/);
  await expect(page.locator('tbody tr').first()).toContainText('Sede Norte');
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar CSV' }).click();
  const d = await descarga;
  expect(d.suggestedFilename()).toMatch(/^alertas-reabastecimiento-2026-10-31\.csv$/);
  const csv = (await readFile((await d.path())!, 'utf8')).replace(/^\uFEFF/, '');
  const [cabecera, ...filas] = csv.trim().split('\r\n');
  expect(cabecera).toContain('nivel_alerta');
  expect(filas.length).toBeGreaterThan(0);
  expect(filas.every((f) => f.startsWith('1,'))).toBe(true);
  expect(csv).not.toMatch(/(^|,)[=+@]/m);
});
