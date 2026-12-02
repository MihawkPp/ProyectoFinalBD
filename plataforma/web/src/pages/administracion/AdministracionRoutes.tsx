// Administración (identidad): usuarios, empleados y auditoría de accesos.
// Lectura: ADMINISTRADOR, GERENCIA y AUDITOR. Escritura: solo ADMINISTRADOR (la API vuelve a validarlo).
// La contraseña nunca se muestra ni se devuelve: solo se fija al crear o se restablece.
import { useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { toast } from 'sonner';
import { ROLES } from '@empresa/shared/permissions';
import { formatDate, formatDateTime } from '@empresa/shared/format';
import { Button } from '@/components/ui/button';
import { Input, Label, StatusBadge } from '@/components/ui/primitives';
import { Select } from '@/components/ui/select';
import { DataTable, type Column, type Page } from '@/components/data/DataTable';
import { ResourcePage, type ResourceConfig } from '@/components/data/ResourcePage';
import type { Opcion } from '@/components/data/ResourceForm';
import { api } from '@/lib/api';
import { ESTADOS, useSedes } from '@/lib/catalogo';
import { mensajeError } from '@/lib/inventario';
import { ROL_LABEL } from '@/lib/nav';
import { useTableState } from '@/lib/useTableState';
import { NotFoundPage } from '../StatusPages';

interface Usuario {
  id_usuario: number;
  id_empleado: number;
  nombre_usuario: string;
  rol: (typeof ROLES)[number];
  estado: string;
  fecha_creacion: string;
  id_sede: number;
  /** Nombre completo del empleado. */
  nombre: string;
  cargo: string;
  correo: string;
  estado_empleado: string;
}

interface Empleado {
  id_empleado: number;
  id_sede: number;
  num_documento: string;
  nombre_completo: string;
  cargo: string;
  correo: string;
  estado: string;
}

interface Auditoria {
  id_auditoria: number;
  fecha_hora: string;
  accion: string;
  objeto_consultado: string;
  id_usuario: number;
  nombre_usuario: string;
  rol: string;
}

const ROLES_OPC: Opcion[] = ROLES.map((r) => ({ value: r, label: ROL_LABEL[r] }));
const estadoCol = {
  id: 'estado',
  header: 'Estado',
  sortKey: 'estado',
  cell: ({ row }: { row: { original: { estado: string } } }) => <StatusBadge estado={row.original.estado} />,
};
const Mono = ({ children }: { children: React.ReactNode }) => (
  <span className="font-mono text-[12.5px] text-fg-muted">{children}</span>
);

function useOpcionesSedes() {
  const sedes = useSedes();
  return useMemo(
    () => (sedes.data ?? []).map((s) => ({ value: String(s.id_sede), label: s.nombre })),
    [sedes.data],
  );
}
const nombreDe = (opc: Opcion[], v: number | string) =>
  opc.find((o) => o.value === String(v))?.label ?? String(v);

// ---------------------------------------------------------------- usuarios
function RestablecerPassword({ usuario }: { usuario: Usuario }) {
  const [pwd, setPwd] = useState('');
  const mut = useMutation({
    mutationFn: () =>
      api<void>(`/identidad/usuarios/${usuario.id_usuario}/password`, {
        method: 'POST',
        body: { password: pwd },
      }),
    onSuccess: () => {
      toast.success(
        `Contraseña de ${usuario.nombre_usuario} restablecida. Se cerraron sus sesiones abiertas.`,
      );
      setPwd('');
    },
    onError: (e) => toast.error(mensajeError(e, 'No se pudo restablecer la contraseña.')),
  });
  return (
    <form
      className="space-y-2 border-t border-border pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (pwd.length >= 10) mut.mutate();
      }}
    >
      <Label htmlFor="pwd-reset">Restablecer contraseña</Label>
      <div className="flex gap-2">
        <Input
          id="pwd-reset"
          type="password"
          autoComplete="new-password"
          value={pwd}
          onChange={(e) => setPwd(e.target.value)}
          placeholder="Nueva contraseña (mínimo 10)"
        />
        <Button type="submit" variant="secondary" disabled={pwd.length < 10 || mut.isPending}>
          <KeyRound className="size-4" aria-hidden /> Restablecer
        </Button>
      </div>
      <p className="text-[12px] text-fg-muted">
        Entréguela al usuario por un canal seguro; nunca por correo sin cifrar.
      </p>
    </form>
  );
}

