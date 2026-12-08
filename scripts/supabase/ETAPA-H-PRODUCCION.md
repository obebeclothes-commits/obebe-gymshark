# Etapa H — Pasar checkout a producción (obebe.store)

Prerrequisito: Etapa G verificada (pedido pagado + guía Skydropx).

## 1. Publicar frontend

Subir a GitHub (`main`) al menos:

- `checkout.html`
- `checkout-exito.html` / `checkout-error.html` / `checkout-pendiente.html`
- `obebe-checkout.js`
- `obebe-checkout-shipping-config.js`
- `productos.js` / `script.js` (botón carrito → checkout)

Con GitHub Pages + Cloudflare, obebe.store debe servir `https://obebe.store/checkout.html`.

## 2. Secret `SITE_URL`

En Supabase → Edge Functions → Secrets:

| Secret | Valor producción |
|--------|------------------|
| `SITE_URL` | `https://obebe.store` |

(Quitar o no usar `http://127.0.0.1:5500` en prod.)

## 3. Mercado Pago **producción**

1. [Developers MP](https://www.mercadopago.com.mx/developers/panel) → tu app  
2. **Credenciales de producción** → Access Token  
3. Secret `MP_ACCESS_TOKEN` = ese token (reemplaza el de prueba)  
4. Webhook sigue en:  
   `https://yueajorzawaanubgekpm.supabase.co/functions/v1/mp-webhook`  
   Topics: orders (y/o payment)  
5. Confirma que `MP_WEBHOOK_SECRET` coincide con la firma del webhook de esa app

## 4. Smoke test producción (con cuidado)

1. Carrito real pequeño en `https://obebe.store`  
2. Checkout → cotizar (solo tarifas a domicilio) → pagar con dinero real  
3. Verificar SQL: `pagado`, stock, `envios.numero_guia`  
4. Si la guía falla por créditos Skydropx, el pedido igual debe quedar pagado; reintentar `create-shipment`

## 5. Rollback rápido

Si algo falla en pagos reales: vuelve a poner el Access Token de **prueba** en `MP_ACCESS_TOKEN` y avisa en la tienda / deshabilita el botón de checkout temporalmente.
