// Estado de tablas en la URL (?page&pageSize&sort&q&filtros): se puede compartir el enlace y el botón atrás funciona.
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

export interface TableState {
  page: number;
  pageSize: number;
  sort: string | undefined;
  q: string;
  filtros: Record<string, string>;
}

const RESERVADOS = new Set(['page', 'pageSize', 'sort', 'q', 'ver']);

export function useTableState(defaults: { pageSize?: number; sort?: string } = {}) {
  const [params, setParams] = useSearchParams();

  const state: TableState = useMemo(() => {
    const filtros: Record<string, string> = {};
    params.forEach((v, k) => {
      if (!RESERVADOS.has(k) && v) filtros[k] = v;
    });
    return {
      page: Math.max(1, Number(params.get('page')) || 1),
      pageSize: Number(params.get('pageSize')) || defaults.pageSize || 20,
      sort: params.get('sort') ?? defaults.sort,
      q: params.get('q') ?? '',
      filtros,
    };
  }, [params, defaults.pageSize, defaults.sort]);

  const update = useCallback(
    (patch: Partial<Record<string, string | number | undefined | null>>, resetPage = true) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined || v === null || v === '') next.delete(k);
            else next.set(k, String(v));
          }
          if (resetPage && !('page' in patch)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  /** Querystring para la API (solo valores presentes). */
  const apiQuery = useMemo(() => {
    const qs = new URLSearchParams();
    qs.set('page', String(state.page));
    qs.set('pageSize', String(state.pageSize));
    if (state.sort) qs.set('sort', state.sort);
    if (state.q) qs.set('q', state.q);
    for (const [k, v] of Object.entries(state.filtros)) qs.set(k, v);
    return qs.toString();
  }, [state]);

  /** Registro abierto en el panel lateral (?ver=id). */
  const ver = params.get('ver');
  const setVer = useCallback((id: string | number | null) => update({ ver: id }, false), [update]);

  return { state, update, apiQuery, ver, setVer };
}