function UsuariosPage() {
  const sedes = useOpcionesSedes();
  const config: ResourceConfig<Usuario> = useMemo(
    () => ({
      id: 'usuarios',
      dominio: 'identidad',
      endpoint: '/identidad/usuarios',
      titulo: 'Usuarios',
      descripcion: 'Cuentas de acceso. Cada usuario pertenece a un empleado y tiene un solo rol.',
      singular: 'Usuario',
      rowKey: (r) => r.id_usuario,
      nombre: (r) => r.nombre_usuario,
      subtitulo: (r) => `${r.nombre} · ${ROL_LABEL[r.rol]}`,
      buscar: 'Buscar por usuario o nombre',
      defaultSort: 'id_usuario',
      columns: [
        {
          id: 'usuario',
          header: 'Usuario',
          sortKey: 'nombre_usuario',
          enableHiding: false,
          cell: ({ row }) => <span className="font-medium">{row.original.nombre_usuario}</span>,
        },
        {
          id: 'nombre',
          header: 'Empleado',
          sortKey: 'nombre',
          cell: ({ row }) => row.original.nombre,
        },
        { id: 'rol', header: 'Rol', sortKey: 'rol', cell: ({ row }) => ROL_LABEL[row.original.rol] },
        {
          id: 'sede',
          header: 'Sede',
          sortKey: 'id_sede',
          cell: ({ row }) => nombreDe(sedes, row.original.id_sede),
        },
        {
          id: 'creado',
          header: 'Creado',
          sortKey: 'fecha_creacion',
          hidden: true,
          cell: ({ row }) => formatDate(row.original.fecha_creacion),
        },
        estadoCol,
      ],
      filtros: [
        { name: 'rol', label: 'Rol', options: ROLES_OPC },
        { name: 'id_sede', label: 'Sede', options: sedes },
        { name: 'estado', label: 'Estado', options: ESTADOS },
      ],
      fields: [
        {
          name: 'id_empleado',
          label: 'Id del empleado',
          type: 'int',
          soloAlCrear: true,
          ayuda: 'Ver la pestaña Empleados',
        },
        {
          name: 'nombre_usuario',
          label: 'Nombre de usuario',
          soloAlCrear: true,
          min: 3,
          max: 50,
          pattern: { re: /^[a-z0-9_.-]+$/, mensaje: 'Minúsculas, números, punto, guion y guion bajo' },
        },
        {
          name: 'password',
          label: 'Contraseña inicial',
          type: 'password',
          soloAlCrear: true,
          min: 10,
          max: 72,
          ayuda: 'Mínimo 10 caracteres con mayúscula, minúscula y número.',
        },
        { name: 'rol', label: 'Rol', type: 'select', options: ROLES_OPC },
      ],
      toForm: (r) => ({ rol: r.rol }),
      detalle: [
        { label: 'Empleado', value: (r) => `${r.nombre} (id ${r.id_empleado})` },
        { label: 'Cargo', value: (r) => r.cargo },
        { label: 'Correo', value: (r) => r.correo },
        { label: 'Sede', value: (r) => nombreDe(sedes, r.id_sede) },
        { label: 'Rol', value: (r) => ROL_LABEL[r.rol] },
        { label: 'Estado del empleado', value: (r) => <StatusBadge estado={r.estado_empleado} /> },
        { label: 'Creado', value: (r) => formatDateTime(r.fecha_creacion) },
      ],
      extra: (r, escribir) => (escribir ? <RestablecerPassword usuario={r} /> : null),
    }),
    [sedes],
  );
  return <ResourcePage key="usuarios" config={config} />;
}

// ---------------------------------------------------------------- empleados
function EmpleadosPage() {
  const sedes = useOpcionesSedes();
  const config: ResourceConfig<Empleado> = useMemo(
    () => ({
      id: 'empleados',
      dominio: 'identidad',
      endpoint: '/identidad/empleados',
      titulo: 'Empleados',
      descripcion: 'Personal por sede. Inactivar un empleado impide que sus usuarios inicien sesión.',
      singular: 'Empleado',
      rowKey: (r) => r.id_empleado,
      nombre: (r) => r.nombre_completo,
      subtitulo: (r) => `${r.cargo} · ${nombreDe(sedes, r.id_sede)}`,
      buscar: 'Buscar por nombre, documento o correo',
      defaultSort: 'id_empleado',
      columns: [
        {
          id: 'id',
          header: 'Id',
          sortKey: 'id_empleado',
          cell: ({ row }) => <Mono>{row.original.id_empleado}</Mono>,
        },
        {
          id: 'nombre',
          header: 'Nombre',
          sortKey: 'nombre',
          enableHiding: false,
          cell: ({ row }) => <span className="font-medium">{row.original.nombre_completo}</span>,
        },
        {
          id: 'documento',
          header: 'Documento',
          cell: ({ row }) => <Mono>{row.original.num_documento}</Mono>,
        },
        { id: 'cargo', header: 'Cargo', sortKey: 'cargo', cell: ({ row }) => row.original.cargo },
        {
          id: 'sede',
          header: 'Sede',
          sortKey: 'id_sede',
          cell: ({ row }) => nombreDe(sedes, row.original.id_sede),
        },
        { id: 'correo', header: 'Correo', hidden: true, cell: ({ row }) => row.original.correo },
        estadoCol,
      ],
      filtros: [
        { name: 'id_sede', label: 'Sede', options: sedes },
        { name: 'estado', label: 'Estado', options: ESTADOS },
      ],
      fields: [
        { name: 'num_documento', label: 'Número de documento', soloAlCrear: true, min: 3, max: 20 },
        { name: 'nombre_completo', label: 'Nombre completo', min: 3, max: 150 },
        { name: 'cargo', label: 'Cargo', min: 2, max: 50 },
        { name: 'correo', label: 'Correo', type: 'email', max: 120 },
        { name: 'id_sede', label: 'Sede', type: 'select', options: sedes },
      ],
      toForm: (r) => ({ ...r, id_sede: String(r.id_sede) }),
      detalle: [
        { label: 'Documento', value: (r) => r.num_documento },
        { label: 'Cargo', value: (r) => r.cargo },
        { label: 'Correo', value: (r) => r.correo },
        { label: 'Sede', value: (r) => nombreDe(sedes, r.id_sede) },
      ],
    }),
    [sedes],
  );
  return <ResourcePage key="empleados" config={config} />;
}

