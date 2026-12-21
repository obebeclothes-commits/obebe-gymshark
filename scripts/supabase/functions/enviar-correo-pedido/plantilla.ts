/**
 * Plantilla del correo (sin dependencias de Deno, para poder previsualizarla en local:
 *   node --experimental-strip-types scripts/previsualizar-correo.mjs
 */

/** Días en que se despacha (0=domingo … 6=sábado). Cambia aquí si trabajas sábados. */
export const DIAS_LABORALES = [1, 2, 3, 4, 5];
export const NOMBRES_DIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function dineroMx(centavos: number): string {
  const n = (Number(centavos) || 0) / 100;
  return "$" + n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " MXN";
}

/** Día de la semana (0-6) en hora de México. */
export function diaSemanaMx(fecha = new Date()): number {
  const w = new Intl.DateTimeFormat("en-US", { timeZone: "America/Mexico_City", weekday: "short" })
    .format(fecha);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(w);
}

/** "mañana" si mañana es día laboral; si no, "el lunes" (o el siguiente día hábil). */
export function cuandoSeEnvia(fecha = new Date()): string {
  const hoy = diaSemanaMx(fecha);
  for (let i = 1; i <= 7; i++) {
    const d = (hoy + i) % 7;
    if (DIAS_LABORALES.includes(d)) {
      return i === 1 ? "mañana" : `el ${NOMBRES_DIA[d]}`;
    }
  }
  return "el siguiente día hábil";
}

export type Linea = { nombre: string; talla: string; color: string; cantidad: number };

export function agrupar(items: Record<string, unknown>[]): Linea[] {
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

export function textoLinea(l: Linea): string {
  const det = [l.talla, l.color].filter(Boolean).join(", ");
  return `${l.nombre}${det ? ` (${det})` : ""} × ${l.cantidad}`;
}

export function armarCorreo(opts: {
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

