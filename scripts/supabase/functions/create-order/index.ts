/**
 * Crea pedido online + orden Mercado Pago (Checkout Pro Orders API).
 *
 * Despliegue:
 *   supabase functions deploy create-order --no-verify-jwt --project-ref yueajorzawaanubgekpm
 *
 * Secrets:
 *   MP_ACCESS_TOKEN
 *   SITE_URL (opcional; default https://obebe.store)
 *   SKYDROPX_* (para revalidar tarifa de envío)
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const IDX = {
  nombre: 1,
  stock: 2,
  talla: 3,
  color: 4,
  tipo: 5,
  marca: 6,
  precio: 7,
  precioMayoreo20: 15,
  mayoreoFlag: 17,
  segmento: 19,
  precioMayoreo50: 21,
  ofertaSemanal: 24,
};

const RESERVA_MINUTOS = 25;
const FACTOR_OFERTA = 0.75;
const FACTOR_10OFF = 0.9;

type DestinoIn = {
  nombre?: string;
  telefono?: string;
  email?: string;
  calle?: string;
  numero?: string;
  colonia?: string;
  municipio?: string;
  estado?: string;
  codigoPostal?: string;
};

type ItemIn = {
  inventarioFilaId?: number;
  cantidad?: number;
};

type EnvioIn = {
  quotationId?: string;
  rateId?: string;
  total?: number;
  provider?: string;
  service?: string;
  pesoKg?: number;
};

function allowedOrigins(): string[] {
  const fromEnv = String(Deno.env.get("SITE_URL") || "")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);
  return Array.from(
    new Set([
      "https://obebe.store",
      "https://www.obebe.store",
      "http://localhost:5500",
      "http://127.0.0.1:5500",
      ...fromEnv,
    ]),
  );
}

function originPermitido(origin: string): boolean {
  if (!origin) return false;
  if (allowedOrigins().includes(origin)) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    if (host === "obebe.store" || host.endsWith(".obebe.store")) return true;
    if (host === "localhost" || host === "127.0.0.1") return true;
  } catch {
    /* ignore */
  }
  return false;
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") || "";
  const ok = originPermitido(origin) ? origin : "https://obebe.store";
  return {
    "Access-Control-Allow-Origin": ok,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, accept, prefer",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(req: Request, data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

function adminClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

function siteBase(req: Request, body?: Record<string, unknown>): string {
  // 1) El checkout puede mandar returnBase (ej. http://127.0.0.1:5500)
  const fromBody = String(body?.returnBase || "").trim().replace(/\/$/, "");
  if (fromBody && originPermitido(fromBody)) return fromBody;

  // 2) Origin / Referer de la petición (localhost al probar en local)
  const origin = (req.headers.get("Origin") || "").trim().replace(/\/$/, "");
  if (origin && originPermitido(origin)) return origin;
  const referer = req.headers.get("Referer") || "";
  try {
    const u = new URL(referer);
    if (originPermitido(u.origin)) return u.origin.replace(/\/$/, "");
  } catch {
    /* ignore */
  }

  // 3) Secret SITE_URL o producción
  const raw = String(Deno.env.get("SITE_URL") || "https://obebe.store")
    .split(",")[0]
    .trim()
    .replace(/\/$/, "");
  return raw || "https://obebe.store";
}

function parseMoney(raw: unknown): number {
  const s = String(raw ?? "")
    .replace(/[^0-9.,-]/g, "")
    .replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function toCentavos(pesos: number): number {
  return Math.round((Number(pesos) || 0) * 100);
}

function fromCentavos(c: number): string {
  return (Math.max(0, c) / 100).toFixed(2);
}

function celda(arr: unknown[], i: number): string {
  return String(arr?.[i] ?? "").trim();
}

function flagSi(raw: string): boolean {
  const t = raw.toLowerCase();
  return t === "1" || t === "si" || t === "sí" || t === "true" || t === "yes" || t === "x";
}

type PrecioCalc = {
  unitPesos: number;
  retailPesos: number;
  regla: "retail" | "oferta" | "mayoreo20" | "mayoreo50" | "10off";
};

function precioUnitario(
  celdas: unknown[],
  totalPiezas: number,
): PrecioCalc {
  const retail = parseMoney(celda(celdas, IDX.precio));
  const p20 = parseMoney(celda(celdas, IDX.precioMayoreo20));
  const p50 = parseMoney(celda(celdas, IDX.precioMayoreo50));
  const tieneMayoreo = flagSi(celda(celdas, IDX.mayoreoFlag)) || p20 > 0 || p50 > 0;
  const ofertaRaw = celda(celdas, IDX.ofertaSemanal);
  const ofertaSheet = parseMoney(ofertaRaw);
  const oferta =
    ofertaSheet > 0
      ? ofertaSheet
      : flagSi(ofertaRaw) && retail > 0
      ? Math.round(retail * FACTOR_OFERTA * 100) / 100
      : 0;

  if (totalPiezas >= 50 && p50 > 0) {
    return { unitPesos: p50, retailPesos: retail, regla: "mayoreo50" };
  }
  if (totalPiezas >= 20 && p20 > 0) {
    return { unitPesos: p20, retailPesos: retail, regla: "mayoreo20" };
  }
  if (tieneMayoreo && (p20 > 0 || p50 > 0)) {
    // Tiene precio +20/+50 pero no alcanza umbral → retail
    if (oferta > 0 && oferta < retail) {
      return { unitPesos: oferta, retailPesos: retail, regla: "oferta" };
    }
    return { unitPesos: retail, retailPesos: retail, regla: "retail" };
  }
  // Sin mayoreo tabular: 10% off si hay ≥1 pieza (regla online), oferta gana si es menor
  const diez = retail > 0 ? Math.round(retail * FACTOR_10OFF * 100) / 100 : 0;
  if (oferta > 0 && oferta < retail && (diez <= 0 || oferta <= diez)) {
    return { unitPesos: oferta, retailPesos: retail, regla: "oferta" };
  }
  if (diez > 0 && diez < retail) {
    return { unitPesos: diez, retailPesos: retail, regla: "10off" };
  }
  return { unitPesos: retail, retailPesos: retail, regla: "retail" };
}

function skydropxBase(): string {
  return String(Deno.env.get("SKYDROPX_API_BASE") || "https://api-pro.skydropx.com")
    .trim()
    .replace(/\/$/, "");
}

async function tokenSkydropx(): Promise<string | null> {
  const clientId = Deno.env.get("SKYDROPX_CLIENT_ID") || "";
  const clientSecret = Deno.env.get("SKYDROPX_CLIENT_SECRET") || "";
  if (!clientId || !clientSecret) return null;
  const res = await fetch(`${skydropxBase()}/api/v1/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "client_credentials",
      scope: "default",
    }),
  });
  const body = await res.json().catch(() => ({}));
  return res.ok && body?.access_token ? String(body.access_token) : null;
}

async function validarTarifaEnvio(
  quotationId: string,
  rateId: string,
): Promise<{ ok: true; total: number; provider: string; service: string } | { ok: false; error: string }> {
  if (!quotationId || !rateId) {
    return { ok: false, error: "Falta cotización / tarifa de envío" };
  }
  const token = await tokenSkydropx();
  if (!token) {
    return { ok: false, error: "Skydropx no configurado para validar envío" };
  }
  const res = await fetch(
    `${skydropxBase()}/api/v1/quotations/${encodeURIComponent(quotationId)}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    },
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: `No se pudo revalidar cotización (${res.status})` };
  }
  const rates = Array.isArray(body?.rates) ? body.rates : [];
  const rate = rates.find((r: Record<string, unknown>) => String(r?.id || "") === rateId);
  if (!rate || rate.success !== true) {
    return { ok: false, error: "La tarifa elegida ya no es válida; vuelve a cotizar" };
  }
  const total = Number(rate.total ?? rate.amount ?? 0);
  if (!(total > 0)) {
    return { ok: false, error: "Tarifa de envío sin monto" };
  }
  return {
    ok: true,
    total,
    provider: String(rate.provider_display_name || rate.provider_name || ""),
    service: String(rate.provider_service_name || ""),
  };
}

