# Etapa D — Pedidos online (acciones manuales)

Prerequisitos: Etapas A–C aplicadas (Auth, RPC de stock, `inventarioFilaId` en carrito).

## 1. Ejecutar SQL

En Supabase → **SQL Editor**, pegar y Run:

`scripts/supabase/etapa-d-pedidos-online.sql`

Comprobar:

```sql
select to_regclass('public.pedidos') is not null as pedidos_ok;
select to_regclass('public.pedido_items') is not null as items_ok;
select to_regclass('public.pagos_eventos') is not null as pagos_ok;
select to_regclass('public.envios') is not null as envios_ok;

select public.siguiente_folio_pedido() as folio_ejemplo;
```

## 2. Config de envío (origen + pesos)

Ya está en el repo: `obebe-checkout-shipping-config.js`  
(remitente Daniel Rodriguez Flores, CP 76000 Centro Querétaro, pesos por tipo, mayoreo ≥20/≥50).

En la Etapa E (`shipping-quote`) esa config se leerá desde el backend / blob.

## 3. Qué NO hace esta etapa

- Aún no cotiza Skydropx
- Aún no cobra con Mercado Pago
- Aún no cambia el botón de WhatsApp del carrito

## 4. Siguiente

**Etapa E** — Edge Function `shipping-quote` + UI de CP/colonia en checkout (ver `ETAPA-E-ACCIONES-MANUALES.md`).

## Rollback

`scripts/supabase/etapa-d-pedidos-online-rollback.sql`
