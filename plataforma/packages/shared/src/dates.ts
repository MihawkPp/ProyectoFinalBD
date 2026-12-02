// Fechas de negocio en America/Bogota (las columnas DATE no tienen zona).
export const APP_TIMEZONE = 'America/Bogota';

/** Fecha actual 'YYYY-MM-DD' en Bogotá. */
export function todayBogota(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function reportCutoffDate(): string {
  const v = process.env.REPORT_CUTOFF_DATE ?? '2026-10-31';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('REPORT_CUTOFF_DATE inválida');
  return v;
}
