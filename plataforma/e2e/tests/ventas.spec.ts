// Flujo 3: venta completa (crea datos). Solo con E2E_ESCRITURAS=1 contra la rama test o una réplica local.
// Pedido → confirmar → pago parcial → despacho (salida de inventario por la saga) → saldo pendiente visible.
import { expect, test } from '@playwright/test';
import { iniciarSesion, requiereCredenciales } from './helpers';

test.beforeEach(() => {
  requiereCredenciales();
  test.skip(
    process.env.E2E_ESCRITURAS !== '1',
    'Escrituras desactivadas (E2E_ESCRITURAS=1 solo en test/local).',
  );
});

test('vendedor: pedido, confirmación, pago parcial y despacho', async ({ page }) => {
  await iniciarSesion(page, 'user_4'); // vendedor Sede Norte
  await page.goto('/ventas/pedidos');
  await page.getByRole('button', { name: 'Nuevo pedido' }).click();

  await page.fill('#pv-cliente', 'Cliente');
  await page.locator('[role=dialog] ul button').first().click();
  await page.getByRole('button', { name: 'Siguiente' }).click();

  const buscar = page.getByLabel('Buscar productos');
  await buscar.fill('SKU-0011');
  // La búsqueda espera unos milisegundos: se hace clic en el resultado de ese SKU, no en el primero.
  await page.locator('[role=dialog] li:has-text("SKU-0011") button:has-text("Agregar")').click();
  await page.getByLabel('Cantidad de SKU-0011').fill('2');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.getByRole('button', { name: /^Crear pedido/ }).click();

  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page
    .locator(
      '[role=dialog] button:has-text("Confirmar pedido"), [role=alertdialog] button:has-text("Confirmar pedido")',
    )
    .click();
  await expect(page.getByRole('button', { name: 'Despachar' })).toBeVisible();

  await page.getByRole('button', { name: 'Registrar pago' }).click();
  await expect(page.locator('#pago-valor')).not.toHaveValue(''); // se precarga con el saldo
  const valor = await page.inputValue('#pago-valor');
  await page.fill('#pago-valor', String(Math.floor(Number(valor) / 2)));
  await page.getByRole('button', { name: 'Registrar y confirmar' }).click();
  await expect(page.getByText('Pagos (1)')).toBeVisible();

  await page.getByRole('button', { name: 'Despachar' }).click();
  await page.locator('[role=dialog] button:has-text("Despachar")').last().click();
  await expect(page.getByRole('button', { name: 'Marcar entregado' })).toBeVisible();
});
