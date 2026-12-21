/**
 * Correo de confirmación de envío al cliente (vía Resend).
 *
 * Despliegue:
 *   supabase functions deploy enviar-correo-pedido --no-verify-jwt --project-ref yueajorzawaanubgekpm
 *
 * Secrets:
 *   RESEND_API_KEY   (obligatorio)
 *   RESEND_FROM      (opcional, por defecto "Obebe Clothes <pedidos@obebe.store>")
 *   RESEND_REPLY_TO  (opcional, correo al que contestará el cliente)
 *   RESEND_BCC       (opcional, copia oculta para ti)
 *
 * Auth: Bearer = SUPABASE_SERVICE_ROLE_KEY (create-shipment y admin-api).
 * Body: { "folio": "OBE-...", "force": false }
 *   force=true  → reenvía aunque ya se haya mandado (botón del admin).
 * Idempotente: pagos_eventos (proveedor 'obebe', evento 'correo:<folio>') evita duplicados.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

import {
  agrupar,
  armarCorreo,
  cuandoSeEnvia,
  dineroMx,
} from "./plantilla.ts";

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

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);
  if (!requireServiceRole(req)) return json({ ok: false, error: "No autorizado" }, 401);

  const sb = adminClient();
  let candadoId: number | null = null;
  try {
    const body = await req.json().catch(() => ({}));
    const folio = String(body?.folio || "").trim();
    const force = body?.force === true;
    if (!folio) return json({ ok: false, error: "Falta folio" }, 400);

    const apiKey = String(Deno.env.get("RESEND_API_KEY") || "").trim();
    if (!apiKey) return json({ ok: false, error: "Falta RESEND_API_KEY en Supabase" }, 503);

    const { data: pedido, error: pErr } = await sb
      .from("pedidos")
      .select("id,folio,estado,cliente_nombre,cliente_email,total_centavos,paqueteria,servicio_envio")
      .eq("folio", folio)
      .maybeSingle();
    if (pErr) throw pErr;
    if (!pedido) return json({ ok: false, error: "Pedido no encontrado" }, 404);

    const estado = String(pedido.estado || "");
    if (!["pagado", "enviado", "entregado"].includes(estado)) {
      return json({ ok: false, error: "El pedido no está pagado", estado }, 409);
    }

    const email = String(pedido.cliente_email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ ok: false, error: "El pedido no tiene un correo válido" }, 422);
    }

    if (!force) {
      const { data: claim, error: claimErr } = await sb
        .from("pagos_eventos")
        .insert({
          evento_id: `correo:${folio}`,
          pedido_id: pedido.id,
          proveedor: "obebe",
          tipo: "correo_enviado",
          payload: { folio, email },
          resultado: { ok: true },
        })
        .select("id")
        .maybeSingle();
      if (claimErr) {
        if (String(claimErr.code || "") === "23505") {
          return json({ ok: true, already: true, folio });
        }
        throw claimErr;
      }
      candadoId = claim ? Number(claim.id) : null;
    }

    const [{ data: items, error: iErr }, { data: envio }] = await Promise.all([
      sb.from("pedido_items").select("nombre,cantidad,talla,color").eq("pedido_id", pedido.id),
      sb.from("envios").select("numero_guia,rastreo_url,paqueteria,servicio").eq("pedido_id", pedido.id)
        .maybeSingle(),
    ]);
    if (iErr) throw iErr;
    if (!items || !items.length) throw new Error("Pedido sin artículos");

    const guia = String(envio?.numero_guia || "").trim();
    const { text, html } = armarCorreo({
      nombre: String(pedido.cliente_nombre || "").trim(),
      folio,
      lineas: agrupar(items as Record<string, unknown>[]),
      total: dineroMx(Number(pedido.total_centavos) || 0),
      cuando: cuandoSeEnvia(),
      paqueteria: String(envio?.paqueteria || pedido.paqueteria || "").trim(),
      guia,
      rastreoUrl: guia
        ? String(envio?.rastreo_url || `https://www.skydropx.com/tracking/${encodeURIComponent(guia)}`)
        : "",
    });

    const from = String(Deno.env.get("RESEND_FROM") || "Obebe Clothes <pedidos@obebe.store>").trim();
    const replyTo = String(Deno.env.get("RESEND_REPLY_TO") || "").trim();
    const bcc = String(Deno.env.get("RESEND_BCC") || "").trim();
    const payload: Record<string, unknown> = {
      from,
      to: [email],
      subject: `Tu pedido ${folio} de Obebe Clothes`,
      html,
      text,
    };
    if (replyTo) payload.reply_to = replyTo;
    if (bcc) payload.bcc = [bcc];

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`Resend ${res.status}: ${String(out?.message || out?.name || "error").slice(0, 300)}`);
    }

    if (force) {
      // Deja constancia sin chocar con el candado si ya existía.
      await sb.from("pagos_eventos").insert({
        evento_id: `correo:${folio}`,
        pedido_id: pedido.id,
        proveedor: "obebe",
        tipo: "correo_enviado",
        payload: { folio, email, reenviado: true },
        resultado: { ok: true },
      });
    }

    return json({ ok: true, folio, email, id: out?.id || "" });
  } catch (e) {
    if (candadoId) {
      await sb.from("pagos_eventos").delete().eq("id", candadoId);
    }
    const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message || e);
    console.error("enviar-correo-pedido", msg);
    return json({ ok: false, error: msg }, 500);
  }
});
