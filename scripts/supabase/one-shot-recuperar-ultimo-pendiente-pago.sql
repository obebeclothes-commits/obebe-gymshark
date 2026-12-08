-- Recupera el pedido ONLINE más reciente en pendiente_pago (p. ej. cobro real sin webhook).
-- 1) Ejecuta el bloque DIAGNÓSTICO y revisa folio / ítems.
-- 2) Si coincide con el cobro de MP, ejecuta el bloque RECUPERAR.

-- ========== DIAGNÓSTICO ==========
select p.id, p.folio, p.estado, p.mp_status, p.mp_order_id, p.mp_payment_id,
       p.inventario_descontado, p.total_centavos, p.skydropx_rate_id,
       p.cliente_nombre, p.cliente_email, p.created_at
from public.pedidos p
where p.estado = 'pendiente_pago'
order by p.created_at desc
limit 5;

select pi.pedido_id, p.folio, pi.nombre, pi.cantidad, pi.inventario_fila_id,
       (f.celdas->>2) as stock_actual
from public.pedido_items pi
join public.pedidos p on p.id = pi.pedido_id
left join public.inventario_filas f on f.id = pi.inventario_fila_id
where p.estado = 'pendiente_pago'
order by p.created_at desc, pi.id;

select evento_id, tipo, pedido_id, created_at, resultado
from public.pagos_eventos
order by created_at desc
limit 15;

-- ========== RECUPERAR (descomenta y corre DESPUÉS de validar el folio) ==========
/*
do $$
declare
  v_pedido_id bigint;
  v_folio text;
  v_item record;
begin
  select id, folio into v_pedido_id, v_folio
  from public.pedidos
  where estado = 'pendiente_pago'
  order by created_at desc
  limit 1;

  if v_pedido_id is null then
    raise notice 'No hay pendiente_pago';
    return;
  end if;

  update public.pedidos
  set estado = 'pagado',
      mp_status = 'processed',
      updated_at = now()
  where id = v_pedido_id;

  for v_item in
    select inventario_fila_id, cantidad
    from public.pedido_items
    where pedido_id = v_pedido_id
  loop
    if v_item.inventario_fila_id is null or v_item.cantidad is null then
      continue;
    end if;
    perform public.ajustar_inventario_stock(
      v_item.inventario_fila_id,
      -v_item.cantidad,
      null,
      'venta_online',
      v_folio,
      'recuperacion_manual_prod',
      null,
      'online-recuperacion-' || v_folio || '-' || v_item.inventario_fila_id::text,
      false
    );
  end loop;

  update public.pedidos
  set inventario_descontado = true, updated_at = now()
  where id = v_pedido_id;

  raise notice 'Recuperado folio % (id %)', v_folio, v_pedido_id;
end $$;

select folio, estado, mp_status, inventario_descontado
from public.pedidos
where estado in ('pagado', 'enviado')
order by updated_at desc
limit 3;
*/
