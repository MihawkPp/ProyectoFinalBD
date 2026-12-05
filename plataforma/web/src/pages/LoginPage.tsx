import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { ApiError } from '@/lib/api';
import { ROL_LABEL } from '@/lib/nav';
import { Button } from '@/components/ui/button';
import { Card, FieldError, Input, Label } from '@/components/ui/primitives';
import type { Rol } from '@empresa/shared/permissions';

const schema = z.object({
  usuario: z.string().trim().min(1, 'Ingrese su usuario'),
  password: z.string().min(1, 'Ingrese su contraseña'),
});
type Form = z.infer<typeof schema>;

const DEMO: { usuario: string; rol: Rol; sede: string }[] = [
  { usuario: 'user_1', rol: 'ADMINISTRADOR', sede: 'Norte' },
  { usuario: 'user_2', rol: 'GERENCIA', sede: 'Norte' },
  { usuario: 'user_3', rol: 'COMPRAS', sede: 'Norte' },
  { usuario: 'user_4', rol: 'VENDEDOR', sede: 'Norte' },
  { usuario: 'user_9', rol: 'VENDEDOR', sede: 'Sur' },
  { usuario: 'user_6', rol: 'AUDITOR', sede: 'Sur' },
  { usuario: 'user_7', rol: 'INVENTARIO', sede: 'Sur' },
];
const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

export function LoginPage() {
  const { estado, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [bloqueo, setBloqueo] = useState(0);
  const [ver, setVer] = useState(false);
  const lara = useTheme().tema === 'lara';
  const { register, handleSubmit, setValue, setFocus, formState } = useForm<Form>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
  });

  useEffect(() => {
    if (bloqueo <= 0) return;
    const t = setInterval(() => setBloqueo((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [bloqueo]);

  if (estado === 'autenticado') {
    const from = (location.state as { from?: string } | null)?.from ?? '/';
    return <Navigate to={from} replace />;
  }

  const onSubmit = async (f: Form) => {
    setError(null);
    try {
      await login(f.usuario, f.password);
      const from = (location.state as { from?: string } | null)?.from ?? '/';
      navigate(from, { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        setBloqueo(e.problem.retryAfter ?? 60);
        setError('Demasiados intentos fallidos. Espere antes de volver a intentar.');
      } else {
        setError(
          e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : 'No se pudo iniciar sesión.',
        );
        setFocus('password');
      }
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-[var(--hero-bg)] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 size-[420px] rounded-full bg-[var(--hero-blob-1)] opacity-25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-10 size-[360px] rounded-full bg-[var(--hero-blob-2)] opacity-20 blur-3xl" />
        {lara ? (
          <>
            {/* Modo Lara: logo y textos centrados como un solo bloque; la nota técnica queda abajo */}
            <span aria-hidden />
            <div className="relative mx-auto flex max-w-md flex-col items-center text-center">
              <img
                src="/marca/lara-logo.webp"
                alt="Lara · Alegría al mejor precio"
                width={640}
                height={475}
                className="w-72 drop-shadow-[0_8px_24px_oklch(0.3_0.1_35_/_0.35)] xl:w-80"
              />
              <h1 className="mt-10 text-[30px] font-semibold leading-tight tracking-tight xl:text-[34px]">
                Catálogo, inventario, compras y ventas en un solo lugar.
              </h1>
              <p className="mt-4 text-[15px] leading-relaxed text-white/90">
                Cuatro sedes, seis almacenes y la operación completa, con el acceso de cada persona limitado a
                lo que le corresponde.
              </p>
            </div>
            <p className="relative text-center text-[12.5px] text-white/80">
              Seis microservicios aislados · una base de datos por servicio
            </p>
          </>
        ) : (
          <div className="relative flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-lg bg-white/10 ring-1 ring-white/20">
              <svg viewBox="0 0 32 32" className="size-5" aria-hidden>
                <path
                  d="M9 22V10h9a4 4 0 0 1 0 8h-5"
                  stroke="currentColor"
                  strokeWidth="2.8"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <span className="font-semibold tracking-tight">Plataforma Empresarial</span>
          </div>
        )}
        {!lara && (
          <>
            <div className="relative max-w-md">
              <h1 className="text-[34px] font-semibold leading-tight tracking-tight">
                Catálogo, inventario, compras y ventas en un solo lugar.
              </h1>
              <p className="mt-4 text-[15px] leading-relaxed text-white/90">
                Cuatro sedes, seis almacenes y la operación completa, con el acceso de cada persona limitado a
                lo que le corresponde.
              </p>
            </div>
            <p className="relative text-[12.5px] text-white/80">
              Seis microservicios aislados · una base de datos por servicio
            </p>
          </>
        )}
      </section>

      <section className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          {lara && (
            <img
              src="/marca/lara-logo.webp"
              alt="Lara · Alegría al mejor precio"
              width={640}
              height={475}
              className="mx-auto mb-8 w-48 lg:hidden"
            />
          )}
          <div className="mb-8">
            <h2 className="text-2xl font-semibold tracking-tight">Iniciar sesión</h2>
            <p className="mt-1 text-sm text-fg-muted">Use las credenciales que le asignó el administrador.</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            {error && (
              <div
                role="alert"
                className="flex gap-2.5 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-[13px] text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  {error}
                  {bloqueo > 0 && <strong className="block">Podrá intentar de nuevo en {bloqueo} s.</strong>}
                </span>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="usuario">Usuario</Label>
              <Input
                id="usuario"
                autoComplete="username"
                autoFocus
                invalid={!!formState.errors.usuario}
                aria-describedby="usuario-err"
                {...register('usuario')}
              />
              <FieldError id="usuario-err">{formState.errors.usuario?.message}</FieldError>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Contraseña</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={ver ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="pr-10"
                  invalid={!!formState.errors.password}
                  aria-describedby="password-err"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setVer((v) => !v)}
                  className="absolute right-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded text-fg-subtle hover:text-fg"
                  aria-label={ver ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {ver ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <FieldError id="password-err">{formState.errors.password?.message}</FieldError>
            </div>
            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={formState.isSubmitting}
              disabled={bloqueo > 0}
            >
              <LockKeyhole /> Ingresar
            </Button>
          </form>

          {DEMO_MODE && (
            <Card className="mt-8 p-4">
              <p className="text-[13px] font-semibold">Cuentas de demostración</p>
              <p className="mb-3 text-[12.5px] text-fg-muted">
                Contraseña de todas: <code className="rounded bg-surface-2 px-1">Pass_2026</code>
              </p>
              <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {DEMO.map((d) => (
                  <li key={d.usuario}>
                    <button
                      type="button"
                      className="w-full rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-surface-2"
                      onClick={() => {
                        setValue('usuario', d.usuario, { shouldValidate: true });
                        setValue('password', 'Pass_2026', { shouldValidate: true });
                      }}
                    >
                      <span className="font-medium">{d.usuario}</span>
                      <span className="text-fg-muted">
                        {' '}
                        · {ROL_LABEL[d.rol]} ({d.sede})
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </section>
    </div>
  );
}
