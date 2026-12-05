# Sistema de diseño

Guía de la interfaz. Los tokens viven en `web/src/styles/index.css`; los componentes base en `web/src/components/ui/`.

## Principios

1. **Sobria y rápida.** Fondo neutro cálido, superficies blancas, un solo color de acento. Nada de degradados en la aplicación (solo en el panel de marca del login).
2. **Densidad cómoda.** Texto base de 14 px, filas de 36 px (`h-9`), separación de 16–24 px entre bloques.
3. **El color significa algo.** El acento marca navegación activa y acciones primarias. Los estados usan siempre el mismo mapa semántico.
4. **Accesible por defecto.** Contraste AA, foco visible (`outline` de 2 px con `--ring`), navegación completa por teclado y etiquetas ARIA.

## Tokens

| Token                                                | Uso                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------- |
| `bg`, `surface`, `surface-2`                         | fondo de la app, tarjetas y paneles, zonas hundidas o hover               |
| `border`, `border-strong`                            | divisores y bordes de controles                                           |
| `fg`, `fg-muted`, `fg-subtle`                        | texto principal, secundario y de apoyo                                    |
| `accent`, `accent-hover`, `accent-soft`, `accent-fg` | verde petróleo (`oklch(0.5 0.09 185)`): botón primario, ítem activo, foco |
| `success`, `warning`, `danger`, `info` (+ `-soft`)   | estados                                                                   |

El modo oscuro redefine los mismos tokens bajo `.dark`. El tema se elige entre Claro, Oscuro, Sistema (respeta `prefers-color-scheme`) y **Lara**; se aplica antes de pintar para evitar parpadeo y se recuerda en el navegador.

**Modo Lara** (`.lara`): la identidad de la marca. Base clara y cálida (fondo crema, superficies blancas), acento naranja (`oklch(0.545 0.18 40)`), rojo del logo para `danger` y la paleta del guacamayo (verde, amarillo, azul) para los estados. Añade una franja de 3 px con el degradado del logo bajo el encabezado (`.marca-franja`) y tiñe el panel de marca del login (`--hero-*`). En este modo, el login muestra el logo (`web/public/marca/lara-logo.webp`) y el menú lateral cambia la «P» por el guacamayo (`lara-guacamayo.webp`) con el nombre «Lara · Alegría al mejor precio». Todos los pares de texto cumplen WCAG AA (ver el comentario en `index.css`). Como solo redefine tokens, cualquier componente nuevo que use los tokens semánticos queda bien en los cuatro temas: **no use colores fijos** (`text-white`, `bg-[oklch(...)]`) fuera del panel de marca.

**Forma:** radios de 6, 8, 10 y 12 px (controles 8, tarjetas 12). **Sombras:** `shadow-sm` en tarjetas y `shadow-md` en menús, diálogos y hover. **Tipografía:** Inter Variable con cifras tabulares (`tnum`), títulos de página de 22 px semibold y de tarjeta de 15 px.

## Estados (mapa único)

`web/src/lib/status.ts` define el tono de cada estado del dominio. `StatusBadge` lo aplica en toda la app.

| Tono    | Estados                                                 |
| ------- | ------------------------------------------------------- |
| success | ACTIVO, ENTREGADO, APROBADA, RECIBIDA, COMPLETA, INSERT |
| info    | CONFIRMADO, EMITIDA, UPDATE                             |
| accent  | DESPACHADO, DESPACHADA, LOGIN                           |
| warning | PENDIENTE, SOLICITADA, PARCIAL, CRITICO                 |
| danger  | ANULADO, RECHAZADO, RECHAZADA, AGOTADO, DELETE          |
| neutral | INACTIVO, CANCELADA, SELECT                             |

## Componentes base

`Button` (primary, secondary, ghost, danger y link; tamaños sm, md, lg e icon; `loading`), `Input`, `Label`, `FieldError`, `Card`, `Badge`, `StatusBadge`, `Skeleton`, `Kbd` y `Dropdown*` (Radix). El diseño del layout sigue este esquema:

- **Barra lateral** de 240 px, contraíble a 68 px con tooltips. Se agrupa en General, Operación, Análisis y Sistema, y solo muestra los módulos que permite el rol.
- **Cabecera** fija con buscador (Ctrl+K), selector de sede (solo ADMINISTRADOR, GERENCIA y AUDITOR), notificaciones y menú de usuario (perfil, tema, cerrar sesión).
- **Migas de pan** en todas las páginas salvo Inicio.
- **Aviso «Conectando con la base de datos…»** cuando una petición tarda más de 3 s.

## Formato

Moneda COP sin decimales (`formatCOP`), números con separador `es-CO`, fechas `dd/MM/yyyy` y horas en `America/Bogota` (`@empresa/shared/format`). El dinero llega como texto desde la API y no se opera con `float` en la web.
