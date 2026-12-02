// Flujo 1: acceso por rol. El menú, el tablero y las rutas responden a la matriz de permisos.
import { expect, test } from '@playwright/test';
import { iniciarSesion, requiereCredenciales } from './helpers';

test.beforeEach(requiereCredenciales);

test('sin sesión, cualquier ruta lleva al login', async ({ page }) => {
  await page.goto('/reportes/vistas');
  await expect(page).toHaveURL(/\/login/);
});

// Usuario inexistente: no suma intentos fallidos a ninguna cuenta real (el bloqueo es por usuario).
test('credenciales incorrectas muestran un error sin revelar si el usuario existe', async ({ page }) => {
  await page.goto('/login');
  await page.fill('#usuario', 'e2e_no_existe');
  await page.fill('#password', 'NoEsLaClave_123');
  await page.click('button[type=submit]');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('gerencia ve el tablero con la fecha de corte', async ({ page }) => {
  await iniciarSesion(page, 'user_2');
  await expect(page.getByText('Fecha de corte: 31/10/2026')).toBeVisible();
  await expect(page.getByText('Pedidos pendientes', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Ventas mensuales/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reportes' }).first()).toBeVisible();
});

test('el vendedor no ve reportes ni administración, y la ruta directa responde 403', async ({ page }) => {
  await iniciarSesion(page, 'user_4');
  await expect(page.getByRole('heading', { name: /Hola/ })).toBeVisible();
  await expect(page.getByText('Pedidos pendientes', { exact: true })).toHaveCount(0);
  const nav = page.getByRole('navigation').first();
  await expect(nav.getByRole('link', { name: 'Ventas' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Reportes' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Administración' })).toHaveCount(0);
  await page.goto('/reportes/vistas');
  await expect(page.getByText('No tiene acceso a esta sección')).toBeVisible();
});
