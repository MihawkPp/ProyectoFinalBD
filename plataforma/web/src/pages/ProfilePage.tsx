import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Bird, Monitor, Moon, Sun } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useTheme, type Tema } from '@/lib/theme';
import { api, ApiError } from '@/lib/api';
import { ROL_LABEL } from '@/lib/nav';
import { nombreSede, useSedes } from '@/lib/catalogo';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FieldError,
  Input,
  Label,
} from '@/components/ui/primitives';

const schema = z
  .object({
    actual: z.string().min(1, 'Ingrese su contraseña actual'),
    nueva: z
      .string()
      .min(10, 'Mínimo 10 caracteres')
      .regex(/[a-zñ]/, 'Incluya una minúscula')
      .regex(/[A-ZÑ]/, 'Incluya una mayúscula')
      .regex(/[0-9]/, 'Incluya un número'),
    confirmar: z.string(),
  })
  .refine((v) => v.nueva === v.confirmar, {
    path: ['confirmar'],
    message: 'No coincide con la nueva contraseña',
  });
type Form = z.infer<typeof schema>;

const TEMAS: { id: Tema; label: string; icon: typeof Sun }[] = [
  { id: 'claro', label: 'Claro', icon: Sun },
  { id: 'oscuro', label: 'Oscuro', icon: Moon },
  { id: 'sistema', label: 'Sistema', icon: Monitor },
  { id: 'lara', label: 'Lara', icon: Bird },
];

export function ProfilePage() {
  const { usuario } = useAuth();
  const sedes = useSedes();
  const { tema, setTema } = useTheme();
  const { register, handleSubmit, reset, setError, formState } = useForm<Form>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
  });
  if (!usuario) return null;

  const onSubmit = async (f: Form) => {
    try {
      await api('/auth/password', { method: 'POST', body: { actual: f.actual, nueva: f.nueva } });
      reset();
      toast.success('Contraseña actualizada. Se cerraron sus otras sesiones.');
    } catch (e) {
      if (e instanceof ApiError && e.problem.errors?.length) {
        for (const err of e.problem.errors)
          setError(err.campo === 'actual' ? 'actual' : 'nueva', { message: err.mensaje });
      } else {
        toast.error(
          e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : 'No se pudo cambiar la contraseña.',
        );
      }
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-semibold tracking-tight">Mi perfil</h1>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Datos de la cuenta</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-fg-muted">Nombre</dt>
                <dd>{usuario.nombre}</dd>
                <dt className="text-fg-muted">Usuario</dt>
                <dd>{usuario.nombre_usuario}</dd>
                <dt className="text-fg-muted">Rol</dt>
                <dd>{ROL_LABEL[usuario.rol]}</dd>
                <dt className="text-fg-muted">Sede</dt>
                <dd>{nombreSede(sedes.data, usuario.id_sede)}</dd>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Tema</CardTitle>
            </CardHeader>
            <CardContent>
              <div
                role="radiogroup"
                aria-label="Tema de la interfaz"
                className="grid grid-cols-2 gap-2 sm:grid-cols-4"
              >
                {TEMAS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={tema === t.id}
                    onClick={() => setTema(t.id)}
                    className={cn(
                      'flex flex-col items-center gap-1.5 rounded-lg border border-border px-3 py-3 text-[13px] hover:bg-surface-2',
                      tema === t.id && 'border-accent bg-accent-soft text-accent',
                    )}
                  >
                    <t.icon className="size-4" aria-hidden />
                    {t.label}
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Cambiar contraseña</CardTitle>
            <p className="text-[13px] text-fg-muted">
              Mínimo 10 caracteres, con mayúscula, minúscula y número.
            </p>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-sm space-y-4">
              {(['actual', 'nueva', 'confirmar'] as const).map((campo) => (
                <div key={campo} className="space-y-1.5">
                  <Label htmlFor={campo}>
                    {
                      {
                        actual: 'Contraseña actual',
                        nueva: 'Nueva contraseña',
                        confirmar: 'Confirmar nueva contraseña',
                      }[campo]
                    }
                  </Label>
                  <Input
                    id={campo}
                    type="password"
                    autoComplete={campo === 'actual' ? 'current-password' : 'new-password'}
                    invalid={!!formState.errors[campo]}
                    aria-describedby={`${campo}-err`}
                    {...register(campo)}
                  />
                  <FieldError id={`${campo}-err`}>{formState.errors[campo]?.message}</FieldError>
                </div>
              ))}
              <Button type="submit" loading={formState.isSubmitting}>
                Actualizar contraseña
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
