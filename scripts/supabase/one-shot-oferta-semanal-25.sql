-- One-shot (corregido): columna Y = retail * 0.75
-- Parsea precios MX: $1.100 = 1100, $715 = 715

begin;

create or replace function pg_temp.parse_precio_mx(raw text)
returns numeric
language plpgsql
as $$
declare
  t text;
begin
  t := coalesce(raw, '');
  t := regexp_replace(t, '[\$\s]', '', 'g');
  t := trim(t);
  if t is null or t = '' then
    return 0;
  end if;

  -- Miles con punto: 1.100 / 1.100,50
  if t ~ '^\d{1,3}(\.\d{3})+(,\d+)?$' then
    t := replace(replace(t, '.', ''), ',', '.');
  elsif t ~ '^\d+,\d{1,2}$' then
    t := replace(t, ',', '.');
  else
    t := replace(t, ',', '');
  end if;

  t := regexp_replace(t, '[^0-9.\-]', '', 'g');
  if t is null or t = '' or t = '.' or t = '-' then
    return 0;
  end if;

  begin
    return t::numeric;
  exception when others then
    return 0;
  end;
end;
$$;

do $$
declare
  r record;
  c jsonb;
  retail numeric;
  oferta numeric;
  n int := 0;
begin
  for r in
    select id, celdas
    from public.inventario_filas
    for update
  loop
    c := coalesce(r.celdas, '[]'::jsonb);
    if jsonb_typeof(c) <> 'array' then
      c := '[]'::jsonb;
    end if;

    while jsonb_array_length(c) < 29 loop
      c := c || to_jsonb(''::text);
    end loop;

    retail := pg_temp.parse_precio_mx(c->>7);
    if retail is null or retail <= 0 then
      continue;
    end if;

    oferta := round(retail * 0.75, 2);
    -- Guardar sin decimales basura si es entero
    if oferta = trunc(oferta) then
      c := jsonb_set(c, '{24}', to_jsonb(trunc(oferta)::text), true);
    else
      c := jsonb_set(c, '{24}', to_jsonb(oferta::text), true);
    end if;

    update public.inventario_filas
    set celdas = c,
        updated_at = now()
    where id = r.id;

    n := n + 1;
  end loop;

  raise notice 'Oferta semanal 25%% aplicada a % filas', n;
end $$;

commit;

select
  id,
  celdas->>1 as articulo,
  celdas->>7 as precio_retail,
  celdas->>24 as oferta_semanal,
  celdas->>2 as stock
from public.inventario_filas
where nullif(trim(celdas->>24), '') is not null
  and (
    celdas->>7 like '%,%'
    or celdas->>7 like '%.%'
    or celdas->>7 like '$1%'
  )
order by id
limit 20;
