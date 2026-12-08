-- Recuperar pago aprobado en MP que quedó cancelado sin bajar stock.
-- Folio: OBE-20261208-0006 · ítem inventario 1568 · qty 1
-- Ejecutar en SQL Editor.

begin;

-- 1) Marcar pagado
update public.pedidos
set
  estado = 'pagado',
  mp_status = 'processed',
  mp_payment_id = coalesce(nullif(mp_payment_id, ''), '192991557081'),
  updated_at = now()
where folio = 'OBE-20261208-0006'
  and estado in ('cancelado', 'pendiente_pago', 'cotizado');

-- 2) Bajar stock (idempotente por clave)
select public.ajustar_inventario_stock(
  p_inventario_fila_id := 1568,
  p_delta := -1,
  p_stock_absoluto := null,
  p_tipo_movimiento := 'venta_online',
  p_referencia := 'OBE-20261208-0006',
  p_usuario := 'recuperacion_manual',
  p_user_id := null,
  p_idempotency_key := 'online-recuperacion-OBE-20261208-0006-1568',
  p_allow_negative := false
) as stock_result;

update public.pedidos
set inventario_descontado = true, updated_at = now()
where folio = 'OBE-20261208-0006';

-- 3) Verificar
select folio, estado, mp_status, inventario_descontado
from public.pedidos
where folio = 'OBE-20261208-0006';

select (celdas->>2) as stock_actual
from public.inventario_filas
where id = 1568;

commit;

-- 4) Después: generar guía (Edge Function create-shipment con service role)
-- POST { "folio": "OBE-20261208-0006" }
