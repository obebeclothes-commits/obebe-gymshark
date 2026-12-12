-- Vista pública del catálogo: expone solo lo necesario de AA/AB (apartados).
--   AA (26): nunca el nombre del cliente; solo 'APARTADO' si tiene algún valor.
--   AB (27): solo si es un número (piezas apartadas).
-- La tienda resta AB al stock; si AA tiene valor y AB está vacío, resta 1.
-- Siguen vacíos: 11–14 costos/margen, 18 faltante, 25 auditoría.
create or replace view public.inventario_publico
with (security_invoker = false) as
select
  f.id,
  (
    select coalesce(jsonb_agg(elem order by ord), '[]'::jsonb)
    from (
      select
        g.ord,
        case
          when g.ord in (11, 12, 13, 14, 18, 25) then to_jsonb(''::text)
          when g.ord = 26 then to_jsonb(
            case when btrim(coalesce(f.celdas ->> 26, '')) <> '' then 'APARTADO' else '' end
          )
          when g.ord = 27 then to_jsonb(
            case when btrim(coalesce(f.celdas ->> 27, '')) ~ '^[0-9]+$'
              then btrim(f.celdas ->> 27) else '' end
          )
          when g.ord < coalesce(jsonb_array_length(f.celdas), 0)
            then coalesce(f.celdas -> g.ord, to_jsonb(''::text))
          else to_jsonb(''::text)
        end as elem
      from generate_series(0, 28) as g(ord)
    ) x
  ) as celdas
from public.inventario_filas f;

comment on view public.inventario_publico is
  'Catálogo para la tienda: sin costos ni auditoría; AA/AB solo como indicador de apartado.';

grant select on public.inventario_publico to anon, authenticated;
grant select on public.inventario_publico to service_role;
