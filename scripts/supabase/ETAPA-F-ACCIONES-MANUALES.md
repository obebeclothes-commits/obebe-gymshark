# Etapa F — Pedido + Mercado Pago (acciones manuales)

Prerequisitos: Etapa E desplegada (`shipping-quote`) y cotización funcionando en checkout.

## 1. Secrets en Supabase

Dashboard → **Project Settings → Edge Functions → Secrets**:

| Secret | Valor |
|--------|--------|
| `MP_ACCESS_TOKEN` | Access Token de Mercado Pago (pruebas o producción) |
| `MP_WEBHOOK_SECRET` | Firma secreta del webhook (Your integrations → Webhooks) |
| `SITE_URL` | Opcional. Default `https://obebe.store`. Para local: `http://127.0.0.1:5500` |

Los Client ID/Secret de Skydropx ya deben existir (revalida la tarifa al crear el pedido).

### Dónde sacar el token MP

1. [Mercado Pago Developers](https://www.mercadopago.com.mx/developers/panel) → Tu aplicación  
2. **Credenciales de prueba** (para test) o **producción**  
3. Copia el **Access Token** → `MP_ACCESS_TOKEN`

## 2. Desplegar funciones

```powershell
.\deploy-create-order.ps1
```

Despliega:

- `create-order` — crea `pedidos` + `pedido_items` + orden MP → `checkout_url`
- `mp-webhook` — confirma pago y descuenta stock

## 3. Webhook en Mercado Pago

Your integrations → aplicación → **Webhooks → Configurar notificaciones**:

- URL producción:  
  `https://yueajorzawaanubgekpm.supabase.co/functions/v1/mp-webhook`
- Eventos: **Order (Mercado Pago)** / `orders` (y opcionalmente Payments)
- Copia la **firma secreta** → secret `MP_WEBHOOK_SECRET`

## 4. Probar en local

1. Servidor: `python -m http.server 5500`
2. Si las return URLs deben ser local, setea `SITE_URL=http://127.0.0.1:5500` y redespliega `create-order`
3. Carrito → checkout → cotizar → **Continuar al pago**
4. Paga con [tarjeta de prueba MP](https://www.mercadopago.com.mx/developers/es/docs/checkout-pro/additional-content/test-cards)
5. Debe volver a `checkout-exito.html` y el pedido quedar `pagado` (vía webhook)

## 5. Qué NO hace esta etapa

- No genera guía Skydropx (Etapa G)
- No publica la tienda a obebe.store (hay que subir archivos / GitHub)

## 6. Siguiente

**Etapa G** — Crear envío/guía Skydropx al confirmar pago (ver `ETAPA-G-ACCIONES-MANUALES.md`).
