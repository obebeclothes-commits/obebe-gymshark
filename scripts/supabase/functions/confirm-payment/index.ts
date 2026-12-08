/**
 * Confirma un pedido tras el redirect de MP (backup si el webhook falla).
 * Body: { "folio": "OBE-..." }
 * Auth: anon key (público desde checkout-exito).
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

function statusAprobado(status: string, detail = ""): boolean {
  const s = String(status || "").toLowerCase();
  const d = String(detail || "").toLowerCase();
  if (s === "approved" || s === "paid" || s === "processed") return true;
  if (d === "accredited" || d === "partially_refunded") return true;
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

async function fetchMp(path: string) {
  const token = Deno.env.get("MP_ACCESS_TOKEN") || "";
  if (!token) throw new Error("Falta MP_ACCESS_TOKEN");
  const res = await fetch(`https://api.mercadopago.com${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({ ok: true }, 204);
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const folio = String(body?.folio || "").trim();
    if (!folio) return json({ ok: false, error: "Falta folio" }, 400);

    const sb = adminClient();
    const { data: pedido, error: pErr } = await sb
      .from("pedidos")
      .select("id,folio,estado,inventario_descontado,mp_order_id,mp_payment_id,mp_status")
      .eq("folio", folio)
      .maybeSingle();
    if (pErr) return json({ ok: false, error: pErr.message }, 500);
    if (!pedido) return json({ ok: false, error: "Pedido no encontrado" }, 404);

    if (
      (pedido.estado === "pagado" || pedido.estado === "enviado") &&
      pedido.inventario_descontado
    ) {
      const ship = await dispararCreateShipment(folio);
      return json({
        ok: true,
        already: true,
        folio,
        estado: pedido.estado,
        shipment: ship,
      });
    }

    const mpOrderId = String(pedido.mp_order_id || "").trim();
    if (!mpOrderId) {
      return json({ ok: false, error: "Pedido sin mp_order_id" }, 409);
    }

    const r = await fetchMp(`/v1/orders/${encodeURIComponent(mpOrderId)}`);
    if (!r.ok) {
      return json({ ok: false, error: `MP order ${r.status}`, detail: r.body }, 502);
    }
    const order = r.body as Record<string, unknown>;
    let mpStatus = String(order.status || "");
    let mpDetail = String(order.status_detail || "");
    const pays = paymentsFromOrder(order);
    const pay = (pays[0] || {}) as Record<string, unknown>;
    const mpPaymentId = String(pay.id || pedido.mp_payment_id || "");
    if (!statusAprobado(mpStatus, mpDetail) && pay.status) {
      mpStatus = String(pay.status);
      mpDetail = String(pay.status_detail || mpDetail);
    }

    if (!statusAprobado(mpStatus, mpDetail)) {
      return json({
        ok: false,
        error: "Pago aún no acreditado en Mercado Pago",
        mpStatus,
        mpDetail,
        folio,
      }, 409);
    }

    const eventoId = `confirm:${folio}:${mpOrderId}:${mpStatus}`;
    const { error: evErr } = await sb.from("pagos_eventos").insert({
      evento_id: eventoId,
      pedido_id: pedido.id,
      proveedor: "mercadopago",
      tipo: "confirm_payment",
      payload: { order, source: "confirm-payment" },
      resultado: { ok: true },
    });
    if (evErr && String(evErr.code) !== "23505" &&
      !String(evErr.message || "").toLowerCase().includes("duplicate")) {
      // si duplicate, seguimos (idempotente)
      if (!String(evErr.message || "").toLowerCase().includes("duplicate")) {
        throw new Error(evErr.message);
      }
    }

    if (!pedido.inventario_descontado) {
      const { data: items, error: iErr } = await sb
        .from("pedido_items")
        .select("inventario_fila_id,cantidad")
        .eq("pedido_id", pedido.id);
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
          p_referencia: folio,
          p_usuario: "confirm-payment",
          p_user_id: null,
          p_idempotency_key: `online-${pedido.id}-${filaId}`,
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
        mp_status: mpStatus,
        mp_payment_id: mpPaymentId || undefined,
        inventario_descontado: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", pedido.id);

    const ship = await dispararCreateShipment(folio);
    return json({
      ok: true,
      folio,
      mpStatus,
      shipment: ship,
    });
  } catch (e) {
    return json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      500,
    );
  }
});
