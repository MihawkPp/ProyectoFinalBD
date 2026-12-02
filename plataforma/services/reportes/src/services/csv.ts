// CSV (RFC 4180, UTF-8 con BOM para Excel) con neutralización de fórmulas: una celda de texto que empieza
// por = + - @ (o tabulador / retorno) se antepone con ' para que la hoja de cálculo no la ejecute.
// Las columnas numéricas (NUMERIC llega como string) no se tocan: "-1500.00" es un número, no una fórmula.

const PELIGROSO = /^[=+\-@\t\r]/;

export function celdaCsv(valor: unknown, numerica: boolean): string {
  if (valor === null || valor === undefined) return '';
  let s = valor instanceof Date ? valor.toISOString() : String(valor);
  if (!numerica && typeof valor === 'string' && PELIGROSO.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function aCsv(
  columnas: readonly string[],
  filas: readonly Record<string, unknown>[],
  numericas: readonly string[] = [],
): string {
  const num = new Set(numericas);
  const lineas = [columnas.map((c) => celdaCsv(c, false)).join(',')];
  for (const f of filas) lineas.push(columnas.map((c) => celdaCsv(f[c], num.has(c))).join(','));
  return '﻿' + lineas.join('\r\n') + '\r\n';
}
