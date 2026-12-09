-- One-shot: marcar vendida la ref 239 (DEVANT SEAMLESS LONG SLEEVE T-SHIRT).
-- Ejecutar en Supabase → SQL Editor → Run.

begin;

update public.inventario_filas
set
  celdas = jsonb_set(
    jsonb_set(
      coalesce(celdas, '[]'::jsonb),
      '{2}',
      to_jsonb('0'::text),
      true
    ),
    '{8}',
    to_jsonb('0'::text),
    true
  ),
  updated_at = now()
where nullif(trim(celdas->>0), '') in ('239', '239.0')
  and coalesce(nullif(trim(celdas->>2), ''), '0')::numeric > 0;

commit;

select
  id,
  celdas->>0 as ref,
  celdas->>1 as articulo,
  celdas->>2 as stock,
  celdas->>3 as talla,
  celdas->>4 as color,
  celdas->>7 as precio
from public.inventario_filas
where nullif(trim(celdas->>0), '') in ('239', '239.0');
