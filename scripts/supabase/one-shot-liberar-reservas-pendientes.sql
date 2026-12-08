-- Libera stock bloqueado por pedidos online que quedaron en pendiente_pago
-- (pago de prueba fallido / abandonado). Ejecutar en SQL Editor de Supabase.

begin;

-- 1) Ver qué hay reservado ahora
select
  p.id,
  p.folio,
  p.estado,
  p.cliente_email,
  p.reserva_hasta,
  p.mp_status,
  p.created_at,
  i.inventario_fila_id,
  i.nombre,
  i.cantidad
from public.pedidos p
join public.pedido_items i on i.pedido_id = p.id
where p.estado = 'pendiente_pago'
order by p.created_at desc;

-- 2) Cancelar todos los pendiente_pago (libera reserva de stock)
update public.pedidos
set
  estado = 'cancelado',
  mp_status = coalesce(nullif(mp_status, ''), 'cancelado_manual'),
  updated_at = now(),
  notas = trim(coalesce(notas, '') || ' | cancelado_manual_liberar_stock')
where estado = 'pendiente_pago';

-- 3) Comprobar que ya no hay reservas activas
select public.stock_reservado_por_fila(683) as reservado_fila_683_si_aplica;

commit;
