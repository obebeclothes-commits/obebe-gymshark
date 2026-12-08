# Etapa G — Guía Skydropx al pagar (acciones manuales)

Prerequisitos: Etapa F (pago MP) funcionando; secrets Skydropx ya cargados.

## 1. Secrets / config

Ya deben existir:

- `SKYDROPX_CLIENT_ID`
- `SKYDROPX_CLIENT_SECRET`
- `SKYDROPX_API_BASE` (opcional)

Para pruebas locales del **retorno** de MP (evitar 404 de GitHub):

| Secret | Valor local |
|--------|-------------|
| `SITE_URL` | `http://127.0.0.1:5500` |

## 2. Desplegar

```powershell
.\deploy-create-shipment.ps1
```

Despliega:

- `create-shipment` — compra guía con el `rate_id` del pedido
- `mp-webhook` — tras marcar `pagado`, llama a `create-shipment`

## 3. Flujo

1. Checkout cotiza → elige tarifa → paga en MP  
2. Webhook → `pedidos.estado = pagado` + baja stock  
3. `create-shipment` → Skydropx genera guía  
4. Tabla `envios`: `numero_guia`, `etiqueta_url`, `estado = creado`  
5. Pedido pasa a `enviado` si hay guía/rastreo  

## 4. Reintentar guía a mano (si el pago quedó pagado sin guía)

**No pegues esto en el SQL Editor.** Es una llamada HTTP: usa PowerShell, Postman o curl.

PowerShell (reemplaza `TU_SERVICE_ROLE_KEY` — Project Settings → API → `service_role`):

```powershell
$Key = "TU_SERVICE_ROLE_KEY"
Invoke-RestMethod `
  -Method POST `
  -Uri "https://yueajorzawaanubgekpm.supabase.co/functions/v1/create-shipment" `
  -Headers @{ Authorization = "Bearer $Key"; apikey = $Key } `
  -ContentType "application/json" `
  -Body '{"folio":"OBE-20261208-0006"}'
```

Postman: método POST, misma URL, Headers `Authorization: Bearer …` y `apikey: …`, Body raw JSON `{"folio":"OBE-20261208-0006"}`.

## 5. Liberar reservas viejas (si aún bloquean stock)

**Cuidado:** no cancelar un folio que acabas de pagar en MP (el webhook puede tardar). Excluye folios recientes:

```sql
update public.pedidos
set estado = 'cancelado', updated_at = now()
where estado = 'pendiente_pago'
  and created_at < now() - interval '2 hours';
```

## 6. Verificar pedido de prueba

```sql
select folio, estado, mp_status, inventario_descontado, skydropx_rate_id
from public.pedidos
order by created_at desc
limit 10;

select e.pedido_id, e.estado as envio_estado, e.numero_guia, e.etiqueta_url, e.error_mensaje
from public.envios e
order by e.created_at desc
limit 10;

-- Por folio (evitar "estado ambiguous" si hay JOIN con pedidos):
select e.estado, e.numero_guia, e.etiqueta_url, e.error_mensaje
from public.envios e
join public.pedidos p on p.id = e.pedido_id
where p.folio = 'OBE-20261208-0006';
```

## 7. Qué falta después

Ver **Etapa H** → `ETAPA-H-PRODUCCION.md` (publicar frontend, `SITE_URL`, token MP de producción).  
(Opcional) panel admin para ver guías / reimprimir etiqueta.
