/**
 * Registra en Ventas (ventas_lineas) un pedido online ya pagado.
 * El stock ya lo bajó confirmar_pago_pedido: aquí NO se toca inventario.
 * El cliente nuevo aparece solo en Clientes (se calcula desde Ventas por nombre).
 *
 * Despliegue:
 *   supabase functions deploy registrar-venta-online --no-verify-jwt --project-ref yueajorzawaanubgekpm
 *
 * Auth: Bearer = SUPABASE_SERVICE_ROLE_KEY (llamada interna desde mp-webhook, confirm-payment y admin-api)
 * Body: { "folio": "OBE-..." }
 *
 * Idempotente: usa pagos_eventos (proveedor 'obebe', evento 'venta:<folio>') como candado.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const IDX_INV_REF = 0;
const IDX_INV_TIPO = 5;
const IDX_INV_SEGMENTO = 19;

/** Comisión Mercado Pago con IVA: cada artículo se registra con este % menos (igual que "Tarjeta crédito" en el admin). */
const COMISION_MP = 0.0406;

const VENDEDOR_ONLINE = "Tienda online";
const CUENTA_ONLINE = "Mercado Pago";
const RED_ONLINE = "Obebe.store";

function adminClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function requireServiceRole(req: Request): boolean {
  const h = req.headers.get("Authorization") || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  const token = m ? m[1].trim() : "";
  if (!token) return false;
  const allowed = [
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
    Deno.env.get("SUPABASE_SECRET_KEY") || "",
    Deno.env.get("SB_SECRET_KEY") || "",
  ].filter(Boolean);
  return allowed.some((k) => k === token);
}

function fechaMexico(iso: string | null | undefined): { raw: string; iso: string } {
  const d = iso ? new Date(iso) : new Date();
  const base = isNaN(d.getTime()) ? new Date() : d;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Mexico_City",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(base);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const dd = get("day");
  const mm = get("month");
  const yy = get("year");
  return { raw: `${dd}/${mm}/${yy}`, iso: `${yy}-${mm}-${dd}` };
}

function segmentoDe(valor: unknown): string {
  return /muj/i.test(String(valor || "")) ? "Mujer" : "Hombre";
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);
  if (!requireServiceRole(req)) return json({ ok: false, error: "No autorizado" }, 401);

  const sb = adminClient();
  let candadoId: number | null = null;
  try {
    const body = await req.json().catch(() => ({}));
    const folio = String(body?.folio || "").trim();
    if (!folio) return json({ ok: false, error: "Falta folio" }, 400);

    const { data: pedido, error: pErr } = await sb
      .from("pedidos")
      .select("id,folio,estado,inventario_descontado,cliente_nombre,cliente_email,cliente_telefono,created_at")
      .eq("folio", folio)
      .maybeSingle();
    if (pErr) throw pErr;
    if (!pedido) return json({ ok: false, error: "Pedido no encontrado" }, 404);

    const estado = String(pedido.estado || "");
    if (!["pagado", "enviado", "entregado"].includes(estado)) {
      return json({ ok: false, error: "El pedido no está pagado", estado }, 409);
    }

    // rehacer=true: borra las líneas ya registradas de este pedido y las vuelve a crear (p. ej. para aplicar la comisión).
    const rehacer = body?.rehacer === true;
    const { data: claim, error: claimErr } = await sb
      .from("pagos_eventos")
      .insert({
        evento_id: `venta:${folio}`,
        pedido_id: pedido.id,
        proveedor: "obebe",
        tipo: "venta_registrada",
        payload: { folio },
        resultado: { ok: true },
      })
      .select("id")
      .maybeSingle();
    if (claimErr) {
      if (String(claimErr.code || "") === "23505") {
        if (!rehacer) return json({ ok: true, already: true, folio });
      } else {
        throw claimErr;
      }
    } else {
      candadoId = claim ? Number(claim.id) : null;
    }

    let idsAnteriores: number[] = [];
    if (rehacer) {
      const { data: prev, error: prevErr } = await sb
        .from("ventas_lineas")
        .select("id")
        .like("link", `%[[pedido:${folio}]]%`);
      if (prevErr) throw prevErr;
      idsAnteriores = (prev || []).map((r) => Number(r.id)).filter((n) => n > 0);
    }

    const { data: items, error: iErr } = await sb
      .from("pedido_items")
      .select("inventario_fila_id,nombre,cantidad,talla,color,precio_unitario_centavos")
      .eq("pedido_id", pedido.id);
    if (iErr) throw iErr;
    if (!items || !items.length) throw new Error("Pedido sin artículos");

    const invIds = Array.from(
      new Set(items.map((it) => Number(it.inventario_fila_id) || 0).filter((n) => n > 0)),
    );
    const celdasPorId = new Map<number, unknown[]>();
    if (invIds.length) {
      const { data: filas, error: fErr } = await sb
        .from("inventario_filas")
        .select("id,celdas")
        .in("id", invIds);
      if (fErr) throw fErr;
      for (const f of filas || []) {
        celdasPorId.set(Number(f.id), Array.isArray(f.celdas) ? f.celdas as unknown[] : []);
      }
    }

    const fecha = fechaMexico(pedido.created_at as string);
    const cliente = String(pedido.cliente_nombre || pedido.cliente_email || "Cliente online").trim();
    const telefono = String(pedido.cliente_telefono || "").trim();
    const rows: Record<string, unknown>[] = [];
    for (const it of items) {
      const invId = Number(it.inventario_fila_id) || 0;
      const c = celdasPorId.get(invId) || [];
      const ref = parseInt(String(c[IDX_INV_REF] ?? ""), 10) || 0;
      let link = `[[pedido:${folio}]]`;
      if (ref > 0) link += ` [[ref:${ref}]]`;
      const precioLista = (Number(it.precio_unitario_centavos) || 0) / 100;
      // Precio neto: se descuenta la comisión de Mercado Pago (4.06% con IVA) a cada artículo.
      const precio = Math.round(precioLista * (1 - COMISION_MP) * 100) / 100;
      if (precioLista > 0) link += ` [[orig:${precioLista}]]`;
      const qty = Math.max(1, Number(it.cantidad) || 1);
      for (let i = 0; i < qty; i++) {
        rows.push({
          fecha_raw: fecha.raw,
          fecha_iso: fecha.iso,
          nombre: String(it.nombre || ""),
          tipo: String(c[IDX_INV_TIPO] ?? ""),
          precio,
          talla: String(it.talla || ""),
          color: String(it.color || ""),
          segmento: segmentoDe(c[IDX_INV_SEGMENTO]),
          cliente,
          vendedor: VENDEDOR_ONLINE,
          cuenta: CUENTA_ONLINE,
          red_social: RED_ONLINE,
          link,
          telefono,
        });
      }
    }

    const { error: vErr } = await sb.from("ventas_lineas").insert(rows);
    if (vErr) throw vErr;

    if (idsAnteriores.length) {
      const { error: delErr } = await sb.from("ventas_lineas").delete().in("id", idsAnteriores);
      if (delErr) throw delErr;
    }

    return json({
      ok: true,
      already: false,
      rehecha: rehacer,
      folio,
      ventas: rows.length,
      reemplazadas: idsAnteriores.length,
      cliente,
    });
  } catch (e) {
    if (candadoId) {
      await sb.from("pagos_eventos").delete().eq("id", candadoId);
    }
    const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message || e);
    console.error("registrar-venta-online", msg);
    return json({ ok: false, error: msg }, 500);
  }
});
