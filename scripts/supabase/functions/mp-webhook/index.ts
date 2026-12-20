/**
 * Webhook Mercado Pago → confirma pago, descuenta inventario y dispara guía Skydropx.
 *
 * La firma es obligatoria. El estado del body no se usa: siempre se consulta la API.
 *
 * Secrets: MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

function adminClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

function text(status: number, body = "ok") {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

function parseSignature(header: string): { ts: string; v1: string } | null {
  const parts = String(header || "").split(",");
  let ts = "";
  let v1 = "";
  for (const p of parts) {
    const [k, v] = p.split("=").map((x) => x.trim());
    if (k === "ts") ts = v || "";
    if (k === "v1") v1 = v || "";
  }
  if (!ts || !v1) return null;
  return { ts, v1 };
}

function idParaFirma(id: string): string {
  const clean = String(id || "").trim();
  if (/^[A-Za-z0-9]+$/.test(clean)) return clean.toLowerCase();
  return clean;
}

function tsDentroDeVentana(ts: string): boolean {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return false;
  const ms = n > 1e12 ? n : n * 1000;
  return Math.abs(Date.now() - ms) <= 5 * 60 * 1000;
}

function firmaIgual(a: string, b: string): boolean {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  if (left.length !== right.length || left.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

async function hmacSha256Hex(secret: string, manifest: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(manifest));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function validarFirma(req: Request, dataIdHint = ""): Promise<boolean> {
  const secret = String(Deno.env.get("MP_WEBHOOK_SECRET") || "").trim();
  if (!secret) {
    console.error("mp-webhook: falta MP_WEBHOOK_SECRET");
    return false;
  }
  const xSignature = req.headers.get("x-signature") || "";
  const xRequestId = req.headers.get("x-request-id") || "";
  const url = new URL(req.url);
  const dataId = idParaFirma(
    dataIdHint || url.searchParams.get("data.id") || url.searchParams.get("id") || "",
  );
  const parsed = parseSignature(xSignature);
  if (!parsed || !dataId || !xRequestId || !tsDentroDeVentana(parsed.ts)) {
    console.warn("mp-webhook: firma incompleta o vencida");
    return false;
  }
  const manifest = `id:${dataId};request-id:${xRequestId};ts:${parsed.ts};`;
  const expected = await hmacSha256Hex(secret, manifest);
  if (!firmaIgual(expected, parsed.v1)) {
    console.warn("mp-webhook: firma no coincide");
    return false;
  }
  return true;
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

async function fetchMp(path: string) {
  const token = Deno.env.get("MP_ACCESS_TOKEN") || "";
  if (!token) throw new Error("Falta MP_ACCESS_TOKEN");
  const res = await fetch(`https://api.mercadopago.com${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

function statusAprobado(status: string, detail = ""): boolean {
  const s = String(status || "").toLowerCase();
  const d = String(detail || "").toLowerCase();
  if (s === "partially_refunded" || d === "partially_refunded") return false;
  if (s === "approved" || s === "paid" || s === "processed") return true;
  if (d === "accredited") return true;
  return false;
}

function statusReembolso(status: string, detail = ""): boolean {
  const s = String(status || "").toLowerCase();
  const d = String(detail || "").toLowerCase();
  return s === "refunded" || s === "charged_back" || s === "chargedback" ||
    d === "refunded" || d === "charged_back";
}

function montoCentavos(
  order: Record<string, unknown>,
  pay: Record<string, unknown>,
): number | null {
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

function monedaDe(order: Record<string, unknown>, pay: Record<string, unknown>): string {
  return String(order.currency_id || order.currency || pay.currency_id || "MXN").toUpperCase();
}

async function dispararCreateShipment(folio: string) {
  const base = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!base || !key || !folio) return { ok: false, status: 0 };
  const res = await fetch(`${base}/functions/v1/create-shipment`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      apikey: key,
    },
    body: JSON.stringify({ folio }),
  });
  return { ok: res.ok, status: res.status };
}

async function dispararRegistrarVenta(folio: string) {
  const base = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!base || !key || !folio) return { ok: false, status: 0 };
  const res = await fetch(`${base}/functions/v1/registrar-venta-online`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      apikey: key,
    },
    body: JSON.stringify({ folio }),
  });
  return { ok: res.ok, status: res.status };
}

Deno.serve(async (req) => {
  if (req.method === "GET" || req.method === "HEAD") {
    return text(200, "mp-webhook ok");
  }
  if (req.method !== "POST") {
    return text(405, "method not allowed");
  }

  try {
    const url = new URL(req.url);
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const dataObj = (body?.data && typeof body.data === "object")
      ? body.data as Record<string, unknown>
      : {};
    const topic = String(body?.type || body?.topic || url.searchParams.get("type") || url.searchParams.get("topic") || "")
      .toLowerCase();
    const dataId = String(
      dataObj.id || url.searchParams.get("data.id") || url.searchParams.get("id") || "",
    ).trim();

    if (!await validarFirma(req, dataId)) return text(401, "invalid signature");
    if (!dataId) return text(200, "ignored");

    let order: Record<string, unknown> | null = null;
    let pay: Record<string, unknown> = {};

    if (topic.includes("payment") && !topic.includes("order")) {
      const r = await fetchMp(`/v1/payments/${encodeURIComponent(dataId)}`);
      if (r.status === 404) return text(200, "ignored");
      if (!r.ok) return text(500, "error");
      pay = r.body as Record<string, unknown>;
      const orderId = String(
        (pay.order && typeof pay.order === "object" ? (pay.order as { id?: string }).id : "") ||
          pay.order_id ||
          "",
      ).trim();
      order = {
        id: orderId,
        external_reference: pay.external_reference,
        status: pay.status,
        status_detail: pay.status_detail,
        total_amount: pay.transaction_amount,
        currency_id: pay.currency_id,
      };
    } else {
      const r = await fetchMp(`/v1/orders/${encodeURIComponent(dataId)}`);
      if (r.status === 404) return text(200, "ignored");
      if (!r.ok) return text(500, "error");
      order = r.body as Record<string, unknown>;
      const pays = paymentsFromOrder(order);
      pay = (pays[0] || {}) as Record<string, unknown>;
    }

    if (!order) return text(200, "ignored");

    let mpStatus = String(order.status || "");
    let mpDetail = String(order.status_detail || "");
    if (pay.status && !statusAprobado(mpStatus, mpDetail)) {
      mpStatus = String(pay.status);
      mpDetail = String(pay.status_detail || mpDetail);
    }

    const folio = String(order.external_reference || pay.external_reference || "").trim();
    const mpOrderId = String(order.id || dataId).trim();
    const mpPaymentId = String(pay.id || "").trim();
    if (!folio) {
      console.error("mp-webhook: pago sin external_reference", mpOrderId);
      return text(200, "ignored");
    }

    const sb = adminClient();
    const { data: pedido, error: pErr } = await sb
      .from("pedidos")
      .select("id,folio,estado,inventario_descontado,mp_order_id,total_centavos")
      .eq("folio", folio)
      .maybeSingle();
    if (pErr) {
      console.error("mp-webhook pedido", pErr.message);
      return text(500, "error");
    }
    if (!pedido) return text(200, "ignored");
    if (pedido.mp_order_id && mpOrderId && pedido.mp_order_id !== mpOrderId && !topic.includes("payment")) {
      console.error("mp-webhook: orden no corresponde", folio);
      return text(200, "rejected");
    }

    const eventoBase = `${mpOrderId || dataId}:${mpPaymentId || mpStatus}`;

    if (statusReembolso(mpStatus, mpDetail)) {
      if (pedido.estado === "pagado" || pedido.estado === "enviado" || pedido.inventario_descontado) {
        const { error: rErr } = await sb.rpc("registrar_reembolso_pedido", {
          p_folio: folio,
          p_mp_status: mpStatus,
          p_evento_id: `refund:${eventoBase}`,
        });
        if (rErr) {
          console.error("mp-webhook reembolso", rErr.message);
          return text(500, "error");
        }
      }
      return text(200, "refund");
    }

    if (!statusAprobado(mpStatus, mpDetail)) return text(200, "pending");

    const moneda = monedaDe(order, pay);
    if (moneda && moneda !== "MXN") {
      console.error("mp-webhook: moneda distinta", moneda);
      return text(200, "rejected");
    }
    const cents = montoCentavos(order, pay);
    if (cents == null) {
      console.error("mp-webhook: monto ausente", mpOrderId);
      return text(500, "error");
    }

    const { data: conf, error: cErr } = await sb.rpc("confirmar_pago_pedido", {
      p_folio: folio,
      p_mp_order_id: mpOrderId,
      p_mp_payment_id: mpPaymentId,
      p_mp_status: mpStatus,
      p_evento_id: `pay:${eventoBase}`,
      p_monto_centavos: cents,
    });
    if (cErr) {
      console.error("mp-webhook confirmar", cErr.message);
      return text(500, "error");
    }
    const result = (conf || {}) as Record<string, unknown>;
    if (result.ok !== true) {
      console.error("mp-webhook confirmar rechazo", result.error);
      const msg = String(result.error || "");
      if (msg.includes("no coincide") || msg.includes("no corresponde") || msg.includes("no encontrado")) {
        return text(200, "rejected");
      }
      return text(500, "error");
    }
    if (result.stock_ok === false) {
      console.error("mp-webhook pagado sin stock", folio);
      return text(200, "paid-no-stock");
    }

    try {
      const venta = await dispararRegistrarVenta(String(pedido.folio));
      console.log("registrar-venta-online", venta.ok, venta.status);
    } catch (ventaErr) {
      console.error("registrar-venta-online error", ventaErr instanceof Error ? ventaErr.message : "error");
    }

    try {
      const ship = await dispararCreateShipment(String(pedido.folio));
      console.log("create-shipment", ship.ok, ship.status);
    } catch (shipErr) {
      console.error("create-shipment error", shipErr instanceof Error ? shipErr.message : "error");
    }

    return text(200, "processed");
  } catch (e) {
    console.error("mp-webhook error", e instanceof Error ? e.message : "error");
    return text(500, "error");
  }
});
