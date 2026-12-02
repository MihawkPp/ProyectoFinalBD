import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { esAlcanceGlobal, type Rol } from '@empresa/shared/permissions';
import { api, onSession, refreshSession, sessionHint, setAccessToken, type SessionPayload } from './api';

export type Usuario = SessionPayload['usuario'];

interface AuthState {
  estado: 'cargando' | 'anonimo' | 'autenticado';
  usuario: Usuario | null;
  login: (usuario: string, password: string) => Promise<Usuario>;
  logout: () => Promise<void>;
  /** Sede seleccionada en la cabecera (solo roles con alcance global; null = todas). */
  sedeSeleccionada: number | null;
  setSedeSeleccionada: (s: number | null) => void;
  tieneRol: (...roles: Rol[]) => boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [estado, setEstado] = useState<AuthState['estado']>('cargando');
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [sedeSeleccionada, setSedeSeleccionada] = useState<number | null>(null);

  // Al cargar, intenta recuperar la sesión con la cookie de refresh.
  useEffect(() => {
    let alive = true;
    const inicial = sessionHint.get() ? refreshSession() : Promise.resolve(null);
    void inicial.then((s) => {
      if (!alive) return;
      setUsuario(s?.usuario ?? null);
      setEstado(s ? 'autenticado' : 'anonimo');
    });
    const off = onSession((s) => {
      setUsuario(s?.usuario ?? null);
      setEstado(s ? 'autenticado' : 'anonimo');
    });
    return () => {
      alive = false;
      off();
    };
  }, []);

  const login = useCallback(async (u: string, password: string) => {
    const s = await api<SessionPayload>('/auth/login', {
      method: 'POST',
      body: { usuario: u, password },
      skipRefresh: true,
    });
    setAccessToken(s.accessToken);
    sessionHint.set(true);
    setUsuario(s.usuario);
    setSedeSeleccionada(esAlcanceGlobal(s.usuario.rol) ? null : s.usuario.id_sede);
    setEstado('autenticado');
    return s.usuario;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST', skipRefresh: true });
    } finally {
      setAccessToken(null);
      sessionHint.set(false);
      setUsuario(null);
      setEstado('anonimo');
      qc.clear();
    }
  }, [qc]);

  const value = useMemo<AuthState>(
    () => ({
      estado,
      usuario,
      login,
      logout,
      sedeSeleccionada: usuario && !esAlcanceGlobal(usuario.rol) ? usuario.id_sede : sedeSeleccionada,
      setSedeSeleccionada,
      tieneRol: (...roles) => !!usuario && roles.includes(usuario.rol),
    }),
    [estado, usuario, login, logout, sedeSeleccionada],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth fuera de AuthProvider');
  return v;
}
