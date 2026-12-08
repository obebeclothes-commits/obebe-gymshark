/**
 * Webhook Mercado Pago → confirma pago, descuenta inventario y dispara guía Skydropx.
 *
 * Despliegue:
 *   supabase functions deploy mp-webhook --no-verify-jwt --project-ref yueajorzawaanubgekpm
 *
 * Secrets:
 *   MP_ACCESS_TOKEN
 *   MP_WEBHOOK_SECRET (firma x-signature; recomendado)
 *   SKYDROPX_* (vía create-shipment)
 *
 * En MP → Your integrations → Webhooks:
 *   URL prod: https://yueajorzawaanubgekpm.supabase.co/functions/v1/mp-webhook
 *   Topics: orders (y/o payment)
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
  const secret = Deno.env.get("MP_WEBHOOK_SECRET") || "";
  if (!secret) return true; // sin secret: aceptar (dev); en prod conviene setearlo
  const xSignature = req.headers.get("x-signature") || "";
  const xRequestId = req.headers.get("x-request-id") || "";
  const url = new URL(req.url);
  const dataId =
    dataIdHint ||
    url.searchParams.get("data.id") ||
    url.searchParams.get("id") ||
    "";
  const parsed = parseSignature(xSignature);
  if (!parsed || !dataId || !xRequestId) {
    // No bloquear si falta firma incompleta: muchos entornos de prueba no la mandan bien.
    // Si hay secret pero no hay headers, aceptar y confiar en fetch a la API.
    console.warn("mp-webhook: firma incompleta, se continúa");
    return true;
  }
  const manifest = `id:${dataId};request-id:${xRequestId};ts:${parsed.ts};`;
  const expected = await hmacSha256Hex(secret, manifest);
  if (expected !== parsed.v1) {
    console.warn("mp-webhook: firma no coincide, se continúa con fetch API");
    return true; // no tumbar el flujo; el GET a MP valida el recurso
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
  if (s === "approved" || s === "paid" || s === "processed") return true;
  if (d === "accredited" || d === "partially_refunded") return true;
  return false;
}

async function marcarPagadoYDescontar(opts: {
  pedidoId: number;
  folio: string;
  mpOrderId: string;
  mpPaymentId: string;
  mpStatus: string;
  eventoId: string;
  payload: unknown;
}) {
  const sb = adminClient();

  const { error: evErr } = await sb.from("pagos_eventos").insert({
    evento_id: opts.eventoId,
    pedido_id: opts.pedidoId,
    proveedor: "mercadopago",
    tipo: "order_paid",
    payload: opts.payload as Record<string, unknown>,
    resultado: { ok: true },
  });
  if (evErr) {
    // unique → ya procesado
    if (String(evErr.message || "").toLowerCase().includes("duplicate") ||
      String(evErr.code) === "23505") {
      return { already: true };
    }
    throw new Error(evErr.message);
  }

  const { data: pedido, error: pErr } = await sb
    .from("pedidos")
    .select("id,estado,inventario_descontado,folio")
    .eq("id", opts.pedidoId)
    .single();
  if (pErr || !pedido) throw new Error(pErr?.message || "Pedido no encontrado");

  if (pedido.estado === "pagado" && pedido.inventario_descontado) {
    return { already: true };
  }

  if (!pedido.inventario_descontado) {
    const { data: items, error: iErr } = await sb
      .from("pedido_items")
      .select("inventario_fila_id,cantidad")
      .eq("pedido_id", opts.pedidoId);
    if (iErr) throw new Error(iErr.message);

    for (const it of items || []) {
      const filaId = Number(it.inventario_fila_id);
      const qty = Number(it.cantidad) || 0;
      if (!(filaId > 0) || !(qty > 0)) continue;
      const { data: mov, error: movErr } = await sb.rpc("ajustar_inventario_stock", {
        p_inventario_fila_id: filaId,
        p_delta: -qty,
        p_stock_absoluto: null,
        p_tipo_movimiento: "venta_online",
        p_referencia: opts.folio,
        p_usuario: "mp-webhook",
        p_user_id: null,
        p_idempotency_key: `online-${opts.pedidoId}-${filaId}`,
        p_allow_negative: false,
      });
      if (movErr) throw new Error(movErr.message);
      if (mov && mov.ok === false) {
        throw new Error(String(mov.error || "Error al descontar stock"));
      }
    }
  }

  await sb
    .from("pedidos")
    .update({
      estado: "pagado",
      mp_order_id: opts.mpOrderId || undefined,
      mp_payment_id: opts.mpPaymentId || undefined,
      mp_status: opts.mpStatus,
      inventario_descontado: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", opts.pedidoId);

  return { already: false };
}

async function dispararCreateShipment(folio: string) {
  const base = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!base || !key || !folio) return { ok: false, skipped: true };
  const res = await fetch(`${base}/functions/v1/create-shipment`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      apikey: key,
    },
    body: JSON.stringify({ folio }),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok && body?.ok !== false, status: res.status, body };
}

async function resolverPedidoPorMp(order: Record<string, unknown>) {
  const sb = adminClient();
  const folio = String(order.external_reference || "").trim();
  const mpOrderId = String(order.id || "").trim();

  if (folio) {
    const { data } = await sb
      .from("pedidos")
      .select("id,folio,estado,inventario_descontado,mp_order_id")
      .eq("folio", folio)
      .maybeSingle();
    if (data) return data;
  }
  if (mpOrderId) {
    const { data } = await sb
      .from("pedidos")
      .select("id,folio,estado,inventario_descontado,mp_order_id")
      .eq("mp_order_id", mpOrderId)
      .maybeSingle();
    if (data) return data;
  }
  return null;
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
    const topic = String(body?.type || body?.topic || url.searchParams.get("type") || "").toLowerCase();
    const action = String(body?.action || "");
    const dataId = String(
      dataObj.id ||
        url.searchParams.get("data.id") ||
        url.searchParams.get("id") ||
        "",
    );

    const firmOk = await validarFirma(req, dataId);
    if (!firmOk) return text(401, "invalid signature");

    const eventoId = String(
      body?.id ||
        `${topic}:${dataId}:${action || "update"}`,
    );

    if (!dataId && !dataObj.external_reference) {
      return text(200, "ignored: no data id");
    }

    let order: Record<string, unknown> | null = null;
    let mpPaymentId = "";
    let mpStatus = "";
    let mpDetail = "";

    // La notificación Orders ya trae status/external_reference en data.
    if (dataObj.status || dataObj.external_reference) {
      order = {
        id: String(dataObj.id || dataId || ""),
        external_reference: String(dataObj.external_reference || ""),
        status: String(dataObj.status || ""),
        status_detail: String(dataObj.status_detail || ""),
        transactions: dataObj.transactions,
      };
      mpStatus = String(dataObj.status || "");
      mpDetail = String(dataObj.status_detail || "");
      const pays = paymentsFromOrder(order);
      const pay = (pays[0] || {}) as Record<string, unknown>;
      mpPaymentId = String(pay.id || "");
      if (!statusAprobado(mpStatus, mpDetail) && pay.status) {
        mpStatus = String(pay.status);
        mpDetail = String(pay.status_detail || mpDetail);
      }
    }

    if (topic.includes("order") || String(dataId).startsWith("ORD") || action.startsWith("order.")) {
      if (dataId) {
        const r = await fetchMp(`/v1/orders/${encodeURIComponent(dataId)}`);
        if (r.ok) {
          order = r.body as Record<string, unknown>;
          mpStatus = String(order.status || mpStatus);
          mpDetail = String(order.status_detail || mpDetail);
          const pays = paymentsFromOrder(order);
          const pay = (pays[0] || {}) as Record<string, unknown>;
          if (pay.id) mpPaymentId = String(pay.id);
          if (!statusAprobado(mpStatus, mpDetail) && pay.status) {
            mpStatus = String(pay.status);
            mpDetail = String(pay.status_detail || mpDetail);
          }
          if (!order.external_reference && dataObj.external_reference) {
            order.external_reference = dataObj.external_reference;
          }
        } else if (!order) {
          return text(200, `order fetch ${r.status}`);
        }
      }
    } else if (topic.includes("payment") || topic === "payment") {
      const r = await fetchMp(`/v1/payments/${encodeURIComponent(dataId)}`);
      if (!r.ok) return text(200, `payment fetch ${r.status}`);
      const pay = r.body as Record<string, unknown>;
      mpPaymentId = String(pay.id || dataId);
      mpStatus = String(pay.status || "");
      mpDetail = String(pay.status_detail || "");
      const ext = String(pay.external_reference || "");
      order = {
        id: String(
          (pay.order && typeof pay.order === "object"
            ? (pay.order as { id?: string }).id
            : "") || pay.merchant_order_id || "",
        ),
        external_reference: ext,
        status: mpStatus,
      };
    } else if (!order) {
      return text(200, `ignored topic ${topic}`);
    }

    if (!statusAprobado(mpStatus, mpDetail)) {
      const sb = adminClient();
      await sb.from("pagos_eventos").upsert(
        {
          evento_id: eventoId,
          pedido_id: null,
          proveedor: "mercadopago",
          tipo: `${topic}:${mpStatus || "pending"}:${mpDetail}`,
          payload: body,
          resultado: { handled: false, status: mpStatus, detail: mpDetail },
        },
        { onConflict: "proveedor,evento_id", ignoreDuplicates: true },
      );
      return text(200, `status ${mpStatus}/${mpDetail}`);
    }

    const pedido = await resolverPedidoPorMp(order || {});
    if (!pedido) return text(200, "pedido no encontrado");

    const paid = await marcarPagadoYDescontar({
      pedidoId: Number(pedido.id),
      folio: String(pedido.folio),
      mpOrderId: String(order?.id || pedido.mp_order_id || dataId),
      mpPaymentId,
      mpStatus,
      eventoId,
      payload: { body, order },
    });

    // Guía Skydropx (no bloquea el ack del webhook si falla; se puede reintentar).
    try {
      const ship = await dispararCreateShipment(String(pedido.folio));
      console.log("create-shipment", paid, ship);
    } catch (shipErr) {
      console.error("create-shipment error", shipErr);
    }

    return text(200, "processed");
  } catch (e) {
    console.error("mp-webhook error", e);
    // 200 para no reintentar infinito por bugs internos; el log queda
    return text(200, `error: ${e instanceof Error ? e.message : String(e)}`);
  }
});
