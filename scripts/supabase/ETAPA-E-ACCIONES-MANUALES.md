# Etapa E — Cotización Skydropx (acciones manuales)

Prerequisitos: Etapa D aplicada (tablas pedidos / envíos) y folio de prueba OK.

## 1. Secrets en Supabase

Dashboard → **Project Settings → Edge Functions → Secrets** (o CLI `supabase secrets set`):

| Secret | Valor |
|--------|--------|
| `SKYDROPX_CLIENT_ID` | Client ID de Skydropx (Conexiones → API) |
| `SKYDROPX_CLIENT_SECRET` | Client Secret |
| `SKYDROPX_API_BASE` | Opcional. Default: `https://api-pro.skydropx.com` |

Sandbox: usa el host/credenciales de sandbox que indique Skydropx (no mezclar con prod).

## 2. Desplegar la función

Desde la raíz del repo (con `supabase login` o `SUPABASE_ACCESS_TOKEN`):

```powershell
.\deploy-shipping-quote.ps1
```

Equivale a:

```text
supabase functions deploy shipping-quote --no-verify-jwt --project-ref yueajorzawaanubgekpm
```

`--no-verify-jwt` es intencional: la cotización es pública; el secret de Skydropx queda solo en el servidor.

## 3. Probar cotización (curl / REST)

```http
POST https://yueajorzawaanubgekpm.supabase.co/functions/v1/shipping-quote
apikey: <SUPABASE_ANON_KEY>
Authorization: Bearer <SUPABASE_ANON_KEY>
Content-Type: application/json
```

```json
{
  "destino": {
    "codigoPostal": "76120",
    "estado": "Querétaro",
    "municipio": "Querétaro",
    "colonia": "Jurica"
  },
  "items": [
    { "inventarioFilaId": 1, "cantidad": 2 }
  ]
}
```

Respuesta esperada: `{ "ok": true, "rates": [ ... ], "quotationId": "..." }`.

Si falta secret: `503` con mensaje de `SKYDROPX_CLIENT_*`.

## 4. UI en la tienda

- Botón **Comprar Carrito** → `checkout.html`
- Formulario: CP, estado, municipio, colonia → **Cotizar envío**
- Lista de tarifas Skydropx (precio + días)
- Pago Mercado Pago: Etapa F (aún no)

Archivos: `checkout.html`, `obebe-checkout.js`, `obebe-checkout-shipping-config.js`.

## 5. Qué NO hace esta etapa

- No crea filas en `pedidos` / `envios`
- No cobra con Mercado Pago
- No genera guías Skydropx

## 6. Siguiente

**Etapa F** — `create-order` + Orders de Mercado Pago + webhook (ver `ETAPA-F-ACCIONES-MANUALES.md`).
