-- =============================================================================
-- OBEBE · ETAPA D — Rollback
-- Elimina tablas/funciones de pedidos online. NO toca inventario ni ventas.
-- =============================================================================

begin;

drop function if exists public.siguiente_folio_pedido();
drop function if exists public.stock_reservado_por_fila(bigint);

drop table if exists public.envios;
drop table if exists public.pagos_eventos;
drop table if exists public.pedido_items;
drop table if exists public.pedidos;

commit;
