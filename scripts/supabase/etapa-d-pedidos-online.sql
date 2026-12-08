-- =============================================================================
-- OBEBE · ETAPA D — Pedidos online (base para checkout + Skydropx + Mercado Pago)
-- Requiere Etapas A–C. Bitácora de stock: inventario_movimientos (Etapa B).
-- Rollback: etapa-d-pedidos-online-rollback.sql
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1) Pedidos
-- ---------------------------------------------------------------------------
create table if not exists public.pedidos (
  id bigint generated always as identity primary key,
  folio text not null unique,
  estado text not null default 'borrador'
    check (estado in (
      'borrador',
      'cotizado',
      'pendiente_pago',
      'pagado',
      'cancelado',
      'expirado',
      'enviado',
      'entregado'
    )),
  -- Comprador
  cliente_nombre text not null default '',
  cliente_email text not null default '',
  cliente_telefono text not null default '',
  -- Destino
  dest_calle text not null default '',
  dest_numero text not null default '',
  dest_colonia text not null default '',
  dest_municipio text not null default '',
  dest_estado text not null default '',
  dest_cp text not null default '',
  dest_referencia text not null default '',
  dest_pais text not null default 'MX',
  -- Montos (calculados en backend; el cliente no manda precios)
  subtotal_centavos integer not null default 0 check (subtotal_centavos >= 0),
  envio_centavos integer not null default 0 check (envio_centavos >= 0),
  total_centavos integer not null default 0 check (total_centavos >= 0),
  moneda text not null default 'MXN',
  -- Cotización / tarifa elegida (Skydropx)
  skydropx_quotation_id text null,
  skydropx_rate_id text null,
  paqueteria text not null default '',
  servicio_envio text not null default '',
  peso_kg numeric(10,3) null,
  -- Mercado Pago
  mp_order_id text null,
  mp_payment_id text null,
  mp_status text null,
  -- Reserva de inventario
  reserva_hasta timestamptz null,
  inventario_descontado boolean not null default false,
  -- Meta
  notas text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pedidos_estado_idx on public.pedidos (estado, created_at desc);
create index if not exists pedidos_reserva_idx
  on public.pedidos (reserva_hasta)
  where estado = 'pendiente_pago' and reserva_hasta is not null;
create index if not exists pedidos_mp_order_idx on public.pedidos (mp_order_id)
  where mp_order_id is not null;

comment on table public.pedidos is
  'Pedidos online de obebe.store. Montos en centavos MXN. Solo Edge Functions (service_role).';

alter table public.pedidos enable row level security;
revoke all on table public.pedidos from anon, authenticated;
grant all on table public.pedidos to service_role;

-- ---------------------------------------------------------------------------
-- 2) Ítems del pedido (snapshot comercial + FK a inventario)
-- ---------------------------------------------------------------------------
create table if not exists public.pedido_items (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references public.pedidos (id) on delete cascade,
  inventario_fila_id bigint not null references public.inventario_filas (id) on delete restrict,
  nombre text not null default '',
  talla text not null default '',
  color text not null default '',
  marca text not null default '',
  tipo text not null default '',
  segmento text not null default '',
  cantidad integer not null check (cantidad > 0),
  precio_unitario_centavos integer not null check (precio_unitario_centavos >= 0),
  precio_retail_centavos integer not null default 0 check (precio_retail_centavos >= 0),
  regla_precio text not null default 'retail'
    check (regla_precio in ('retail', 'oferta', 'mayoreo20', 'mayoreo50', '10off')),
  created_at timestamptz not null default now()
);

create index if not exists pedido_items_pedido_idx on public.pedido_items (pedido_id);
create index if not exists pedido_items_inv_idx on public.pedido_items (inventario_fila_id);

comment on table public.pedido_items is
  'Líneas de pedido online. precio_* calculado en backend; inventario_fila_id obligatorio.';

alter table public.pedido_items enable row level security;
revoke all on table public.pedido_items from anon, authenticated;
grant all on table public.pedido_items to service_role;

-- ---------------------------------------------------------------------------
-- 3) Eventos de pago (webhooks / idempotencia Mercado Pago)
-- ---------------------------------------------------------------------------
create table if not exists public.pagos_eventos (
  id bigint generated always as identity primary key,
  evento_id text not null,
  pedido_id bigint null references public.pedidos (id) on delete set null,
  proveedor text not null default 'mercadopago',
  tipo text not null default '',
  payload jsonb not null default '{}'::jsonb,
  resultado jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint pagos_eventos_evento_uidx unique (proveedor, evento_id)
);

create index if not exists pagos_eventos_pedido_idx on public.pagos_eventos (pedido_id, created_at desc);

comment on table public.pagos_eventos is
  'Bitácora e idempotencia de webhooks de pago.';

alter table public.pagos_eventos enable row level security;
revoke all on table public.pagos_eventos from anon, authenticated;
grant all on table public.pagos_eventos to service_role;

-- ---------------------------------------------------------------------------
-- 4) Envíos / guías Skydropx
-- ---------------------------------------------------------------------------
create table if not exists public.envios (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references public.pedidos (id) on delete cascade,
  skydropx_shipment_id text null,
  skydropx_quotation_id text null,
  skydropx_rate_id text null,
  paqueteria text not null default '',
  servicio text not null default '',
  costo_centavos integer not null default 0 check (costo_centavos >= 0),
  numero_guia text not null default '',
  etiqueta_url text not null default '',
  rastreo_url text not null default '',
  estado text not null default 'pendiente'
    check (estado in (
      'pendiente',
      'creado',
      'error',
      'cancelado',
      'en_transito',
      'entregado'
    )),
  error_mensaje text not null default '',
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists envios_pedido_uidx on public.envios (pedido_id);
create index if not exists envios_guia_idx on public.envios (numero_guia)
  where length(trim(numero_guia)) > 0;

comment on table public.envios is
  'Guías Skydropx ligadas 1:1 a un pedido online.';

alter table public.envios enable row level security;
revoke all on table public.envios from anon, authenticated;
grant all on table public.envios to service_role;

-- ---------------------------------------------------------------------------
-- 5) Reserva efectiva: stock disponible = físico − pedidos pendientes vigentes
-- ---------------------------------------------------------------------------
create or replace function public.stock_reservado_por_fila(p_inventario_fila_id bigint)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(i.cantidad), 0)::integer
  from public.pedido_items i
  join public.pedidos p on p.id = i.pedido_id
  where i.inventario_fila_id = p_inventario_fila_id
    and p.estado = 'pendiente_pago'
    and p.inventario_descontado = false
    and (p.reserva_hasta is null or p.reserva_hasta > now());
$$;

revoke all on function public.stock_reservado_por_fila(bigint) from public, anon, authenticated;
grant execute on function public.stock_reservado_por_fila(bigint) to service_role;

comment on function public.stock_reservado_por_fila is
  'Unidades reservadas por pedidos pendiente_pago no vencidos (sin descontar aún).';

-- ---------------------------------------------------------------------------
-- 6) Folio simple: OBE-YYYYMMDD-####
-- ---------------------------------------------------------------------------
create or replace function public.siguiente_folio_pedido()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dia text := to_char(timezone('America/Mexico_City', now()), 'YYYYMMDD');
  v_n integer;
begin
  select count(*)::integer + 1 into v_n
  from public.pedidos
  where folio like 'OBE-' || v_dia || '-%';
  return 'OBE-' || v_dia || '-' || lpad(v_n::text, 4, '0');
end;
$$;

revoke all on function public.siguiente_folio_pedido() from public, anon, authenticated;
grant execute on function public.siguiente_folio_pedido() to service_role;

commit;
