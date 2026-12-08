-- Verificar pago de prueba OBE-20261208-0006
-- Pegar en Supabase → SQL Editor → Run

-- 1) Pedido
select
  id,
  folio,
  estado,
  mp_status,
  mp_order_id,
  mp_payment_id,
  inventario_descontado,
  subtotal_centavos,
  envio_centavos,
  total_centavos,
  skydropx_quotation_id,
  skydropx_rate_id,
  paqueteria,
  servicio_envio,
  cliente_nombre,
  cliente_email,
  created_at,
  updated_at
from public.pedidos
where folio = 'OBE-20261208-0006';

-- 2) Ítems + stock actual de inventario
select
  i.nombre,
  i.talla,
  i.color,
  i.cantidad,
  i.inventario_fila_id,
  i.precio_unitario_centavos,
  (f.celdas ->> 2) as stock_actual_celda
from public.pedido_items i
left join public.inventario_filas f on f.id = i.inventario_fila_id
join public.pedidos p on p.id = i.pedido_id
where p.folio = 'OBE-20261208-0006';

-- 3) Envío / guía
select
  e.id,
  e.estado,
  e.numero_guia,
  e.etiqueta_url,
  e.rastreo_url,
  e.paqueteria,
  e.servicio,
  e.skydropx_shipment_id,
  e.skydropx_rate_id,
  e.error_mensaje,
  e.created_at,
  e.updated_at
from public.envios e
join public.pedidos p on p.id = e.pedido_id
where p.folio = 'OBE-20261208-0006';

-- 4) Eventos de pago (webhook)
select
  evento_id,
  tipo,
  resultado,
  created_at
from public.pagos_eventos pe
join public.pedidos p on p.id = pe.pedido_id
where p.folio = 'OBE-20261208-0006'
order by pe.created_at desc;

-- 5) Movimientos de stock ligados al folio
select
  m.id,
  m.inventario_fila_id,
  m.delta,
  m.stock_anterior,
  m.stock_nuevo,
  m.tipo_movimiento,
  m.referencia,
  m.created_at
from public.inventario_movimientos m
where m.referencia = 'OBE-20261208-0006'
   or m.idempotency_key like 'online-%'
order by m.created_at desc
limit 20;
