-- OBEBE · ETAPA I — Pedidos online: folio único, reserva atómica, confirmación de pago
-- y baja lógica. Ejecutar una vez en el SQL Editor (producción).
-- No borra pedidos ni inventario.

begin;

alter table public.pedidos add column if not exists eliminado_en timestamptz;
alter table public.pedidos add column if not exists acceso_token text;

update public.pedidos
set acceso_token = md5(id::text || folio || random()::text || clock_timestamp()::text)
where acceso_token is null or length(trim(acceso_token)) < 16;

create index if not exists pedidos_email_estado_idx
  on public.pedidos (cliente_email, estado);

create index if not exists pedidos_activos_idx
  on public.pedidos (created_at desc)
  where eliminado_en is null;

-- Folio por secuencia. Borrar un pedido ya no reutiliza el número.
create sequence if not exists public.pedidos_folio_seq;

select setval(
  'public.pedidos_folio_seq',
  greatest(
    1000,
    coalesce((select max(id) from public.pedidos), 0) + 10
  ),
  true
);

create or replace function public.siguiente_folio_pedido()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dia text := to_char(timezone('America/Mexico_City', now()), 'YYYYMMDD');
  v_n bigint;
begin
  v_n := nextval('public.pedidos_folio_seq');
  return 'OBE-' || v_dia || '-' || lpad(v_n::text, 4, '0');
end;
$$;

revoke all on function public.siguiente_folio_pedido() from public, anon, authenticated;
grant execute on function public.siguiente_folio_pedido() to service_role;

