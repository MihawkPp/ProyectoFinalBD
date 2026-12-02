import { unprocessable } from '@empresa/shared';

/**
 * Política mínima para contraseñas nuevas: 10+ caracteres, mayúscula, minúscula, dígito,
 * y distinta del nombre de usuario. Las contraseñas sembradas (Pass_2026) siguen siendo válidas para iniciar sesión.
 */
export function problemasPolitica(password: string, nombreUsuario?: string): string[] {
  const p: string[] = [];
  if (password.length < 10) p.push('Debe tener al menos 10 caracteres.');
  if (password.length > 72) p.push('Debe tener como máximo 72 caracteres.');
  if (!/[a-zñ]/.test(password)) p.push('Debe incluir una letra minúscula.');
  if (!/[A-ZÑ]/.test(password)) p.push('Debe incluir una letra mayúscula.');
  if (!/[0-9]/.test(password)) p.push('Debe incluir un número.');
  if (nombreUsuario && password.toLowerCase().includes(nombreUsuario.toLowerCase()))
    p.push('No puede contener el nombre de usuario.');
  return p;
}

export function validarPolitica(password: string, nombreUsuario?: string): void {
  const p = problemasPolitica(password, nombreUsuario);
  if (p.length) {
    throw unprocessable(
      'La contraseña no cumple la política.',
      p.map((mensaje) => ({ campo: 'password', mensaje })),
    );
  }
}
