import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Tema = 'claro' | 'oscuro' | 'sistema';
const KEY = 'tema';

const Ctx = createContext<{ tema: Tema; setTema: (t: Tema) => void; oscuro: boolean } | null>(null);

function prefiereOscuro() {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [tema, setTema] = useState<Tema>(() => (localStorage.getItem(KEY) as Tema | null) ?? 'sistema');
  const [sistemaOscuro, setSistemaOscuro] = useState(prefiereOscuro);

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setSistemaOscuro(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const oscuro = tema === 'oscuro' || (tema === 'sistema' && sistemaOscuro);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', oscuro);
    localStorage.setItem(KEY, tema);
  }, [tema, oscuro]);

  return <Ctx.Provider value={{ tema, setTema, oscuro }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme fuera de ThemeProvider');
  return v;
}
