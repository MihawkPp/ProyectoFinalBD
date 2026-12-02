-- Q07: Pedidos con saldo pendiente de pago (subconsulta + LEFT JOIN)
SELECT pv.id_sede, s.nombre AS sede, pv.id_pedido, c.nombre_completo AS cliente,
  pv.fecha_pedido, pv.estado AS estado_pedido, pv.total_registrado,
  COALESCE(pag.total_pagado, 0.00) AS total_pagado,
  ROUND((pv.total_registrado - COALESCE(pag.total_pagado, 0.00))::numeric, 2) AS saldo_pendiente
FROM fdw_ventas.pedidos_venta pv
JOIN fdw_catalogo.sedes s ON s.id_sede = pv.id_sede
JOIN fdw_catalogo.clientes c ON c.id_cliente = pv.id_cliente
LEFT JOIN (
  SELECT id_sede, id_pedido, SUM(valor) AS total_pagado
  FROM fdw_ventas.pagos WHERE estado = 'CONFIRMADO'
  GROUP BY id_sede, id_pedido
) pag ON pag.id_sede = pv.id_sede AND pag.id_pedido = pv.id_pedido
WHERE pv.estado NOT IN ('ANULADO')
  AND (pv.total_registrado - COALESCE(pag.total_pagado, 0.00)) > 0
ORDER BY saldo_pendiente DESC
LIMIT 15;
