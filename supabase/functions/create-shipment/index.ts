/**
 * Crea guía Skydropx para un pedido ya pagado.
 *
 * Despliegue:
 *   supabase functions deploy create-shipment --no-verify-jwt --project-ref yueajorzawaanubgekpm
 *
 * Secrets: SKYDROPX_CLIENT_ID, SKYDROPX_CLIENT_SECRET, SKYDROPX_API_BASE (opcional)
 *
 * Auth: Bearer = SUPABASE_SERVICE_ROLE_KEY (llamada interna desde mp-webhook)
 * Body: { "folio": "OBE-..." } o { "pedidoId": 123 }
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

function origenEnvio(): {
  name: string;
  company: string;
  phone: string;
  email: string;
  reference: string;
  street1: string;
} | null {
  const name = String(Deno.env.get("SHIP_FROM_NAME") || "").trim();
  const phone = String(Deno.env.get("SHIP_FROM_PHONE") || "").trim();
  const email = String(Deno.env.get("SHIP_FROM_EMAIL") || "").trim();
  const street1 = String(Deno.env.get("SHIP_FROM_STREET") || "").trim();
  const reference = String(Deno.env.get("SHIP_FROM_REFERENCE") || street1).trim();
  if (!name || !phone || !email || !street1) return null;
  return { name, company: "Obebe Clothes", phone, email, reference, street1 };
}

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

/** Avisa al cliente por correo (una sola vez por pedido; no rompe el flujo si falla). */
async function avisarCorreoCliente(folio: string) {
  try {
    const base = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!base || !key || !folio) return;
    const res = await fetch(`${base}/functions/v1/enviar-correo-pedido`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        apikey: key,
      },
      body: JSON.stringify({ folio }),
    });
    console.log("enviar-correo-pedido", res.status);
  } catch (e) {
    console.error("enviar-correo-pedido error", e instanceof Error ? e.message : "error");
  }
}

function skydropxBase(): string {
  return String(Deno.env.get("SKYDROPX_API_BASE") || "https://api-pro.skydropx.com")
    .trim()
    .replace(/\/$/, "");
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

function addressForShipment(a: {
  name: string;
  company: string;
  phone: string;
  email: string;
  reference: string;
  street1: string;
}) {
  // El schema de /shipments solo acepta estos campos; CP/colonia vienen del rate_id.
  return {
    street1: clip(a.street1, 45) || "Domicilio",
    name: clip(a.name, 30) || "Cliente",
    company: clip(a.company, 60) || "Particular",
    phone: clip(a.phone, 20) || "0000000000",
    email: clip(a.email, 80) || "cliente@obebe.store",
    reference: clip(a.reference, 30) || "Domicilio",
  };
}

function clip(s: string, max: number) {
  return String(s || "").trim().slice(0, max);
}

async function tokenSkydropx(): Promise<string> {
  const clientId = Deno.env.get("SKYDROPX_CLIENT_ID") || "";
  const clientSecret = Deno.env.get("SKYDROPX_CLIENT_SECRET") || "";
  if (!clientId || !clientSecret) {
    throw new Error("Faltan SKYDROPX_CLIENT_ID / SKYDROPX_CLIENT_SECRET");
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
    throw new Error(`Skydropx OAuth ${res.status}`);
  }
  return String(body.access_token);
}

function catalogRows(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) return body as Record<string, unknown>[];
  if (body && typeof body === "object") {
    const o = body as Record<string, unknown>;
    if (Array.isArray(o.data)) return o.data as Record<string, unknown>[];
    if (Array.isArray(o.consignment_notes)) {
      return o.consignment_notes as Record<string, unknown>[];
    }
    if (Array.isArray(o.packagings)) return o.packagings as Record<string, unknown>[];
  }
  return [];
}

