# Guía para el rol Auditor

Usted consulta todos los módulos en todas las sedes, sin crear ni modificar nada, y revisa la auditoría de accesos.

## Auditoría de accesos

Administración → Auditoría muestra quién hizo qué y cuándo. Es de solo lectura y nadie puede editarla.

- Se registran: inicios de sesión, todas las operaciones que crean o modifican datos, las consultas de Reportes y de Administración, y las preguntas hechas a este asistente (una entrada por mensaje, con objeto «asistente:/chat»).
- No se registran las consultas comunes de Catálogo, Inventario, Compras o Ventas.
- Filtros: usuario, acción, objeto (por ejemplo «reportes:») y fechas. Las acciones aparecen con su código: LOGIN (inicio de sesión), SELECT (consulta), INSERT (creación), UPDATE (actualización o cambio de estado) y DELETE (no se usa: nada se borra).

## Preguntas frecuentes

- **¿Puedo corregir un dato que encontré mal?** No; su rol es de consulta. Repórtelo a quien opera ese módulo o contacte al administrador del sistema.
- **¿Qué significa el objeto de una entrada?** Indica el módulo y la pantalla o acción usada.
- **¿Puedo exportar?** Los reportes de Reportes → Vistas corporativas se exportan con «Exportar CSV».
