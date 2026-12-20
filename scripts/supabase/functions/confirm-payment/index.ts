/**
 * Confirma un pedido tras el redirect de Mercado Pago.
 * Público: body { folio, token }. La respuesta solo dice si quedó pagado.
 * El panel admin llama con la service role y no necesita token.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

function adminClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    },
  });
}

function esServiceRole(req: Request): boolean {
  const h = req.headers.get("Authorization") || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  const token = m ? m[1].trim() : "";
  if (!token) return false;
  const allowed = [
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
    Deno.env.get("SUPABASE_SECRET_KEY") || "",
    Deno.env.get("SB_SECRET_KEY") || "",
  ].filter(Boolean);
  return allowed.some((k) => k.length > 20 && k === token);
}

function clientIp(req: Request): string {
  const cf = String(req.headers.get("cf-connecting-ip") || "").trim();
  if (cf) return cf.slice(0, 80);
  const real = String(req.headers.get("x-real-ip") || "").trim();
  if (real) return real.slice(0, 80);
  const xff = String(req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return (xff || "unknown").slice(0, 80);
}

function tokenIgual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function statusAprobado(status: string, detail = ""): boolean {
  const s = String(status || "").toLowerCase();
  const d = String(detail || "").toLowerCase();
  if (s === "partially_refunded" || d === "partially_refunded") return false;
  if (s === "approved" || s === "paid" || s === "processed") return true;
  if (d === "accredited") return true;
  return false;
}

function paymentsFromOrder(order: Record<string, unknown>): Record<string, unknown>[] {
  const txs = order.transactions;
  if (Array.isArray(txs)) return txs as Record<string, unknown>[];
  if (txs && typeof txs === "object") {
    const pays = (txs as { payments?: unknown }).payments;
    if (Array.isArray(pays)) return pays as Record<string, unknown>[];
  }
  if (Array.isArray(order.payments)) return order.payments as Record<string, unknown>[];
  return [];
}

function montoCentavos(order: Record<string, unknown>, pay: Record<string, unknown>): number | null {
  const candidates = [
    order.total_amount,
    order.transaction_amount,
    pay.transaction_amount,
    pay.total_amount,
    pay.paid_amount,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return Math.round(n * 100);
  }
  return null;
}

async function fetchMp(path: string) {
  const token = Deno.env.get("MP_ACCESS_TOKEN") || "";
  if (!token) throw new Error("Falta MP_ACCESS_TOKEN");
  const res = await fetch(`https://api.mercadopago.com${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

async function registrarVentaOnline(folio: string) {
  try {
    const base = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!base || !key || !folio) return;
    const res = await fetch(`${base}/functions/v1/registrar-venta-online`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        apikey: key,
      },
      body: JSON.stringify({ folio }),
    });
    console.log("registrar-venta-online", res.status);
  } catch (e) {
    console.error("registrar-venta-online error", e instanceof Error ? e.message : "error");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({ ok: true }, 204);
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);

  const interno = esServiceRole(req);
  try {
    const body = await req.json().catch(() => ({}));
    const folio = String(body?.folio || "").trim();
    const token = String(body?.token || "").trim();
    if (!folio) return json({ ok: false, error: "No autorizado" }, 401);

    const sb = adminClient();
    if (!interno) {
      const { data: cupo, error: cupoErr } = await sb.rpc("consumir_cupo", {
        p_clave: "confirm:" + clientIp(req),
        p_ventana_seg: 600,
        p_max: 30,
      });
      if (cupoErr) {
        console.error("confirm cupo", cupoErr.message);
        return json({ ok: false, error: "Servicio no disponible" }, 503);
      }
      if (cupo !== true) return json({ ok: false, error: "Demasiados intentos" }, 429);
    }

    const { data: pedido, error: pErr } = await sb
      .from("pedidos")
      .select("id,folio,estado,inventario_descontado,mp_order_id,acceso_token,total_centavos")
      .eq("folio", folio)
      .maybeSingle();
    if (pErr) {
      console.error("confirm pedido", pErr.message);
      return json({ ok: false, error: "No se pudo confirmar" }, 500);
    }
    if (!pedido) return json({ ok: false, error: "No autorizado" }, 401);
    if (!interno && !tokenIgual(token, String(pedido.acceso_token || ""))) {
      return json({ ok: false, error: "No autorizado" }, 401);
    }

    const estado = String(pedido.estado || "");
    if (
      (estado === "pagado" || estado === "enviado" || estado === "entregado") &&
      pedido.inventario_descontado
    ) {
      if (interno) await registrarVentaOnline(folio);
      return json({ ok: true, estado });
    }

    const mpOrderId = String(pedido.mp_order_id || "").trim();
    if (!mpOrderId) return json({ ok: false, estado: estado || "pendiente_pago" }, 409);

    const r = await fetchMp(`/v1/orders/${encodeURIComponent(mpOrderId)}`);
    if (!r.ok) {
      console.error("confirm mp", r.status);
      return json({ ok: false, error: "No se pudo confirmar" }, 502);
    }
    const order = r.body as Record<string, unknown>;
    const ref = String(order.external_reference || "").trim();
    if (ref && ref !== folio) return json({ ok: false, error: "No se pudo confirmar" }, 409);

    let mpStatus = String(order.status || "");
    let mpDetail = String(order.status_detail || "");
    const pays = paymentsFromOrder(order);
    const pay = (pays[0] || {}) as Record<string, unknown>;
    if (!statusAprobado(mpStatus, mpDetail) && pay.status) {
      mpStatus = String(pay.status);
      mpDetail = String(pay.status_detail || mpDetail);
    }
    if (!statusAprobado(mpStatus, mpDetail)) {
      return json({ ok: false, estado: estado || "pendiente_pago" }, 409);
    }

    const moneda = String(order.currency_id || order.currency || pay.currency_id || "MXN").toUpperCase();
    if (moneda !== "MXN") return json({ ok: false, error: "No se pudo confirmar" }, 409);
    const cents = montoCentavos(order, pay);
    if (cents == null) return json({ ok: false, error: "No se pudo confirmar" }, 502);

    const { data: conf, error: cErr } = await sb.rpc("confirmar_pago_pedido", {
      p_folio: folio,
      p_mp_order_id: mpOrderId,
      p_mp_payment_id: String(pay.id || ""),
      p_mp_status: mpStatus,
      p_evento_id: `confirm:${folio}:${mpOrderId}`,
      p_monto_centavos: cents,
    });
    if (cErr) {
      console.error("confirm rpc", cErr.message);
      return json({ ok: false, error: "No se pudo confirmar" }, 500);
    }
    const result = (conf || {}) as Record<string, unknown>;
    if (result.ok !== true) return json({ ok: false, error: "No se pudo confirmar" }, 409);
    if (result.stock_ok !== false) await registrarVentaOnline(folio);
    return json({ ok: true, estado: String(result.estado || "pagado") });
  } catch (e) {
    console.error("confirm-payment", e instanceof Error ? e.message : "error");
    return json({ ok: false, error: "No se pudo confirmar" }, 500);
  }
});
