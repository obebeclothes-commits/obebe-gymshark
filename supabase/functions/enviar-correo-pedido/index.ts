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

/** Días en que se despacha (0=domingo … 6=sábado). Cambia aquí si trabajas sábados. */
const DIAS_LABORALES = [1, 2, 3, 4, 5];
const NOMBRES_DIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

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

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function dineroMx(centavos: number): string {
  const n = (Number(centavos) || 0) / 100;
  return "$" + n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " MXN";
}

/** Día de la semana (0-6) en hora de México. */
function diaSemanaMx(fecha = new Date()): number {
  const w = new Intl.DateTimeFormat("en-US", { timeZone: "America/Mexico_City", weekday: "short" })
    .format(fecha);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(w);
}

/** "mañana" si mañana es día laboral; si no, "el lunes" (o el siguiente día hábil). */
function cuandoSeEnvia(fecha = new Date()): string {
  const hoy = diaSemanaMx(fecha);
  for (let i = 1; i <= 7; i++) {
    const d = (hoy + i) % 7;
    if (DIAS_LABORALES.includes(d)) {
      return i === 1 ? "mañana" : `el ${NOMBRES_DIA[d]}`;
    }
  }
  return "el siguiente día hábil";
}

type Linea = { nombre: string; talla: string; color: string; cantidad: number };

function agrupar(items: Record<string, unknown>[]): Linea[] {
  const map = new Map<string, Linea>();
  for (const it of items) {
    const nombre = String(it.nombre || "").trim();
    const talla = String(it.talla || "").trim();
    const color = String(it.color || "").trim();
    const key = [nombre, talla, color].join("|").toLowerCase();
    const prev = map.get(key);
    const qty = Math.max(1, Number(it.cantidad) || 1);
    if (prev) prev.cantidad += qty;
    else map.set(key, { nombre, talla, color, cantidad: qty });
  }
  return Array.from(map.values());
}

function textoLinea(l: Linea): string {
  const det = [l.talla, l.color].filter(Boolean).join(", ");
  return `${l.nombre}${det ? ` (${det})` : ""} × ${l.cantidad}`;
}

function armarCorreo(opts: {
  nombre: string;
  folio: string;
  lineas: Linea[];
  total: string;
  cuando: string;
  paqueteria: string;
  guia: string;
  rastreoUrl: string;
}) {
  const primerNombre = opts.nombre.split(/\s+/)[0] || "";
  const saludo = primerNombre ? `Hola ${primerNombre},` : "Hola,";
  const intro = `Te confirmamos que los siguientes artículos serán enviados ${opts.cuando} dentro del horario laboral:`;
  const cierre1 =
    "Agradecemos mucho tu preferencia. Esperamos que disfrutes tus prendas y que tengas una excelente experiencia con nosotros.";
  const cierre2 = "¡Gracias por formar parte de Obebe Clothes!";
  const llegada = "Tu paquete llegará pronto a tu domicilio.";

  const guiaTxt = opts.guia
    ? `Paquetería: ${opts.paqueteria || "—"}\nNúmero de guía: ${opts.guia}` +
      (opts.rastreoUrl ? `\nRastrea tu envío: ${opts.rastreoUrl}` : "")
    : "";

  const text = [
    saludo,
    "",
    "¡Muchas gracias por tu compra y por confiar en Obebe Clothes!",
    "",
    intro,
    "",
    ...opts.lineas.map(textoLinea),
    "",
    `Total de tu pedido: ${opts.total}`,
    `Folio: ${opts.folio}`,
    ...(guiaTxt ? ["", guiaTxt] : []),
    "",
    llegada,
    "",
    cierre1,
    "",
    cierre2,
    "",
    "Saludos,",
    "Equipo Obebe Clothes",
    "www.obebe.store",
  ].join("\n");

  const lis = opts.lineas.map((l) => `<li style="margin:4px 0">${esc(textoLinea(l))}</li>`).join("");
  const guiaHtml = opts.guia
    ? `<div style="background:#f5f5f5;border-radius:8px;padding:12px 16px;margin:16px 0">
         <div><strong>Paquetería:</strong> ${esc(opts.paqueteria || "—")}</div>
         <div><strong>Número de guía:</strong> ${esc(opts.guia)}</div>
         ${
      opts.rastreoUrl
        ? `<div style="margin-top:8px"><a href="${esc(opts.rastreoUrl)}" style="color:#0d0d0d;font-weight:bold">Rastrear mi envío</a></div>`
        : ""
    }
       </div>`
    : "";

  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#ffffff">
<div style="max-width:560px;margin:0 auto;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a">
  <p>${esc(saludo)}</p>
  <p>¡Muchas gracias por tu compra y por confiar en <strong>Obebe Clothes</strong>!</p>
  <p>${esc(intro)}</p>
  <ul style="padding-left:20px">${lis}</ul>
  <p><strong>Total de tu pedido: ${esc(opts.total)}</strong><br><span style="color:#666">Folio: ${esc(opts.folio)}</span></p>
  ${guiaHtml}
  <p>${esc(llegada)}</p>
  <p>${esc(cierre1)}</p>
  <p>${esc(cierre2)}</p>
  <p>Saludos,<br>Equipo Obebe Clothes<br><a href="https://www.obebe.store" style="color:#0d0d0d">www.obebe.store</a></p>
</div></body></html>`;

  return { text, html };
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
