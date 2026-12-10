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

const RESERVA_MINUTOS = 40;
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

const ESTADOS_MX = new Set([
  "Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas",
  "Chihuahua", "Ciudad de México", "Coahuila", "Colima", "Durango", "Estado de México",
  "Guanajuato", "Guerrero", "Hidalgo", "Jalisco", "Michoacán", "Morelos", "Nayarit",
  "Nuevo León", "Oaxaca", "Puebla", "Querétaro", "Quintana Roo", "San Luis Potosí",
  "Sinaloa", "Sonora", "Tabasco", "Tamaulipas", "Tlaxcala", "Veracruz", "Yucatán", "Zacatecas",
]);

const PESO_G_POR_TIPO: Record<string, number> = {
  pants: 500, pant: 500, pantalon: 500, "pantalón": 500,
  "t-shirt": 180, tshirt: 180, playera: 180, sudadera: 600, hoodie: 600, hoodies: 600,
  "compression shirt": 180, compression: 180, gorra: 100, cap: 100, jacket: 800, chamarra: 800,
  jogger: 500, joggers: 500, leggings: 150, "long sleeve": 300, longsleeve: 300,
  short: 250, shorts: 250, sweater: 500, "tank top": 200, tank: 200, tenis: 1000, sneakers: 1000,
  top: 300, "mujer:accesorios": 400, accesorios: 400, accesorio: 400, bag: 1000, bolsa: 1000,
  "crop top": 150, croptop: 150, dress: 150, vestido: 150, "mujer:gorra": 200, "mujer:hoodie": 800,
  "sport bra": 150, sportbra: 150, bra: 150, straps: 100, strap: 100, "mujer:t-shirt": 180,
  "mujer:top": 200, "tops de mujer": 120, "top mujer": 120,
};

function pesoGramosDesdeTipo(tipo: string): number {
  const t = String(tipo || "").trim().toLowerCase();
  if (!t) return 250;
  if (PESO_G_POR_TIPO[t] != null) return PESO_G_POR_TIPO[t];
  for (const key of Object.keys(PESO_G_POR_TIPO)) {
    if (t.includes(key)) return PESO_G_POR_TIPO[key];
  }
  return 250;
}

