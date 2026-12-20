/**
 * Cotización de envío vía Skydropx (OAuth + quotations async).
 *
 * Despliegue:
 *   supabase functions deploy shipping-quote --no-verify-jwt --project-ref yueajorzawaanubgekpm
 *
 * Secrets (Dashboard → Edge Functions → Secrets):
 *   SKYDROPX_CLIENT_ID
 *   SKYDROPX_CLIENT_SECRET
 *   SKYDROPX_API_BASE (opcional; default https://api-pro.skydropx.com)
 *
 * Público (anon + apikey). No hardcodear secretos.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const IDX_INV_TIPO = 5;

const ORIGEN = {
  country_code: "MX",
  postal_code: "76000",
  area_level1: "Querétaro",
  area_level2: "Querétaro",
  area_level3: "Centro",
};

const PAQUETE_CM = { length: 30, width: 20, height: 10 };

const PESO_G_POR_TIPO: Record<string, number> = {
  pants: 500,
  pant: 500,
  pantalon: 500,
  pantalón: 500,
  "t-shirt": 180,
  tshirt: 180,
  playera: 180,
  sudadera: 600,
  hoodie: 600,
  hoodies: 600,
  "compression shirt": 180,
  compression: 180,
  gorra: 100,
  cap: 100,
  jacket: 800,
  chamarra: 800,
  jogger: 500,
  joggers: 500,
  leggings: 150,
  "long sleeve": 300,
  longsleeve: 300,
  short: 250,
  shorts: 250,
  sweater: 500,
  "tank top": 200,
  tank: 200,
  tenis: 1000,
  sneakers: 1000,
  top: 300,
  "mujer:accesorios": 400,
  accesorios: 400,
  accesorio: 400,
  bag: 1000,
  bolsa: 1000,
  "crop top": 150,
  croptop: 150,
  dress: 150,
  vestido: 150,
  "mujer:gorra": 200,
  "mujer:hoodie": 800,
  "sport bra": 150,
  sportbra: 150,
  bra: 150,
  straps: 100,
  strap: 100,
  "mujer:t-shirt": 180,
  "mujer:top": 200,
  "tops de mujer": 120,
  "top mujer": 120,
};

type DestinoIn = {
  codigoPostal?: string;
  estado?: string;
  municipio?: string;
  colonia?: string;
};

type ItemIn = {
  inventarioFilaId?: number;
  cantidad?: number;
  tipo?: string;
};

type TokenCache = { accessToken: string; expiresAtMs: number };

let tokenCache: TokenCache | null = null;

function allowedOrigins(): string[] {
  const fromEnv = String(Deno.env.get("SITE_URL") || "")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);
  const defaults = [
    "https://obebe.store",
    "https://www.obebe.store",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
  ];
  return Array.from(new Set([...defaults, ...fromEnv]));
}

function originPermitido(origin: string): boolean {
  if (!origin) return false;
  if (allowedOrigins().includes(origin)) return true;
  try {
    const u = new URL(origin);
    const host = u.hostname.toLowerCase();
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
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return createClient(url, key);
}

function clientIp(req: Request): string {
  const cf = String(req.headers.get("cf-connecting-ip") || "").trim();
  if (cf) return cf.slice(0, 80);
  const real = String(req.headers.get("x-real-ip") || "").trim();
  if (real) return real.slice(0, 80);
  const xff = String(req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return (xff || "unknown").slice(0, 80);
}

function skydropxBase(): string {
  return String(Deno.env.get("SKYDROPX_API_BASE") || "https://api-pro.skydropx.com")
    .trim()
    .replace(/\/$/, "");
}

function pesoGramosDesdeTipo(tipo: string): number {
  const t = String(tipo || "").trim().toLowerCase();
  if (!t) return 250;
  if (PESO_G_POR_TIPO[t] != null) return PESO_G_POR_TIPO[t];
  for (const key of Object.keys(PESO_G_POR_TIPO)) {
    if (t.includes(key)) return PESO_G_POR_TIPO[key];
  }
  return 250;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function obtenerTokenSkydropx(): Promise<string> {
  const now = Date.now();
  if (tokenCache && tokenCache.expiresAtMs > now + 60_000) {
    return tokenCache.accessToken;
  }
  const clientId = Deno.env.get("SKYDROPX_CLIENT_ID") || "";
  const clientSecret = Deno.env.get("SKYDROPX_CLIENT_SECRET") || "";
  if (!clientId || !clientSecret) {
    throw new Error("Faltan secrets SKYDROPX_CLIENT_ID / SKYDROPX_CLIENT_SECRET");
  }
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
  if (!res.ok || !body?.access_token) {
    throw new Error(
      `Skydropx OAuth ${res.status}: ${body?.error || body?.message || "sin access_token"}`,
    );
  }
  const expiresIn = Number(body.expires_in) || 7200;
  tokenCache = {
    accessToken: String(body.access_token),
    expiresAtMs: now + expiresIn * 1000,
  };
  return tokenCache.accessToken;
}

async function tiposDesdeInventario(
  ids: number[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (!ids.length) return map;
  const sb = adminClient();
  const { data, error } = await sb
    .from("inventario_publico")
    .select("id,celdas")
    .in("id", ids);
  if (error) throw new Error(`inventario_publico: ${error.message}`);
  for (const row of data || []) {
    const celdas = Array.isArray(row.celdas) ? row.celdas : [];
    const tipo = String(celdas[IDX_INV_TIPO] ?? "").trim();
    map.set(Number(row.id), tipo);
  }
  return map;
}

function normalizarDestino(d: DestinoIn) {
  const codigoPostal = String(d?.codigoPostal || "").replace(/\D/g, "").slice(0, 5);
  const estado = String(d?.estado || "").trim();
  const municipio = String(d?.municipio || "").trim();
  const colonia = String(d?.colonia || "").trim();
  if (!/^\d{5}$/.test(codigoPostal)) {
    return { error: "Código postal inválido (5 dígitos)" };
  }
  if (!estado || !municipio || !colonia) {
    return { error: "Estado, municipio y colonia son obligatorios" };
  }
  return {
    country_code: "MX",
    postal_code: codigoPostal,
    area_level1: estado,
    area_level2: municipio,
    area_level3: colonia,
  };
}

function mapRate(r: Record<string, unknown>) {
  const totalRaw = r.total ?? r.amount ?? 0;
  const total = Number(totalRaw);
  const officeOnly =
    r.office_delivery_only === true ||
    String(r.office_delivery_only || "").toLowerCase() === "true";
  const officeDelivery =
    r.office_delivery === true ||
    String(r.office_delivery || "").toLowerCase() === "true" ||
    officeOnly;
  return {
    id: String(r.id || ""),
    provider: String(r.provider_display_name || r.provider_name || ""),
    service: String(r.provider_service_name || ""),
    serviceCode: String(r.provider_service_code || ""),
    providerName: String(r.provider_name || ""),
    currency: String(r.currency_code || "MXN"),
    amount: Number(r.amount ?? total) || 0,
    total: Number.isFinite(total) ? total : 0,
    days: r.days == null ? null : Number(r.days),
    success: r.success === true,
    officeDelivery,
    officeDeliveryOnly: officeOnly,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, { ok: false, error: "Método no permitido" }, 405);
  }

  try {
    const sbCupo = adminClient();
    const { data: cupoOk, error: cupoErr } = await sbCupo.rpc("consumir_cupo", {
      p_clave: "quote:" + clientIp(req),
      p_ventana_seg: 600,
      p_max: 20,
    });
    if (cupoErr) {
      console.error("shipping-quote cupo", cupoErr.message);
      return json(req, { ok: false, error: "Servicio no disponible" }, 503);
    }
    if (cupoOk !== true) {
      return json(req, { ok: false, error: "Demasiadas cotizaciones. Espera unos minutos." }, 429);
    }

    const body = await req.json().catch(() => ({}));
    const destinoNorm = normalizarDestino((body?.destino || {}) as DestinoIn);
    if ("error" in destinoNorm) {
      return json(req, { ok: false, error: destinoNorm.error }, 400);
    }

    const itemsRaw = Array.isArray(body?.items) ? (body.items as ItemIn[]) : [];
    const items = itemsRaw
      .map((it) => ({
        inventarioFilaId: Number(it.inventarioFilaId) || 0,
        cantidad: Math.max(1, Math.min(99, Number(it.cantidad) || 1)),
        tipo: String(it.tipo || "").trim(),
      }))
      .filter((it) => it.inventarioFilaId > 0);

    if (!items.length) {
      return json(req, { ok: false, error: "Carrito sin ítems de inventario válidos" }, 400);
    }

    const ids = Array.from(new Set(items.map((i) => i.inventarioFilaId)));
    const tiposMap = await tiposDesdeInventario(ids);

    let gramos = 0;
    for (const it of items) {
      const tipo = tiposMap.get(it.inventarioFilaId) || it.tipo || "";
      gramos += pesoGramosDesdeTipo(tipo) * it.cantidad;
    }
    const pesoKgReal = Math.max(0.1, Math.round((gramos / 1000) * 1000) / 1000);
    // Skydropx exige weight >= 1 (kg) en el schema de parcels.
    const pesoKgApi = Math.max(1, Math.ceil(pesoKgReal * 1000) / 1000);

    const token = await obtenerTokenSkydropx();
    const quotationPayload = {
      quotation: {
        address_from: ORIGEN,
        address_to: destinoNorm,
        parcels: [
          {
            length: PAQUETE_CM.length,
            width: PAQUETE_CM.width,
            height: PAQUETE_CM.height,
            weight: pesoKgApi,
          },
        ],
      },
    };

    const createRes = await fetch(`${skydropxBase()}/api/v1/quotations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(quotationPayload),
    });
    const createBody = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !createBody?.id) {
      console.error("shipping-quote create", createRes.status, JSON.stringify(createBody).slice(0, 400));
      if (createRes.status === 400 || createRes.status === 422) {
        /* Skydropx rechazó la dirección: casi siempre CP / estado / municipio / colonia no coinciden. */
        return json(req, {
          ok: false,
          code: "direccion_no_encontrada",
          error: "No encontramos esa dirección. Revisa que el código postal, estado, municipio y colonia sean correctos.",
        }, 422);
      }
      return json(req, { ok: false, error: "No se pudo cotizar el envío" }, 502);
    }

    const quotationId = String(createBody.id);
    let final = createBody;
    if (!final.is_completed) {
      for (let i = 0; i < 20; i++) {
        await sleep(800);
        const pollRes = await fetch(
          `${skydropxBase()}/api/v1/quotations/${encodeURIComponent(quotationId)}`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/json",
            },
          },
        );
        const pollBody = await pollRes.json().catch(() => ({}));
        if (!pollRes.ok) {
          console.error("shipping-quote poll", pollRes.status);
          return json(req, { ok: false, error: "No se pudo cotizar el envío" }, 502);
        }
        final = pollBody;
        if (final?.is_completed) break;
      }
    }

    if (!final?.is_completed) {
      return json(
        req,
        {
          ok: false,
          error: "La cotización aún no terminó. Intenta de nuevo en unos segundos.",
          quotationId,
        },
        504,
      );
    }

    const sbVinculo = adminClient();
    const { error: vinculoErr } = await sbVinculo.from("admin_modulos_blob").upsert(
      {
        module_key: "envq_" + quotationId,
        payload: {
          cp: destinoNorm.postal_code,
          pesoKg: pesoKgApi,
          creadoEn: new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "module_key" },
    );
    if (vinculoErr) {
      console.error("shipping-quote vinculo", vinculoErr.message);
      return json(req, { ok: false, error: "No se pudo cotizar el envío" }, 502);
    }

    const ratesRaw = Array.isArray(final.rates) ? final.rates : [];
    // E-commerce a domicilio: excluir tarifas que SOLO entregan en sucursal.
    const rates = ratesRaw
      .map((r: Record<string, unknown>) => mapRate(r))
      .filter((r) => r.success && r.id && r.total > 0 && !r.officeDeliveryOnly)
      .sort((a, b) => a.total - b.total);

    return json(req, {
      ok: true,
      quotationId,
      pesoKg: pesoKgReal,
      pesoKgCotizado: pesoKgApi,
      paqueteCm: PAQUETE_CM,
      origen: {
        codigoPostal: ORIGEN.postal_code,
        estado: ORIGEN.area_level1,
        municipio: ORIGEN.area_level2,
        colonia: ORIGEN.area_level3,
      },
      destino: destinoNorm,
      rates,
      ratesCount: rates.length,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("shipping-quote", msg);
    const status = msg.includes("SKYDROPX_CLIENT") ? 503 : 500;
    return json(
      req,
      { ok: false, error: status === 503 ? "Envíos no disponibles" : "No se pudo cotizar el envío" },
      status,
    );
  }
});