function uuid(): string {
  return crypto.randomUUID();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, { ok: false, error: "Método no permitido" }, 405);
  }

  const mpToken = Deno.env.get("MP_ACCESS_TOKEN") || "";
  if (!mpToken) {
    return json(req, { ok: false, error: "Falta secret MP_ACCESS_TOKEN" }, 503);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const destino = (body?.destino || {}) as DestinoIn;
    const itemsIn = Array.isArray(body?.items) ? (body.items as ItemIn[]) : [];
    const envioIn = (body?.envio || {}) as EnvioIn;

    const nombre = String(destino.nombre || "").trim();
    const email = String(destino.email || "").trim().toLowerCase();
    const telefono = String(destino.telefono || "").trim();
    const calle = String(destino.calle || "").trim();
    const numero = String(destino.numero || "").trim();
    const colonia = String(destino.colonia || "").trim();
    const municipio = String(destino.municipio || "").trim();
    const estado = String(destino.estado || "").trim();
    const cp = String(destino.codigoPostal || "").replace(/\D/g, "").slice(0, 5);

    if (!nombre) return json(req, { ok: false, error: "Nombre obligatorio" }, 400);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(req, { ok: false, error: "Correo inválido" }, 400);
    }
    if (!/^\d{5}$/.test(cp) || !colonia || !municipio || !estado) {
      return json(req, { ok: false, error: "Destino incompleto" }, 400);
    }

    const itemsReq = itemsIn
      .map((it) => ({
        inventarioFilaId: Number(it.inventarioFilaId) || 0,
        cantidad: Math.max(1, Math.min(99, Number(it.cantidad) || 1)),
      }))
      .filter((it) => it.inventarioFilaId > 0);

    if (!itemsReq.length) {
      return json(req, { ok: false, error: "Carrito vacío" }, 400);
    }

    // Fusionar mismas filas
    const merged = new Map<number, number>();
    for (const it of itemsReq) {
      merged.set(it.inventarioFilaId, (merged.get(it.inventarioFilaId) || 0) + it.cantidad);
    }
    const lineas = Array.from(merged.entries()).map(([inventarioFilaId, cantidad]) => ({
      inventarioFilaId,
      cantidad,
    }));
    const totalPiezas = lineas.reduce((s, l) => s + l.cantidad, 0);

    const tarifa = await validarTarifaEnvio(
      String(envioIn.quotationId || ""),
      String(envioIn.rateId || ""),
    );
    if (!tarifa.ok) return json(req, { ok: false, error: tarifa.error }, 400);

    const sb = adminClient();

    // Liberar reservas vencidas y reintentos del mismo correo (pago abandonado / fallido).
    const ahoraIso = new Date().toISOString();
    await sb
      .from("pedidos")
      .update({
        estado: "expirado",
        updated_at: ahoraIso,
        mp_status: "reserva_expirada",
      })
      .eq("estado", "pendiente_pago")
      .lt("reserva_hasta", ahoraIso);

    await sb
      .from("pedidos")
      .update({
        estado: "cancelado",
        updated_at: ahoraIso,
        mp_status: "reintento_cliente",
      })
      .eq("estado", "pendiente_pago")
      .eq("cliente_email", email);

    const ids = lineas.map((l) => l.inventarioFilaId);
    const { data: filas, error: filasErr } = await sb
      .from("inventario_filas")
      .select("id,celdas")
      .in("id", ids);
    if (filasErr) {
      return json(req, { ok: false, error: filasErr.message }, 500);
    }
    const byId = new Map<number, unknown[]>();
    for (const f of filas || []) {
      byId.set(Number(f.id), Array.isArray(f.celdas) ? f.celdas : []);
    }

    type LineaReady = {
      inventarioFilaId: number;
      cantidad: number;
      nombre: string;
      talla: string;
      color: string;
      marca: string;
      tipo: string;
      segmento: string;
      precio_unitario_centavos: number;
      precio_retail_centavos: number;
      regla_precio: PrecioCalc["regla"];
    };

    const ready: LineaReady[] = [];
    for (const l of lineas) {
      const celdas = byId.get(l.inventarioFilaId);
      if (!celdas) {
        return json(
          req,
          { ok: false, error: `Producto ${l.inventarioFilaId} no encontrado` },
          400,
        );
      }
      const stockFisico = Math.max(0, parseInt(celda(celdas, IDX.stock), 10) || 0);
      const { data: reservadoRaw, error: resErr } = await sb.rpc("stock_reservado_por_fila", {
        p_inventario_fila_id: l.inventarioFilaId,
      });
      if (resErr) {
        return json(req, { ok: false, error: resErr.message }, 500);
      }
      const reservado = Number(reservadoRaw) || 0;
      const disponible = stockFisico - reservado;
      if (l.cantidad > disponible) {
        const nom = celda(celdas, IDX.nombre) || `SKU ${l.inventarioFilaId}`;
        return json(
          req,
          {
            ok: false,
            error: `Stock insuficiente de ${nom} (disponible ${Math.max(0, disponible)})`,
          },
          409,
        );
      }
      const precio = precioUnitario(celdas, totalPiezas);
      if (!(precio.unitPesos > 0)) {
        return json(
          req,
          { ok: false, error: `Sin precio válido para ${celda(celdas, IDX.nombre) || l.inventarioFilaId}` },
          400,
        );
      }
      ready.push({
        inventarioFilaId: l.inventarioFilaId,
        cantidad: l.cantidad,
        nombre: celda(celdas, IDX.nombre) || "Producto",
        talla: celda(celdas, IDX.talla),
        color: celda(celdas, IDX.color),
        marca: celda(celdas, IDX.marca),
        tipo: celda(celdas, IDX.tipo),
        segmento: celda(celdas, IDX.segmento),
        precio_unitario_centavos: toCentavos(precio.unitPesos),
        precio_retail_centavos: toCentavos(precio.retailPesos),
        regla_precio: precio.regla,
      });
    }

    const subtotalCentavos = ready.reduce(
      (s, r) => s + r.precio_unitario_centavos * r.cantidad,
      0,
    );
    const envioCentavos = toCentavos(tarifa.total);
    const totalCentavos = subtotalCentavos + envioCentavos;
    if (totalCentavos <= 0) {
      return json(req, { ok: false, error: "Total inválido" }, 400);
    }

    const { data: folioData, error: folioErr } = await sb.rpc("siguiente_folio_pedido");
    if (folioErr || !folioData) {
      return json(req, { ok: false, error: folioErr?.message || "No se pudo generar folio" }, 500);
    }
    const folio = String(folioData);
    const reservaHasta = new Date(Date.now() + RESERVA_MINUTOS * 60_000).toISOString();

    const { data: pedidoRow, error: pedidoErr } = await sb
      .from("pedidos")
      .insert({
        folio,
        estado: "pendiente_pago",
        cliente_nombre: nombre,
        cliente_email: email,
        cliente_telefono: telefono,
        dest_calle: calle,
        dest_numero: numero,
        dest_colonia: colonia,
        dest_municipio: municipio,
        dest_estado: estado,
        dest_cp: cp,
        dest_pais: "MX",
        subtotal_centavos: subtotalCentavos,
        envio_centavos: envioCentavos,
        total_centavos: totalCentavos,
        moneda: "MXN",
        skydropx_quotation_id: String(envioIn.quotationId || ""),
        skydropx_rate_id: String(envioIn.rateId || ""),
        paqueteria: tarifa.provider,
        servicio_envio: tarifa.service,
        peso_kg: envioIn.pesoKg != null ? Number(envioIn.pesoKg) : null,
        reserva_hasta: reservaHasta,
        inventario_descontado: false,
      })
      .select("id,folio")
      .single();

    if (pedidoErr || !pedidoRow) {
      return json(req, { ok: false, error: pedidoErr?.message || "Error al crear pedido" }, 500);
    }

    const pedidoId = Number(pedidoRow.id);
    const itemsInsert = ready.map((r) => ({
      pedido_id: pedidoId,
      inventario_fila_id: r.inventarioFilaId,
      nombre: r.nombre,
      talla: r.talla,
      color: r.color,
      marca: r.marca,
      tipo: r.tipo,
      segmento: r.segmento,
      cantidad: r.cantidad,
      precio_unitario_centavos: r.precio_unitario_centavos,
      precio_retail_centavos: r.precio_retail_centavos,
      regla_precio: r.regla_precio,
    }));

    const { error: itemsErr } = await sb.from("pedido_items").insert(itemsInsert);
    if (itemsErr) {
      await sb.from("pedidos").update({ estado: "cancelado" }).eq("id", pedidoId);
      return json(req, { ok: false, error: itemsErr.message }, 500);
    }

    await sb.from("envios").insert({
      pedido_id: pedidoId,
      skydropx_quotation_id: String(envioIn.quotationId || ""),
      skydropx_rate_id: String(envioIn.rateId || ""),
      paqueteria: tarifa.provider,
      servicio: tarifa.service,
      costo_centavos: envioCentavos,
      estado: "pendiente",
    });

    const base = siteBase(req, body as Record<string, unknown>);
    const mpItems = [
      ...ready.map((r) => ({
        title: r.nombre.slice(0, 150),
        quantity: r.cantidad,
        unit_price: fromCentavos(r.precio_unitario_centavos),
      })),
      {
        title: `Envío ${tarifa.provider}`.slice(0, 150),
        quantity: 1,
        unit_price: fromCentavos(envioCentavos),
      },
    ];

    const mpPayload = {
      type: "online",
      processing_mode: "manual",
      capture_mode: "automatic_async",
      total_amount: fromCentavos(totalCentavos),
      external_reference: folio,
      expiration_time: "PT40M",
      description: `Pedido ${folio}`,
      payer: {
        email,
        ...(nombre ? { first_name: nombre.split(/\s+/)[0] || nombre } : {}),
      },
      items: mpItems,
      config: {
        online: {
          success_url: `${base}/checkout-exito.html?folio=${encodeURIComponent(folio)}`,
          failure_url: `${base}/checkout-error.html?folio=${encodeURIComponent(folio)}`,
          pending_url: `${base}/checkout-pendiente.html?folio=${encodeURIComponent(folio)}`,
          auto_return: "all",
        },
      },
    };

    const mpRes = await fetch("https://api.mercadopago.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${mpToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Idempotency-Key": uuid(),
      },
      body: JSON.stringify(mpPayload),
    });
    const mpBody = await mpRes.json().catch(() => ({}));
    if (!mpRes.ok || !mpBody?.id || !mpBody?.checkout_url) {
      await sb
        .from("pedidos")
        .update({
          estado: "cancelado",
          mp_status: `create_error_${mpRes.status}`,
          notas: JSON.stringify(mpBody).slice(0, 1800),
        })
        .eq("id", pedidoId);
      return json(
        req,
        {
          ok: false,
          error: `Mercado Pago ${mpRes.status}`,
          detail: mpBody?.message || mpBody?.error || mpBody,
          folio,
        },
        502,
      );
    }

    await sb
      .from("pedidos")
      .update({
        mp_order_id: String(mpBody.id),
        mp_status: String(mpBody.status || "created"),
        updated_at: new Date().toISOString(),
      })
      .eq("id", pedidoId);

    return json(req, {
      ok: true,
      folio,
      pedidoId,
      total: fromCentavos(totalCentavos),
      subtotal: fromCentavos(subtotalCentavos),
      envio: fromCentavos(envioCentavos),
      mpOrderId: String(mpBody.id),
      checkoutUrl: String(mpBody.checkout_url),
      reservaHasta,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json(req, { ok: false, error: msg }, 500);
  }
});