async function skyGet(path: string, token: string) {
  const res = await fetch(`${skydropxBase()}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

async function resolverConsignmentNote(token: string): Promise<string> {
  const queries = ["ropa", "prenda", "vestir", "textil", "calzado"];
  for (const q of queries) {
    const r = await skyGet(
      `/api/v1/shipments/consignment_notes?per_page=20&description=${encodeURIComponent(q)}`,
      token,
    );
    const rows = catalogRows(r.body);
    for (const row of rows) {
      const code = String(
        row.consignment_note || row.code || row.id ||
          (row.attributes && typeof row.attributes === "object"
            ? (row.attributes as Record<string, unknown>).consignment_note ||
              (row.attributes as Record<string, unknown>).code
            : "") ||
          "",
      ).trim();
      if (code) return code;
    }
  }
  // Fallback: primera página del catálogo
  const all = await skyGet(`/api/v1/shipments/consignment_notes?per_page=20`, token);
  for (const row of catalogRows(all.body)) {
    const code = String(row.consignment_note || row.code || row.id || "").trim();
    if (code) return code;
  }
  throw new Error("No se encontró consignment_note en catálogo Skydropx");
}

async function resolverPackageType(token: string): Promise<string> {
  const queries = ["caja", "box", "paquete", "envelope", "sobre"];
  for (const q of queries) {
    const r = await skyGet(
      `/api/v1/shipments/packagings?per_page=20&name=${encodeURIComponent(q)}`,
      token,
    );
    for (const row of catalogRows(r.body)) {
      const code = String(
        row.code || row.package_type || row.id ||
          (row.attributes && typeof row.attributes === "object"
            ? (row.attributes as Record<string, unknown>).code
            : "") ||
          "",
      ).trim();
      if (code) return code;
    }
  }
  const all = await skyGet(`/api/v1/shipments/packagings?per_page=20`, token);
  for (const row of catalogRows(all.body)) {
    const code = String(row.code || row.package_type || row.id || "").trim();
    if (code) return code;
  }
  throw new Error("No se encontró package_type en catálogo Skydropx");
}

async function resolverOfficeDeliveryPoint(
  token: string,
  rateId: string,
  preferredId = "",
): Promise<string> {
  if (preferredId) return preferredId;
  const r = await skyGet(
    `/api/v1/office_points?rate_id=${encodeURIComponent(rateId)}&direction=delivery&limit=5`,
    token,
  );
  if (!r.ok) {
    throw new Error(`office_points ${r.status}: ${JSON.stringify(r.body).slice(0, 400)}`);
  }
  const rows = catalogRows(r.body);
  for (const row of rows) {
    const id = String(
      row.id ||
        (row.attributes && typeof row.attributes === "object"
          ? (row.attributes as Record<string, unknown>).id
          : "") ||
        "",
    ).trim();
    if (id) return id;
  }
  throw new Error("Rate solo entrega en oficina y no hay office_points disponibles");
}

async function rateEsOfficeOnly(
  token: string,
  quotationId: string,
  rateId: string,
): Promise<boolean> {
  if (!quotationId) return true; // si falló antes por office_only, asumir true al reintentar
  const r = await skyGet(
    `/api/v1/quotations/${encodeURIComponent(quotationId)}`,
    token,
  );
  const rates = Array.isArray((r.body as { rates?: unknown[] })?.rates)
    ? (r.body as { rates: Record<string, unknown>[] }).rates
    : [];
  const rate = rates.find((x) => String(x.id || "") === rateId);
  if (!rate) return false;
  return (
    rate.office_delivery_only === true ||
    String(rate.office_delivery_only || "").toLowerCase() === "true"
  );
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseShipmentResponse(body: Record<string, unknown>) {
  // Etiquetas suelen venir en included[].attributes (packages)
  let includedLabel = "";
  let includedTracking = "";
  const included = Array.isArray(body?.included) ? body.included : [];
  for (const inc of included) {
    if (!inc || typeof inc !== "object") continue;
    const row = inc as Record<string, unknown>;
    const attrs = (row.attributes || {}) as Record<string, unknown>;
    if (!includedLabel) {
      includedLabel = String(attrs.label_url || attrs.label || "");
    }
    if (!includedTracking) {
      includedTracking = String(
        attrs.tracking_number || attrs.master_tracking_number || "",
      );
    }
  }

  // v1 sync style
  if (body?.id && (body.label_url || body.master_tracking_number || includedLabel)) {
    return {
      shipmentId: String(body.id),
      tracking: String(body.master_tracking_number || includedTracking || ""),
      labelUrl: String(body.label_url || includedLabel || ""),
      status: String(body.status || body.workflow_status || ""),
      raw: body,
    };
  }
  // v2 { data: [ { id, attributes } ] } or { data: { id, attributes } }
  const data = body?.data;
  const item = Array.isArray(data) ? data[0] : data;
  if (item && typeof item === "object") {
    const row = item as Record<string, unknown>;
    const attrs = (row.attributes || row) as Record<string, unknown>;
    return {
      shipmentId: String(row.id || attrs.id || ""),
      tracking: String(
        attrs.master_tracking_number ||
          attrs.tracking_number ||
          includedTracking ||
          body.master_tracking_number ||
          "",
      ),
      labelUrl: String(
        attrs.label_url ||
          attrs.label ||
          includedLabel ||
          body.label_url ||
          "",
      ),
      status: String(attrs.workflow_status || attrs.status || body.status || ""),
      raw: body,
    };
  }
  return {
    shipmentId: String(body.id || ""),
    tracking: String(body.master_tracking_number || includedTracking || ""),
    labelUrl: String(body.label_url || includedLabel || ""),
    status: String(body.status || body.workflow_status || "unknown"),
    raw: body,
  };
}

async function pollShipmentDetail(
  token: string,
  shipmentId: string,
  attempts = 12,
  delayMs = 1500,
) {
  let last: Record<string, unknown> = {};
  let best = {
    shipmentId,
    tracking: "",
    labelUrl: "",
    status: "",
    raw: last,
  };
  for (let i = 0; i < attempts; i++) {
    const r = await skyGet(
      `/api/v1/shipments/${encodeURIComponent(shipmentId)}`,
      token,
    );
    last = (r.body && typeof r.body === "object")
      ? r.body as Record<string, unknown>
      : {};
    const parsed = parseShipmentResponse(last);
    best = { ...parsed, raw: last };
    const status = String(parsed.status || "").toLowerCase();
    if (parsed.labelUrl) return best;
    if (status === "error" || status === "failed" || status === "cancelled") {
      return best;
    }
    await sleep(delayMs);
  }
  return best;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return json({ ok: true }, 204);
  }
  if (req.method !== "POST") {
    return json({ ok: false, error: "Método no permitido" }, 405);
  }
  if (!requireServiceRole(req)) {
    return json({ ok: false, error: "No autorizado" }, 401);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const folio = String(body?.folio || "").trim();
    const pedidoIdIn = Number(body?.pedidoId) || 0;
    const officePointOverride = String(body?.officeDeliveryPointId || "").trim();
    if (!folio && !pedidoIdIn) {
      return json({ ok: false, error: "Falta folio o pedidoId" }, 400);
    }

    const sb = adminClient();
    let q = sb
      .from("pedidos")
      .select(
        "id,folio,estado,cliente_nombre,cliente_email,cliente_telefono,dest_calle,dest_numero,dest_colonia,dest_municipio,dest_estado,dest_cp,dest_referencia,skydropx_quotation_id,skydropx_rate_id,paqueteria,servicio_envio",
      );
    q = folio ? q.eq("folio", folio) : q.eq("id", pedidoIdIn);
    const { data: pedido, error: pErr } = await q.maybeSingle();
    if (pErr) return json({ ok: false, error: pErr.message }, 500);
    if (!pedido) return json({ ok: false, error: "Pedido no encontrado" }, 404);
    if (pedido.estado !== "pagado" && pedido.estado !== "enviado") {
      return json(
        { ok: false, error: `Pedido en estado ${pedido.estado}; debe estar pagado` },
        409,
      );
    }

    const { data: envioPrev } = await sb
      .from("envios")
      .select("*")
      .eq("pedido_id", pedido.id)
      .maybeSingle();

    if (
      envioPrev &&
      (String(envioPrev.numero_guia || "").trim() ||
        String(envioPrev.etiqueta_url || "").trim()) &&
      envioPrev.estado === "creado"
    ) {
      let tracking = String(envioPrev.numero_guia || "").trim();
      let labelUrl = String(envioPrev.etiqueta_url || "").trim();
      const shipmentId = String(envioPrev.skydropx_shipment_id || "").trim();
      // Guía ya comprada: si falta PDF, reconsultar Skydropx (no cobra de nuevo).
      if (shipmentId && !labelUrl) {
        const token = await tokenSkydropx();
        const polled = await pollShipmentDetail(token, shipmentId, 8, 1200);
        if (polled.tracking) tracking = polled.tracking;
        if (polled.labelUrl) labelUrl = polled.labelUrl;
        if (labelUrl || tracking) {
          await sb
            .from("envios")
            .update({
              numero_guia: tracking || envioPrev.numero_guia,
              etiqueta_url: labelUrl || "",
              rastreo_url: tracking
                ? `https://www.skydropx.com/tracking/${encodeURIComponent(tracking)}`
                : envioPrev.rastreo_url,
              raw: polled.raw,
              updated_at: new Date().toISOString(),
            })
            .eq("id", envioPrev.id);
        }
      }
      return json({
        ok: true,
        already: true,
        folio: pedido.folio,
        shipmentId: shipmentId || envioPrev.skydropx_shipment_id,
        tracking,
        labelUrl,
      });
    }

    // Si ya hay shipment_id (cobrado) pero aún sin guía: solo consultar, no comprar otra.
    const existingShipmentId = String(envioPrev?.skydropx_shipment_id || "").trim();
    if (existingShipmentId && !String(envioPrev?.numero_guia || "").trim()) {
      const token = await tokenSkydropx();
      const polled = await pollShipmentDetail(token, existingShipmentId);
      const tracking = polled.tracking;
      const labelUrl = polled.labelUrl;
      const envioPatch = {
        skydropx_shipment_id: existingShipmentId,
        numero_guia: tracking || "",
        etiqueta_url: labelUrl || "",
        rastreo_url: tracking
          ? `https://www.skydropx.com/tracking/${encodeURIComponent(tracking)}`
          : "",
        estado: tracking || labelUrl
          ? "creado"
          : String(polled.status || "").toLowerCase() === "error"
          ? "error"
          : "pendiente",
        error_mensaje: tracking || labelUrl
          ? ""
          : JSON.stringify(polled.raw).slice(0, 1500),
        raw: polled.raw,
        updated_at: new Date().toISOString(),
      };
      await sb.from("envios").update(envioPatch).eq("id", envioPrev.id);
      if (tracking || labelUrl) {
        await sb
          .from("pedidos")
          .update({ estado: "enviado", updated_at: new Date().toISOString() })
          .eq("id", pedido.id);
      }
      if (tracking) await avisarCorreoCliente(String(pedido.folio));
      return json({
        ok: !!(tracking || labelUrl),
        polled: true,
        folio: pedido.folio,
        shipmentId: existingShipmentId,
        tracking,
        labelUrl,
        status: polled.status,
        error: tracking || labelUrl ? undefined : "La guía aún no está lista",
      }, tracking || labelUrl ? 200 : 202);
    }

    const rateId = String(
      pedido.skydropx_rate_id || envioPrev?.skydropx_rate_id || "",
    ).trim();
    if (!rateId) {
      return json({ ok: false, error: "Pedido sin rate_id de Skydropx" }, 400);
    }

    const origen = origenEnvio();
    if (!origen) {
      return json({ ok: false, error: "Falta la configuración del remitente" }, 503);
    }

    if (envioPrev?.id && !existingShipmentId) {
      const { data: locked, error: lockErr } = await sb
        .from("envios")
        .update({ estado: "creando", updated_at: new Date().toISOString() })
        .eq("id", envioPrev.id)
        .in("estado", ["pendiente", "error"])
        .select("id")
        .maybeSingle();
      if (lockErr) {
        console.error("create-shipment lock", lockErr.message);
        return json({ ok: false, error: "No se pudo reservar la guía" }, 500);
      }
      if (!locked) {
        return json({ ok: false, error: "La guía ya se está generando" }, 409);
      }
    }

    const streetTo = clip(
      [pedido.dest_calle, pedido.dest_numero].filter(Boolean).join(" #"),
      45,
    ) || clip(pedido.dest_colonia, 45) || "Domicilio";

    const addressTo = addressForShipment({
      name: pedido.cliente_nombre || "Cliente",
      company: "Particular",
      phone: pedido.cliente_telefono || "0000000000",
      email: pedido.cliente_email || "cliente@obebe.store",
      reference: pedido.dest_referencia || pedido.dest_colonia || "Domicilio",
      street1: streetTo,
    });

    const addressFrom = addressForShipment({
      name: origen.name,
      company: origen.company,
      phone: origen.phone,
      email: origen.email,
      reference: origen.reference,
      street1: origen.street1,
    });

    const token = await tokenSkydropx();
    const [consignmentNote, packageType] = await Promise.all([
      resolverConsignmentNote(token),
      resolverPackageType(token),
    ]);

    const shipmentExtra: Record<string, unknown> = {};
    const prevErr = String(envioPrev?.error_mensaje || "");
    const needsOffice =
      !!officePointOverride ||
      prevErr.includes("office_delivery") ||
      (await rateEsOfficeOnly(
        token,
        String(pedido.skydropx_quotation_id || ""),
        rateId,
      ));
    if (needsOffice) {
      const officePointId = await resolverOfficeDeliveryPoint(
        token,
        rateId,
        officePointOverride,
      );
      shipmentExtra.office_delivery = true;
      shipmentExtra.office_delivery_point_id = officePointId;
    }

    const payload = {
      shipment: {
        rate_id: rateId,
        unique_shipment: true,
        printing_format: "standard",
        address_from: addressFrom,
        address_to: addressTo,
        packages: [
          {
            package_number: "1",
            package_protected: false,
            consignment_note: consignmentNote,
            package_type: packageType,
            products: [
              {
                name: "Ropa deportiva Obebe",
                quantity: 1,
                price: 1,
                country_code: "MX",
              },
            ],
          },
        ],
        ...shipmentExtra,
      },
    };

    // Preferir v2; si falla, intentar v1 rate/shipments no hace falta — reintentar v1 shipments/
    let createRes = await fetch(`${skydropxBase()}/api/v2/shipments`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });
    let createBody = await createRes.json().catch(() => ({}));

    if (!createRes.ok) {
      createRes = await fetch(`${skydropxBase()}/api/v1/shipments/`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      });
      createBody = await createRes.json().catch(() => ({}));
    }

    if (!createRes.ok) {
      const errMsg = JSON.stringify(createBody).slice(0, 1500);
      const errPatch = {
        skydropx_rate_id: rateId,
        skydropx_quotation_id: pedido.skydropx_quotation_id,
        estado: "error",
        error_mensaje: errMsg,
        raw: createBody,
        updated_at: new Date().toISOString(),
      };
      if (envioPrev?.id) {
        await sb.from("envios").update(errPatch).eq("id", envioPrev.id);
      } else {
        await sb.from("envios").insert({
          pedido_id: pedido.id,
          costo_centavos: 0,
          ...errPatch,
        });
      }
      return json(
        {
          ok: false,
          error: `Skydropx envío ${createRes.status}`,
          detail: createBody,
          folio: pedido.folio,
        },
        502,
      );
    }

    let parsed = parseShipmentResponse(createBody as Record<string, unknown>);
    let shipmentId = parsed.shipmentId;
    let tracking = parsed.tracking;
    let finalLabel = parsed.labelUrl;
    let status = parsed.status;
    let rawOut: Record<string, unknown> = createBody as Record<string, unknown>;

    if (shipmentId && !(tracking || finalLabel)) {
      const polled = await pollShipmentDetail(token, shipmentId);
      tracking = polled.tracking || tracking;
      finalLabel = polled.labelUrl || finalLabel;
      status = polled.status || status;
      rawOut = polled.raw || rawOut;
      if (!shipmentId) shipmentId = polled.shipmentId;
    }

    const envioPatch = {
      skydropx_shipment_id: shipmentId || null,
      skydropx_quotation_id: pedido.skydropx_quotation_id,
      skydropx_rate_id: rateId,
      paqueteria: pedido.paqueteria || "",
      servicio: pedido.servicio_envio || "",
      numero_guia: tracking || "",
      etiqueta_url: finalLabel || "",
      rastreo_url: tracking
        ? `https://www.skydropx.com/tracking/${encodeURIComponent(tracking)}`
        : "",
      estado: tracking || finalLabel ? "creado" : "pendiente",
      error_mensaje: "",
      raw: rawOut,
      updated_at: new Date().toISOString(),
    };

    if (envioPrev?.id) {
      await sb.from("envios").update(envioPatch).eq("id", envioPrev.id);
    } else {
      await sb.from("envios").insert({
        pedido_id: pedido.id,
        costo_centavos: 0,
        ...envioPatch,
      });
    }

    if (tracking || finalLabel) {
      await sb
        .from("pedidos")
        .update({
          estado: "enviado",
          updated_at: new Date().toISOString(),
        })
        .eq("id", pedido.id);
    }

    if (tracking) await avisarCorreoCliente(String(pedido.folio));

    return json({
      ok: true,
      folio: pedido.folio,
      shipmentId,
      tracking,
      labelUrl: finalLabel,
      status,
      pendingLabel: !(tracking || finalLabel),
    });
  } catch (e) {
    console.error("create-shipment", e instanceof Error ? e.message : "error");
    return json({ ok: false, error: "No se pudo generar la guía" }, 500);
  }
});