function clientIp(req: Request): string {
  const cf = String(req.headers.get("cf-connecting-ip") || "").trim();
  if (cf) return cf.slice(0, 80);
  const real = String(req.headers.get("x-real-ip") || "").trim();
  if (real) return real.slice(0, 80);
  const xff = String(req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return (xff || "unknown").slice(0, 80);
}

function soloDigitos(v: unknown): string {
  return String(v || "").replace(/\D/g, "");
}

function cpDeCotizacion(body: Record<string, unknown>): string {
  const bags = [body, body.quotation, body.data].filter((x) => x && typeof x === "object") as Record<string, unknown>[];
  for (const bag of bags) {
    const addr = (bag.address_to || bag.addressTo) as Record<string, unknown> | undefined;
    if (!addr || typeof addr !== "object") continue;
    const cp = soloDigitos(addr.postal_code || addr.postalCode || addr.zip_code || addr.zip).slice(0, 5);
    if (cp) return cp;
  }
  return "";
}

function pesoDeCotizacion(body: Record<string, unknown>): number | null {
  const bags = [body, body.quotation, body.data].filter((x) => x && typeof x === "object") as Record<string, unknown>[];
  for (const bag of bags) {
    const parcels = bag.parcels || bag.packages;
    if (!Array.isArray(parcels) || !parcels[0] || typeof parcels[0] !== "object") continue;
    const w = Number((parcels[0] as Record<string, unknown>).weight);
    if (Number.isFinite(w) && w > 0) return w;
  }
  return null;
}

const VINCULO_PREFIJO = "envq_";
const VINCULO_MAX_MS = 6 * 60 * 60 * 1000;

async function vinculoCotizacion(
  quotationId: string,
): Promise<{ cp: string; pesoKg: number } | null> {
  if (!quotationId) return null;
  const sb = adminClient();
  const { data, error } = await sb
    .from("admin_modulos_blob")
    .select("payload,updated_at")
    .eq("module_key", VINCULO_PREFIJO + quotationId)
    .maybeSingle();
  if (error || !data) return null;
  const payload = (data.payload && typeof data.payload === "object"
    ? data.payload
    : {}) as Record<string, unknown>;
  const cp = soloDigitos(payload.cp).slice(0, 5);
  const pesoKg = Number(payload.pesoKg);
  const creado = new Date(String(payload.creadoEn || data.updated_at || "")).getTime();
  if (!/^\d{5}$/.test(cp) || !(pesoKg > 0)) return null;
  if (!creado || Date.now() - creado > VINCULO_MAX_MS) return null;
  return { cp, pesoKg };
}

async function validarTarifaEnvio(
  quotationId: string,
  rateId: string,
  esperado: { cp: string; pesoKg: number },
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
  // El GET de Skydropx trae tarifas y paquetes, no el address_to.
  // El CP y el peso quedan guardados al cotizar.
  const vinculo = await vinculoCotizacion(quotationId);
  const cpApi = cpDeCotizacion(body as Record<string, unknown>);
  const pesoApi = pesoDeCotizacion(body as Record<string, unknown>);
  if (cpApi && vinculo && cpApi !== vinculo.cp) {
    console.warn("create-order cotizacion cp api distinto del guardado");
    return { ok: false, error: "La cotización no corresponde a este destino. Vuelve a cotizar." };
  }
  const cpCot = cpApi || vinculo?.cp || "";
  if (!cpCot || cpCot !== esperado.cp) {
    console.warn("create-order cotizacion cp", cpCot ? "distinto" : (vinculo ? "distinto" : "ausente"));
    return { ok: false, error: "La cotización no corresponde a este destino. Vuelve a cotizar." };
  }
  const pesoCot = vinculo?.pesoKg ?? pesoApi;
  if (pesoCot == null || Math.abs(pesoCot - esperado.pesoKg) > 0.05) {
    console.warn("create-order cotizacion peso", pesoCot ?? "ausente", esperado.pesoKg);
    return { ok: false, error: "La cotización no corresponde al paquete. Vuelve a cotizar." };
  }
  if (pesoApi != null && vinculo && Math.abs(pesoApi - vinculo.pesoKg) > 0.05) {
    console.warn("create-order cotizacion peso api distinto del guardado");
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
    console.error("create-order falta MP_ACCESS_TOKEN");
    return json(req, { ok: false, error: "Pagos no disponibles" }, 503);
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

    const tel = telefono.replace(/\D/g, "").slice(0, 15);
    if (!nombre || nombre.length > 120) return json(req, { ok: false, error: "Nombre obligatorio" }, 400);
    if (!email || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(req, { ok: false, error: "Correo inválido" }, 400);
    }
    if (tel.length !== 10) return json(req, { ok: false, error: "Teléfono inválido" }, 400);
    if (calle.length < 2 || calle.length > 80 || !numero || numero.length > 20) {
      return json(req, { ok: false, error: "Calle y número son obligatorios" }, 400);
    }
    if (!/^\d{5}$/.test(cp) || !colonia || colonia.length > 80 || !municipio || municipio.length > 80) {
      return json(req, { ok: false, error: "Destino incompleto" }, 400);
    }
    if (!ESTADOS_MX.has(estado)) return json(req, { ok: false, error: "Estado inválido" }, 400);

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

    const sb = adminClient();
    const esPreview = body?.preview === true;
    const { data: cupoOk, error: cupoErr } = await sb.rpc("consumir_cupo", {
      p_clave: (esPreview ? "preview:" : "create:") + clientIp(req),
      p_ventana_seg: 600,
      p_max: esPreview ? 20 : 8,
    });
    if (cupoErr) {
      console.error("create-order cupo", cupoErr.message);
      return json(req, { ok: false, error: "Servicio no disponible" }, 503);
    }
    if (cupoOk !== true) {
      return json(req, { ok: false, error: "Demasiados intentos. Espera unos minutos." }, 429);
    }

    const ahoraIso = new Date().toISOString();
    await sb
      .from("pedidos")
      .update({ estado: "expirado", updated_at: ahoraIso, mp_status: "reserva_expirada" })
      .eq("estado", "pendiente_pago")
      .lt("reserva_hasta", ahoraIso);

    const ids = lineas.map((l) => l.inventarioFilaId);
    const { data: filas, error: filasErr } = await sb
      .from("inventario_filas")
      .select("id,celdas")
      .in("id", ids);
    if (filasErr) {
      console.error("create-order inventario", filasErr.message);
      return json(req, { ok: false, error: "No se pudo crear el pedido" }, 500);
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
        console.error("create-order reserva", resErr.message);
        return json(req, { ok: false, error: "No se pudo crear el pedido" }, 500);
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

    let gramos = 0;
    for (const r of ready) gramos += pesoGramosDesdeTipo(r.tipo) * r.cantidad;
    const pesoKgReal = Math.max(0.1, Math.round((gramos / 1000) * 1000) / 1000);
    const pesoKgApi = Math.max(1, Math.ceil(pesoKgReal * 1000) / 1000);
    const tarifa = await validarTarifaEnvio(
      String(envioIn.quotationId || ""),
      String(envioIn.rateId || ""),
      { cp, pesoKg: pesoKgApi },
    );
    if (!tarifa.ok) return json(req, { ok: false, error: tarifa.error }, 400);

    const subtotalCentavos = ready.reduce(
      (s, r) => s + r.precio_unitario_centavos * r.cantidad,
      0,
    );
    const envioCentavos = toCentavos(tarifa.total);
    const totalCentavos = subtotalCentavos + envioCentavos;
    if (totalCentavos <= 0) {
      return json(req, { ok: false, error: "Total inválido" }, 400);
    }

    if (body?.preview === true) {
      return json(req, {
        ok: true,
        preview: true,
        subtotal: fromCentavos(subtotalCentavos),
        envio: fromCentavos(envioCentavos),
        total: fromCentavos(totalCentavos),
        lineas: ready.map((r) => ({
          nombre: r.nombre,
          cantidad: r.cantidad,
          precio: fromCentavos(r.precio_unitario_centavos),
          regla: r.regla_precio,
        })),
      });
    }

    const reservaHasta = new Date(Date.now() + RESERVA_MINUTOS * 60_000).toISOString();
    const { data: creado, error: crearErr } = await sb.rpc("crear_pedido_online", {
      p: {
        items: ready.map((r) => ({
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
        })),
        envio_centavos: envioCentavos,
        cliente_nombre: nombre,
        cliente_email: email,
        cliente_telefono: tel,
        dest_calle: calle,
        dest_numero: numero,
        dest_colonia: colonia,
        dest_municipio: municipio,
        dest_estado: estado,
        dest_cp: cp,
        quotation_id: String(envioIn.quotationId || ""),
        rate_id: String(envioIn.rateId || ""),
        paqueteria: tarifa.provider,
        servicio: tarifa.service,
        peso_kg: pesoKgReal,
        reserva_hasta: reservaHasta,
      },
    });
    if (crearErr) {
      console.error("create-order rpc", crearErr.message);
      return json(req, { ok: false, error: "No se pudo crear el pedido" }, 500);
    }
    const row = (creado || {}) as Record<string, unknown>;
    if (row.ok !== true) {
      return json(
        req,
        { ok: false, error: String(row.error || "No se pudo crear el pedido") },
        Number(row.status) || 409,
      );
    }
    const folio = String(row.folio || "");
    const pedidoId = Number(row.pedido_id);
    const accesoToken = String(row.acceso_token || "");
    if (!folio || !(pedidoId > 0) || !accesoToken) {
      return json(req, { ok: false, error: "No se pudo crear el pedido" }, 500);
    }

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
      console.error("create-order mp", mpRes.status);
      return json(req, { ok: false, error: "No se pudo abrir el pago" }, 502);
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
      accesoToken,
      total: fromCentavos(totalCentavos),
      subtotal: fromCentavos(subtotalCentavos),
      envio: fromCentavos(envioCentavos),
      checkoutUrl: String(mpBody.checkout_url),
      reservaHasta,
    });
  } catch (e) {
    console.error("create-order", e instanceof Error ? e.message : "error");
    return json(req, { ok: false, error: "No se pudo crear el pedido" }, 500);
  }
});
