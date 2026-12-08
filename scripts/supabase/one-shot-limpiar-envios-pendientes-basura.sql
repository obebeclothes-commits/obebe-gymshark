-- Limpia envíos huérfanos de pruebas: pendiente, sin guía ni etiqueta,
-- solo si el pedido ya está cancelado (no toca pagados/enviados ni pendiente_pago vivos).

-- 1) Ver qué se borraría
select e.id, p.folio, p.estado as pedido_estado, e.estado as envio_estado,
       e.numero_guia, e.etiqueta_url, e.created_at
from public.envios e
join public.pedidos p on p.id = e.pedido_id
where e.estado = 'pendiente'
  and coalesce(nullif(trim(e.numero_guia), ''), '') is null
  and coalesce(nullif(trim(e.etiqueta_url), ''), '') is null
  and p.estado = 'cancelado'
order by e.created_at;

-- 2) Borrar (descomenta y corre)
/*
delete from public.envios e
using public.pedidos p
where e.pedido_id = p.id
  and e.estado = 'pendiente'
  and coalesce(nullif(trim(e.numero_guia), ''), '') is null
  and coalesce(nullif(trim(e.etiqueta_url), ''), '') is null
  and p.estado = 'cancelado';
*/

-- 3) Verificar
select e.estado, count(*) 
from public.envios e
group by e.estado
order by 1;