// ---------------------------------------------------------------- auditoría
const ACCIONES = ['LOGIN', 'SELECT', 'INSERT', 'UPDATE', 'DELETE'];

function AuditoriaPage() {
  const { state, update, apiQuery } = useTableState({ sort: '-fecha_hora', pageSize: 50 });
  const lista = useQuery({
    queryKey: ['identidad', 'auditoria', apiQuery],
    queryFn: ({ signal }) => api<Page<Auditoria>>(`/identidad/auditoria?${apiQuery}`, { signal }),
    placeholderData: keepPreviousData,
  });
  const columns: Column<Auditoria>[] = [
    {
      id: 'fecha',
      header: 'Fecha y hora',
      sortKey: 'fecha_hora',
      cell: ({ row }) => <span className="tabular-nums">{formatDateTime(row.original.fecha_hora)}</span>,
    },
    {
      id: 'usuario',
      header: 'Usuario',
      sortKey: 'usuario',
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.nombre_usuario}</div>
          <div className="text-[12px] text-fg-muted">
            {ROL_LABEL[row.original.rol as Usuario['rol']] ?? row.original.rol}
          </div>
        </div>
      ),
    },
    {
      id: 'accion',
      header: 'Acción',
      sortKey: 'accion',
      cell: ({ row }) => <Mono>{row.original.accion}</Mono>,
    },
    {
      id: 'objeto',
      header: 'Objeto',
      sortKey: 'objeto',
      cell: ({ row }) => (
        <span className="font-mono text-[12.5px] break-all">{row.original.objeto_consultado}</span>
      ),
    },
  ];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Auditoría de accesos</h1>
        <p className="mt-1 text-sm text-fg-muted">
          Inicios de sesión, escrituras y lecturas de módulos sensibles (reportes e identidad). Solo lectura.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="search">
        <Input
          type="search"
          placeholder="Usuario"
          defaultValue={state.filtros.usuario ?? ''}
          onBlur={(e) => update({ usuario: e.currentTarget.value })}
          onKeyDown={(e) => e.key === 'Enter' && update({ usuario: e.currentTarget.value })}
          className="w-44"
          aria-label="Usuario"
        />
        <Select
          value={state.filtros.accion ?? ''}
          onChange={(e) => update({ accion: e.target.value })}
          aria-label="Acción"
          className="w-40"
        >
          <option value="">Acción: todas</option>
          {ACCIONES.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </Select>
        <Input
          placeholder="Objeto (p. ej. reportes:)"
          defaultValue={state.filtros.objeto ?? ''}
          onBlur={(e) => update({ objeto: e.currentTarget.value })}
          onKeyDown={(e) => e.key === 'Enter' && update({ objeto: e.currentTarget.value })}
          className="w-56"
          aria-label="Objeto"
        />
        <label className="flex items-center gap-1.5 text-[12.5px] text-fg-muted">
          Desde
          <Input
            type="date"
            defaultValue={state.filtros.desde ?? ''}
            onChange={(e) => update({ desde: e.currentTarget.value })}
            className="w-40"
          />
        </label>
        <label className="flex items-center gap-1.5 text-[12.5px] text-fg-muted">
          Hasta
          <Input
            type="date"
            defaultValue={state.filtros.hasta ?? ''}
            onChange={(e) => update({ hasta: e.currentTarget.value })}
            className="w-40"
          />
        </label>
      </div>
      {lista.isError ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          {mensajeError(lista.error, 'No se pudo cargar la auditoría.')}
        </div>
      ) : null}
      <DataTable
        id="auditoria"
        columns={columns}
        page={lista.data}
        loading={lista.isFetching}
        sort={state.sort}
        onSort={(sort) => update({ sort })}
        onPage={(page) => update({ page }, false)}
        onPageSize={(pageSize) => update({ pageSize })}
        rowKey={(r) => r.id_auditoria}
      />
    </div>
  );
}

export function AdministracionRoutes() {
  return (
    <Routes>
      <Route index element={<Navigate to="usuarios" replace />} />
      <Route path="usuarios" element={<UsuariosPage />} />
      <Route path="empleados" element={<EmpleadosPage />} />
      <Route path="auditoria" element={<AuditoriaPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
