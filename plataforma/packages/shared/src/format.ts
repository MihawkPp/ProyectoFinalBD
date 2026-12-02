// Formato de presentación es-CO (lo usa la web). Puro, sin dependencias de Node.
const cop = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});
const num = new Intl.NumberFormat('es-CO');

/** Recibe NUMERIC como string (los cálculos nunca usan float); solo convierte para mostrar. */
export function formatCOP(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return cop.format(Math.round(Number(value)));
}

export function formatNumber(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return num.format(Number(value));
}

/** 'YYYY-MM-DD' → 'dd/MM/yyyy' sin pasar por Date (evita desfases de zona). */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
}

/** ISO UTC → 'dd/MM/yyyy HH:mm' en hora de Bogotá. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('es-CO', {
    timeZone: 'America/Bogota',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('day')}/${g('month')}/${g('year')} ${g('hour')}:${g('minute')}`;
}
