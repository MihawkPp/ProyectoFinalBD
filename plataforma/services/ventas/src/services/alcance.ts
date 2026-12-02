// Alcance por sede: un VENDEDOR solo ve y opera su sede (se aplica en el servicio, no solo en la interfaz).
import { forbidden, sedeDeAlcance, type AuthUser } from '@empresa/shared';

/** Sede a la que queda limitado el usuario en ventas, o null si tiene alcance global. */
export const sedePropia = (user: AuthUser) => sedeDeAlcance(user, 'ventas');

/** Sede efectiva de un listado: la propia para VENDEDOR (403 si pide otra), la pedida para los demás. */
export function sedeDeListado(user: AuthUser, pedida?: number) {
  const propia = sedePropia(user);
  if (propia === null) return pedida;
  if (pedida !== undefined && pedida !== propia) throw forbidden('Solo puede consultar ventas de su sede.');
  return propia;
}

export function exigirSede(user: AuthUser, idSede: number, accion = 'consultar') {
  const propia = sedePropia(user);
  if (propia !== null && propia !== idSede) throw forbidden(`Solo puede ${accion} ventas de su sede.`);
}