-- Estado de guía "creando" para que dos procesos no compren dos etiquetas.
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.envios'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%pendiente%'
  loop
    execute format('alter table public.envios drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.envios
  add constraint envios_estado_check
  check (estado in (
    'pendiente', 'creando', 'creado', 'error', 'cancelado', 'en_transito', 'entregado'
  ));

do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.pedidos'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%pendiente_pago%'
  loop
    execute format('alter table public.pedidos drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.pedidos
  add constraint pedidos_estado_check
  check (estado in (
    'borrador', 'cotizado', 'pendiente_pago', 'pagado', 'cancelado',
    'expirado', 'enviado', 'entregado', 'reembolsado'
  ));

-- Cupo simple para cotizar / crear / confirmar.
create table if not exists public.api_cupos (
  clave text primary key,
  ventana_inicio timestamptz not null default now(),
  conteo integer not null default 0
);

alter table public.api_cupos enable row level security;
revoke all on table public.api_cupos from anon, authenticated;
grant all on table public.api_cupos to service_role;

create or replace function public.consumir_cupo(
  p_clave text,
  p_ventana_seg integer,
  p_max integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inicio timestamptz;
  v_conteo integer;
begin
  if p_clave is null or length(trim(p_clave)) < 3 then
    return false;
  end if;
  if p_ventana_seg < 10 or p_max < 1 then
    return false;
  end if;

  insert into public.api_cupos (clave, ventana_inicio, conteo)
  values (left(p_clave, 160), now(), 0)
  on conflict (clave) do nothing;

  select ventana_inicio, conteo
    into v_inicio, v_conteo
  from public.api_cupos
  where clave = left(p_clave, 160)
  for update;

  if v_inicio < now() - make_interval(secs => p_ventana_seg) then
    update public.api_cupos
      set ventana_inicio = now(), conteo = 1
      where clave = left(p_clave, 160);
    return true;
  end if;

  if v_conteo >= p_max then
    return false;
  end if;

  update public.api_cupos
    set conteo = conteo + 1
    where clave = left(p_clave, 160);
  return true;
end;
$$;

revoke all on function public.consumir_cupo(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consumir_cupo(text, integer, integer) to service_role;

-- Crea el pedido y reserva el stock en una sola transacción.
create or replace function public.crear_pedido_online(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_id bigint;
  v_qty integer;
  v_stock integer;
  v_reservado integer;
  v_raw text;
  v_folio text;
  v_token text;
  v_pedido_id bigint;
  v_ids bigint[] := '{}'::bigint[];
  v_sub integer := 0;
  v_envio integer := coalesce((p->>'envio_centavos')::integer, 0);
begin
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    return jsonb_build_object('ok', false, 'error', 'Carrito vacío');
  end if;
  if v_envio < 0 then
    return jsonb_build_object('ok', false, 'error', 'Envío inválido');
  end if;

  update public.pedidos
    set estado = 'expirado',
        mp_status = 'reserva_expirada',
        updated_at = now()
    where estado = 'pendiente_pago'
      and reserva_hasta is not null
      and reserva_hasta < now()
      and eliminado_en is null;

  for v_item in select value from jsonb_array_elements(p->'items')
  loop
    v_id := coalesce((v_item->>'inventario_fila_id')::bigint, 0);
    v_qty := coalesce((v_item->>'cantidad')::integer, 0);
    if v_id <= 0 or v_qty <= 0 or v_qty > 99 then
      return jsonb_build_object('ok', false, 'error', 'Artículo inválido');
    end if;
    v_ids := array_append(v_ids, v_id);
  end loop;

  perform 1
  from public.inventario_filas
  where id = any (v_ids)
  order by id
  for update;

  for v_item in select value from jsonb_array_elements(p->'items')
  loop
    v_id := (v_item->>'inventario_fila_id')::bigint;
    v_qty := (v_item->>'cantidad')::integer;
    select celdas->>2 into v_raw from public.inventario_filas where id = v_id;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'Producto no encontrado');
    end if;
    begin
      v_stock := greatest(0, coalesce(v_raw, '0')::integer);
    exception when others then
      v_stock := 0;
    end;
    v_reservado := public.stock_reservado_por_fila(v_id);
    if v_qty > v_stock - v_reservado then
      return jsonb_build_object('ok', false, 'error', 'Stock insuficiente', 'status', 409);
    end if;
    v_sub := v_sub + coalesce((v_item->>'precio_unitario_centavos')::integer, 0) * v_qty;
  end loop;

  if v_sub <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Total inválido');
  end if;

  v_folio := public.siguiente_folio_pedido();
  v_token := md5(v_folio || clock_timestamp()::text || random()::text || txid_current()::text);

  insert into public.pedidos (
    folio, estado, cliente_nombre, cliente_email, cliente_telefono,
    dest_calle, dest_numero, dest_colonia, dest_municipio, dest_estado, dest_cp, dest_pais,
    subtotal_centavos, envio_centavos, total_centavos, moneda,
    skydropx_quotation_id, skydropx_rate_id, paqueteria, servicio_envio, peso_kg,
    reserva_hasta, inventario_descontado, acceso_token
  ) values (
    v_folio, 'pendiente_pago',
    left(coalesce(p->>'cliente_nombre', ''), 120),
    left(coalesce(p->>'cliente_email', ''), 160),
    left(coalesce(p->>'cliente_telefono', ''), 20),
    left(coalesce(p->>'dest_calle', ''), 80),
    left(coalesce(p->>'dest_numero', ''), 20),
    left(coalesce(p->>'dest_colonia', ''), 80),
    left(coalesce(p->>'dest_municipio', ''), 80),
    left(coalesce(p->>'dest_estado', ''), 80),
    left(coalesce(p->>'dest_cp', ''), 5),
    'MX',
    v_sub, v_envio, v_sub + v_envio, 'MXN',
    left(coalesce(p->>'quotation_id', ''), 80),
    left(coalesce(p->>'rate_id', ''), 80),
    left(coalesce(p->>'paqueteria', ''), 80),
    left(coalesce(p->>'servicio', ''), 80),
    nullif(p->>'peso_kg', '')::numeric,
    coalesce((p->>'reserva_hasta')::timestamptz, now() + interval '40 minutes'),
    false,
    v_token
  )
  returning id into v_pedido_id;

  insert into public.pedido_items (
    pedido_id, inventario_fila_id, nombre, talla, color, marca, tipo, segmento,
    cantidad, precio_unitario_centavos, precio_retail_centavos, regla_precio
  )
  select
    v_pedido_id,
    (it->>'inventario_fila_id')::bigint,
    left(coalesce(it->>'nombre', 'Producto'), 180),
    left(coalesce(it->>'talla', ''), 40),
    left(coalesce(it->>'color', ''), 40),
    left(coalesce(it->>'marca', ''), 80),
    left(coalesce(it->>'tipo', ''), 80),
    left(coalesce(it->>'segmento', ''), 40),
    (it->>'cantidad')::integer,
    (it->>'precio_unitario_centavos')::integer,
    coalesce((it->>'precio_retail_centavos')::integer, 0),
    coalesce(it->>'regla_precio', 'retail')
  from jsonb_array_elements(p->'items') it;

  insert into public.envios (
    pedido_id, skydropx_quotation_id, skydropx_rate_id, paqueteria, servicio,
    costo_centavos, estado
  ) values (
    v_pedido_id,
    left(coalesce(p->>'quotation_id', ''), 80),
    left(coalesce(p->>'rate_id', ''), 80),
    left(coalesce(p->>'paqueteria', ''), 80),
    left(coalesce(p->>'servicio', ''), 80),
    v_envio,
    'pendiente'
  );

  return jsonb_build_object(
    'ok', true,
    'folio', v_folio,
    'pedido_id', v_pedido_id,
    'acceso_token', v_token,
    'subtotal_centavos', v_sub,
    'envio_centavos', v_envio,
    'total_centavos', v_sub + v_envio
  );
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'No se pudo reservar el pedido. Intenta de nuevo.');
end;
$$;

revoke all on function public.crear_pedido_online(jsonb) from public, anon, authenticated;
grant execute on function public.crear_pedido_online(jsonb) to service_role;

-- Confirma un pago ya verificado contra Mercado Pago. Una sola transacción.
create or replace function public.confirmar_pago_pedido(
  p_folio text,
  p_mp_order_id text,
  p_mp_payment_id text,
  p_mp_status text,
  p_evento_id text,
  p_monto_centavos integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos%rowtype;
  v_item record;
  v_mov jsonb;
  v_corto text := '';
begin
  select * into v_pedido
  from public.pedidos
  where folio = p_folio
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Pedido no encontrado');
  end if;

  if exists (
    select 1 from public.pagos_eventos
    where proveedor = 'mercadopago' and evento_id = p_evento_id
  ) then
    return jsonb_build_object('ok', true, 'already', true, 'estado', v_pedido.estado);
  end if;

  if v_pedido.estado in ('pagado', 'enviado', 'entregado') and v_pedido.inventario_descontado then
    return jsonb_build_object('ok', true, 'already', true, 'estado', v_pedido.estado);
  end if;

  if v_pedido.mp_order_id is not null
     and length(trim(v_pedido.mp_order_id)) > 0
     and v_pedido.mp_order_id <> p_mp_order_id then
    return jsonb_build_object('ok', false, 'error', 'La orden de pago no corresponde al pedido');
  end if;

  if p_monto_centavos is null or abs(p_monto_centavos - v_pedido.total_centavos) > 1 then
    return jsonb_build_object('ok', false, 'error', 'El monto pagado no coincide con el pedido');
  end if;

  if not v_pedido.inventario_descontado then
    for v_item in
      select inventario_fila_id, cantidad
      from public.pedido_items
      where pedido_id = v_pedido.id
    loop
      v_mov := public.ajustar_inventario_stock(
        v_item.inventario_fila_id,
        -v_item.cantidad,
        null,
        'venta_online',
        v_pedido.folio,
        'pago-online',
        null,
        'online-' || v_pedido.id || '-' || v_item.inventario_fila_id,
        false
      );
      if coalesce((v_mov->>'ok')::boolean, false) = false then
        v_corto := coalesce(v_mov->>'error', 'Stock insuficiente');
        exit;
      end if;
    end loop;
  end if;

  if v_corto <> '' then
    -- El pago sí entró. No se descuenta a medias: la función ajusta y, si falla, se revierte
    -- este descuento al salir con excepción controlada abajo solo si ya hubo cambios.
        raise exception using errcode = 'P0001', message = 'stock_insuficiente:' || v_corto;
  end if;

  update public.pedidos
    set estado = 'pagado',
        mp_order_id = coalesce(nullif(p_mp_order_id, ''), mp_order_id),
        mp_payment_id = coalesce(nullif(p_mp_payment_id, ''), mp_payment_id),
        mp_status = left(coalesce(p_mp_status, 'approved'), 40),
        inventario_descontado = true,
        eliminado_en = null,
        updated_at = now()
    where id = v_pedido.id;

  insert into public.pagos_eventos (evento_id, pedido_id, proveedor, tipo, payload, resultado)
  values (
    p_evento_id, v_pedido.id, 'mercadopago', 'order_paid',
    jsonb_build_object('folio', p_folio, 'mp_order_id', p_mp_order_id),
    jsonb_build_object('ok', true)
  );

  return jsonb_build_object('ok', true, 'already', false, 'estado', 'pagado', 'folio', v_pedido.folio);
exception
  when unique_violation then
    return jsonb_build_object('ok', true, 'already', true, 'estado', 'pagado');
  when others then
    if sqlerrm like 'stock_insuficiente:%' then
      perform 1 from public.pedidos where id = v_pedido.id for update;
      update public.pedidos
        set estado = 'pagado',
            mp_order_id = coalesce(nullif(p_mp_order_id, ''), mp_order_id),
            mp_payment_id = coalesce(nullif(p_mp_payment_id, ''), mp_payment_id),
            mp_status = left(coalesce(p_mp_status, 'approved'), 40),
            inventario_descontado = false,
            notas = left('PAGADO SIN STOCK: ' || sqlerrm, 500),
            eliminado_en = null,
            updated_at = now()
        where id = v_pedido.id;
      insert into public.pagos_eventos (evento_id, pedido_id, proveedor, tipo, payload, resultado)
      values (
        p_evento_id, v_pedido.id, 'mercadopago', 'order_paid_sin_stock',
        jsonb_build_object('folio', p_folio),
        jsonb_build_object('ok', false, 'error', sqlerrm)
      );
      return jsonb_build_object('ok', true, 'stock_ok', false, 'estado', 'pagado', 'folio', v_pedido.folio);
    end if;
    raise;
end;
$$;

revoke all on function public.confirmar_pago_pedido(text, text, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.confirmar_pago_pedido(text, text, text, text, text, integer)
  to service_role;

create or replace function public.registrar_reembolso_pedido(
  p_folio text,
  p_mp_status text,
  p_evento_id text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos%rowtype;
  v_item record;
  v_mov jsonb;
begin
  select * into v_pedido from public.pedidos where folio = p_folio for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Pedido no encontrado');
  end if;

  if exists (
    select 1 from public.pagos_eventos
    where proveedor = 'mercadopago' and evento_id = p_evento_id
  ) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  if v_pedido.inventario_descontado then
    for v_item in
      select inventario_fila_id, cantidad from public.pedido_items where pedido_id = v_pedido.id
    loop
      v_mov := public.ajustar_inventario_stock(
        v_item.inventario_fila_id, v_item.cantidad, null, 'devolucion',
        v_pedido.folio, 'reembolso-online', null,
        'refund-' || v_pedido.id || '-' || v_item.inventario_fila_id, true
      );
      if coalesce((v_mov->>'ok')::boolean, false) = false then
        raise exception 'No se pudo devolver stock';
      end if;
    end loop;
  end if;

  update public.pedidos
    set estado = 'reembolsado',
        mp_status = left(coalesce(p_mp_status, 'refunded'), 40),
        inventario_descontado = false,
        updated_at = now()
    where id = v_pedido.id;

  insert into public.pagos_eventos (evento_id, pedido_id, proveedor, tipo, payload, resultado)
  values (
    p_evento_id, v_pedido.id, 'mercadopago', 'refund',
    jsonb_build_object('folio', p_folio, 'status', p_mp_status),
    jsonb_build_object('ok', true)
  );

  return jsonb_build_object('ok', true, 'estado', 'reembolsado');
end;
$$;

revoke all on function public.registrar_reembolso_pedido(text, text, text) from public, anon, authenticated;
grant execute on function public.registrar_reembolso_pedido(text, text, text) to service_role;

commit;
