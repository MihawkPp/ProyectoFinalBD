import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/** Temas de la interfaz. «lara» es la identidad de la marca: base clara con la paleta del logo. */
export type Tema = 'claro' | 'oscuro' | 'sistema' | 'lara';
const KEY = 'tema';
const TEMAS: readonly Tema[] = ['claro', 'oscuro', 'sistema', 'lara'];

const Ctx = createContext<{ tema: Tema; setTema: (t: Tema) => void; oscuro: boolean } | null>(null);

function prefiereOscuro() {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
}

function temaGuardado(): Tema {
  const t = localStorage.getItem(KEY) as Tema | null;
  return t && TEMAS.includes(t) ? t : 'sistema';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [tema, setTema] = useState<Tema>(temaGuardado);
  const [sistemaOscuro, setSistemaOscuro] = useState(prefiereOscuro);

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setSistemaOscuro(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const oscuro = tema === 'oscuro' || (tema === 'sistema' && sistemaOscuro);
  useEffect(() => {
    const raiz = document.documentElement;
    raiz.classList.toggle('dark', oscuro);
    raiz.classList.toggle('lara', tema === 'lara');
    localStorage.setItem(KEY, tema);
  }, [tema, oscuro]);

  return <Ctx.Provider value={{ tema, setTema, oscuro }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme fuera de ThemeProvider');
  return v;
}
