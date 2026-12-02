import { expect, test, type Page } from '@playwright/test';

/** Contraseña de los usuarios de demostración: siempre por variable de entorno, nunca en el código. */
export const PASSWORD = process.env.E2E_PASSWORD ?? '';
export const requiereCredenciales = () =>
  test.skip(!PASSWORD, 'Defina E2E_PASSWORD (contraseña de los usuarios de demostración).');

export async function iniciarSesion(page: Page, usuario: string) {
  await page.goto('/login');
  await page.fill('#usuario', usuario);
  await page.fill('#password', PASSWORD);
  await page.click('button[type=submit]');
  await expect(page).not.toHaveURL(/\/login/);
}
