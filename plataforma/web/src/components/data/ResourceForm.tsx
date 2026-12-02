// Formulario genérico de alta/edición a partir de una definición de campos.
// Valida en vivo con Zod y muestra en cada campo los errores que devuelve la API (RFC 7807 errors[]).
import { useEffect, useMemo } from 'react';
import { useForm, type FieldValues } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FieldError, Input, Label } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { ApiError } from '@/lib/api';

export interface Opcion {
  value: string;
  label: string;
}

export interface FieldDef {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'tel' | 'money' | 'int' | 'select' | 'textarea' | 'password';
  options?: Opcion[];
  required?: boolean;
  min?: number;
  max?: number;
  pattern?: { re: RegExp; mensaje: string };
  /** Solo al crear (claves de negocio que no se editan: SKU, documento, código de sede). */
  soloAlCrear?: boolean;
  placeholder?: string;
  ayuda?: string;
  uppercase?: boolean;
}

const DINERO = /^\d{1,12}(\.\d{1,2})?$/;

function schemaFor(fields: FieldDef[]) {
  const shape: Record<string, z.ZodType> = {};
  for (const f of fields) {
    let s: z.ZodType;
    if (f.type === 'int' || (f.type === 'select' && f.name.startsWith('id_'))) {
      s = z.coerce
        .number({ error: 'Obligatorio' })
        .int('Debe ser un número entero')
        .min(f.min ?? 1, `Mínimo ${f.min ?? 1}`)
        .max(f.max ?? 2_147_483_647, `Máximo ${f.max}`);
    } else if (f.type === 'money') {
      s = z
        .string()
        .trim()
        .regex(DINERO, 'Use solo números, con máximo 2 decimales (punto decimal)')
        .refine((v) => f.min !== 1 || /[1-9]/.test(v), 'Debe ser mayor que cero');
    } else {
      let t = z.string().trim();
      if (f.required !== false)
        t = t.min(f.min ?? 1, f.min && f.min > 1 ? `Mínimo ${f.min} caracteres` : 'Obligatorio');
      if (f.max) t = t.max(f.max, `Máximo ${f.max} caracteres`);
      if (f.type === 'email') t = t.email('Correo inválido');
      if (f.pattern) t = t.regex(f.pattern.re, f.pattern.mensaje);
      s = t;
    }
    shape[f.name] = s;
  }
  return z.object(shape);
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  titulo: string;
  fields: FieldDef[];
  /** Registro a editar; undefined = alta. */
  inicial?: Record<string, unknown>;
  onSubmit: (values: Record<string, unknown>) => Promise<unknown>;
}

export function ResourceForm({ open, onOpenChange, titulo, fields, inicial, onSubmit }: Props) {
  const editando = inicial !== undefined;
  const visibles = useMemo(() => fields.filter((f) => !(editando && f.soloAlCrear)), [fields, editando]);
  const schema = useMemo(() => schemaFor(visibles), [visibles]);
  const defaults = useMemo(
    () =>
      Object.fromEntries(
        visibles.map((f) => [
          f.name,
          inicial?.[f.name] ?? (f.type === 'select' && f.options?.length === 1 ? f.options[0]!.value : ''),
        ]),
      ),
    [visibles, inicial],
  );
  const form = useForm<FieldValues>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    defaultValues: defaults,
  });
  const { register, handleSubmit, formState, setError, reset } = form;

  useEffect(() => {
    if (open) reset(defaults);
  }, [open, defaults, reset]);

  const enviar = handleSubmit(async (values) => {
    // En edición solo se envían los campos que cambiaron (PATCH parcial).
    const cuerpo = editando
      ? Object.fromEntries(
          Object.entries(values).filter(([k, v]) => String(v) !== String(inicial?.[k] ?? '')),
        )
      : values;
    if (editando && Object.keys(cuerpo).length === 0) {
      onOpenChange(false);
      return;
    }
    try {
      await onSubmit(cuerpo);
      toast.success(editando ? 'Cambios guardados' : 'Registro creado');
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError) {
        let asignado = false;
        for (const er of e.problem.errors ?? []) {
          const campo = er.campo.split('.').pop()!;
          if (visibles.some((f) => f.name === campo)) {
            setError(campo, { message: er.mensaje });
            asignado = true;
          }
        }
        if (!asignado) toast.error(e.problem.detail ?? e.problem.title);
      } else toast.error('No se pudo guardar.');
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={titulo}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="resource-form" loading={formState.isSubmitting}>
            {editando ? 'Guardar cambios' : 'Crear'}
          </Button>
        </>
      }
    >
      <form id="resource-form" onSubmit={enviar} className="grid gap-4 sm:grid-cols-2" noValidate>
        {visibles.map((f) => {
          const err = formState.errors[f.name]?.message as string | undefined;
          const idCampo = `f-${f.name}`;
          const comun = {
            id: idCampo,
            invalid: !!err,
            'aria-describedby': err ? `${idCampo}-err` : f.ayuda ? `${idCampo}-ayuda` : undefined,
            ...register(
              f.name,
              f.uppercase ? { setValueAs: (v: string) => String(v ?? '').toUpperCase() } : {},
            ),
          };
          const ancho = f.type === 'textarea' || (f.max ?? 0) > 100 ? 'sm:col-span-2' : '';
          return (
            <div key={f.name} className={`flex flex-col gap-1.5 ${ancho}`}>
              <Label htmlFor={idCampo}>
                {f.label}
                {f.required === false ? (
                  <span className="font-normal text-fg-subtle"> (opcional)</span>
                ) : null}
              </Label>
              {f.type === 'select' ? (
                <Select {...comun}>
                  <option value="">Seleccione…</option>
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              ) : f.type === 'textarea' ? (
                <textarea
                  {...comun}
                  rows={3}
                  className="w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm shadow-sm focus-visible:outline-2 focus-visible:outline-ring aria-[invalid=true]:border-danger"
                />
              ) : (
                <Input
                  {...comun}
                  type={
                    f.type === 'email'
                      ? 'email'
                      : f.type === 'tel'
                        ? 'tel'
                        : f.type === 'password'
                          ? 'password'
                          : 'text'
                  }
                  inputMode={f.type === 'money' ? 'decimal' : f.type === 'int' ? 'numeric' : undefined}
                  placeholder={f.placeholder}
                  autoComplete={f.type === 'password' ? 'new-password' : 'off'}
                />
              )}
              {f.ayuda && !err ? (
                <p id={`${idCampo}-ayuda`} className="text-[12px] text-fg-subtle">
                  {f.ayuda}
                </p>
              ) : null}
              <FieldError id={`${idCampo}-err`}>{err}</FieldError>
            </div>
          );
        })}
      </form>
    </Dialog>
  );
}
