/**
 * Checkout Etapa E: resumen de carrito + cotización Skydropx (CP/destino).
 */
(function () {
    'use strict';

    var STORAGE_DESTINO = 'obebe_checkout_destino';
    var STORAGE_RATE = 'obebe_checkout_rate';
    var STORAGE_QUOTE = 'obebe_checkout_quote';

    function cfg() {
        return window.OBEBE_DATA_CONFIG || {};
    }

    function shipCfg() {
        return window.ObebeCheckoutShippingConfig || {};
    }

    function leerCarrito() {
        try {
            var raw = localStorage.getItem('carrito');
            var arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (e) {
            return [];
        }
    }

    function filaIdDe(item) {
        var n = Number(item && (item.inventarioFilaId != null ? item.inventarioFilaId : item.inventario_fila_id));
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }

    function itemsCheckout(carrito) {
        return (carrito || [])
            .map(function (item) {
                return {
                    inventarioFilaId: filaIdDe(item),
                    cantidad: Math.max(1, parseInt(item.cantidad, 10) || 1),
                    id: item.id,
                    nombre: item.nombre || 'Producto',
                    talla: item.talla || '',
                    color: item.color || '',
                    precio: Number(item.precio) || 0,
                    imagen1: item.imagen1 || '',
                    tipo: item.tipo || ''
                };
            })
            .filter(function (it) { return it.inventarioFilaId > 0; });
    }

    function formatearPrecio(n) {
        var x = Number(n) || 0;
        return x.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function el(id) {
        return document.getElementById(id);
    }

    function setStatus(msg, isError) {
        var box = el('checkoutStatus');
        if (!box) return;
        box.textContent = msg || '';
        box.className = 'checkout-status' + (isError ? ' is-error' : (msg ? ' is-info' : ''));
    }

    function guardarDestinoForm() {
        var data = {
            nombre: (el('destNombre') && el('destNombre').value || '').trim(),
            telefono: (el('destTelefono') && el('destTelefono').value || '').trim(),
            email: (el('destEmail') && el('destEmail').value || '').trim(),
            calle: (el('destCalle') && el('destCalle').value || '').trim(),
            numero: (el('destNumero') && el('destNumero').value || '').trim(),
            codigoPostal: (el('destCp') && el('destCp').value || '').replace(/\D/g, '').slice(0, 5),
            estado: (el('destEstado') && el('destEstado').value || '').trim(),
            municipio: (el('destMunicipio') && el('destMunicipio').value || '').trim(),
            colonia: (el('destColonia') && el('destColonia').value || '').trim()
        };
        try {
            sessionStorage.setItem(STORAGE_DESTINO, JSON.stringify(data));
        } catch (e) { /* ignore */ }
        return data;
    }

    function cargarDestinoForm() {
        try {
            var raw = sessionStorage.getItem(STORAGE_DESTINO);
            if (!raw) return;
            var d = JSON.parse(raw);
            if (el('destNombre')) el('destNombre').value = d.nombre || '';
            if (el('destTelefono')) el('destTelefono').value = d.telefono || '';
            if (el('destEmail')) el('destEmail').value = d.email || '';
            if (el('destCalle')) el('destCalle').value = d.calle || '';
            if (el('destNumero')) el('destNumero').value = d.numero || '';
            if (el('destCp')) el('destCp').value = d.codigoPostal || '';
            if (el('destEstado')) el('destEstado').value = d.estado || '';
            if (el('destMunicipio')) el('destMunicipio').value = d.municipio || '';
            if (el('destColonia')) el('destColonia').value = d.colonia || '';
        } catch (e) { /* ignore */ }
    }

    function renderResumen(items) {
        var list = el('checkoutItems');
        var subEl = el('checkoutSubtotal');
        var empty = el('checkoutEmpty');
        var formWrap = el('checkoutMain');
        if (!list) return;

        if (!items.length) {
            list.innerHTML = '';
            if (subEl) subEl.textContent = '$0.00';
            if (empty) empty.hidden = false;
            if (formWrap) formWrap.hidden = true;
            return;
        }
        if (empty) empty.hidden = true;
        if (formWrap) formWrap.hidden = false;

        var subtotal = 0;
        list.innerHTML = items.map(function (it) {
            var line = it.precio * it.cantidad;
            subtotal += line;
            var meta = [it.talla ? 'Talla ' + it.talla : '', it.color ? 'Color ' + it.color : '']
                .filter(Boolean).join(' · ');
            var imgSrc = String(it.imagen1 || '').trim();
            var esImg = /^(https?:|data:|\/|\.\/|\.\.\/)/i.test(imgSrc) ||
                /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(imgSrc);
            var media = esImg
                ? '<img class="checkout-line-img" src="' + escapeHtml(imgSrc) + '" alt="' + escapeHtml(it.nombre) + '" loading="lazy">'
                : '<div class="checkout-line-img-fallback" aria-hidden="true"></div>';
            return (
                '<article class="checkout-line">' +
                media +
                '<div class="checkout-line-body">' +
                '<h3 class="checkout-line-name">' + escapeHtml(it.nombre) + '</h3>' +
                (meta ? '<p class="checkout-line-meta">' + escapeHtml(meta) + ' · x' + it.cantidad + '</p>' : '<p class="checkout-line-meta">x' + it.cantidad + '</p>') +
                '</div>' +
                '<div class="checkout-line-price">$' + formatearPrecio(line) + '</div>' +
                '</article>'
            );
        }).join('');

        if (subEl) subEl.textContent = '$' + formatearPrecio(subtotal);

        var pesoHint = el('checkoutPesoHint');
        if (pesoHint && typeof shipCfg().pesoKgPedido === 'function') {
            var kg = shipCfg().pesoKgPedido(items);
            pesoHint.textContent = 'Peso estimado: ~' + kg + ' kg (mín. cotizable 1 kg)';
        }
    }

    function escapeHtml(s) {
        return String(s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function renderRates(rates, quotationId, pesoKg) {
        var box = el('checkoutRates');
        if (!box) return;
        if (!rates || !rates.length) {
            box.innerHTML = '<p class="checkout-rates-empty">No hubo tarifas para ese destino. Revisa CP / colonia o intenta otro código postal.</p>';
            return;
        }
        box.innerHTML = rates.map(function (r, idx) {
            var days = r.days != null ? (r.days + ' día' + (r.days === 1 ? '' : 's')) : 'Plazo n/d';
            var id = 'rate_' + idx;
            return (
                '<label class="checkout-rate" for="' + id + '">' +
                '<input type="radio" name="shippingRate" id="' + id + '" value="' + escapeHtml(r.id) + '"' +
                (idx === 0 ? ' checked' : '') +
                ' data-total="' + Number(r.total) + '"' +
                ' data-provider="' + escapeHtml(r.provider) + '"' +
                ' data-service="' + escapeHtml(r.service) + '"' +
                ' data-days="' + (r.days == null ? '' : r.days) + '"' +
                ' data-currency="' + escapeHtml(r.currency || 'MXN') + '"' +
                ' data-qid="' + escapeHtml(quotationId || '') + '"' +
                ' data-peso="' + (pesoKg != null ? pesoKg : '') + '">' +
                '<span class="checkout-rate-main">' +
                '<span class="checkout-rate-provider">' + escapeHtml(r.provider) + '</span>' +
                '<span class="checkout-rate-service">' + escapeHtml(r.service) + ' · ' + escapeHtml(days) + '</span>' +
                '</span>' +
                '<span class="checkout-rate-price">$' + formatearPrecio(r.total) + '</span>' +
                '</label>'
            );
        }).join('');

        box.querySelectorAll('input[name="shippingRate"]').forEach(function (input) {
            input.addEventListener('change', persistSelectedRate);
        });
        persistSelectedRate();
        actualizarTotales();
    }

    function selectedRateInput() {
        return document.querySelector('input[name="shippingRate"]:checked');
    }

    function persistSelectedRate() {
        var input = selectedRateInput();
        if (!input) {
            try { sessionStorage.removeItem(STORAGE_RATE); } catch (e) { /* ignore */ }
            actualizarTotales();
            return;
        }
        var rate = {
            id: input.value,
            total: Number(input.getAttribute('data-total')) || 0,
            provider: input.getAttribute('data-provider') || '',
            service: input.getAttribute('data-service') || '',
            days: input.getAttribute('data-days') || '',
            currency: input.getAttribute('data-currency') || 'MXN',
            quotationId: input.getAttribute('data-qid') || '',
            pesoKg: input.getAttribute('data-peso') || ''
        };
        try {
            sessionStorage.setItem(STORAGE_RATE, JSON.stringify(rate));
        } catch (e) { /* ignore */ }
        actualizarTotales();
    }

    function subtotalItems(items) {
        return items.reduce(function (s, it) {
            return s + (it.precio * it.cantidad);
        }, 0);
    }

    function actualizarTotales() {
        var items = itemsCheckout(leerCarrito());
        var sub = subtotalItems(items);
        var envio = 0;
        var input = selectedRateInput();
        if (input) envio = Number(input.getAttribute('data-total')) || 0;
        if (el('checkoutSubtotal')) el('checkoutSubtotal').textContent = '$' + formatearPrecio(sub);
        if (el('checkoutShipping')) el('checkoutShipping').textContent = envio > 0 ? ('$' + formatearPrecio(envio)) : '—';
        if (el('checkoutGrand')) el('checkoutGrand').textContent = '$' + formatearPrecio(sub + envio);
        var nextBtn = el('checkoutContinueBtn');
        if (nextBtn) nextBtn.disabled = !(input && envio > 0);
    }

    async function cotizar() {
        var destino = guardarDestinoForm();
        var items = itemsCheckout(leerCarrito());
        if (!items.length) {
            setStatus('El carrito no tiene productos listos para envío.', true);
            return;
        }
        if (!/^\d{5}$/.test(destino.codigoPostal)) {
            setStatus('Ingresa un código postal de 5 dígitos.', true);
            return;
        }
        if (!destino.estado || !destino.municipio || !destino.colonia) {
            setStatus('Completa estado, municipio y colonia.', true);
            return;
        }

        var url = cfg().shippingQuoteUrl;
        var anon = cfg().supabaseAnonKey;
        if (!url || !anon) {
            setStatus('Falta configuración de shippingQuoteUrl / anon key.', true);
            return;
        }

        var btn = el('checkoutQuoteBtn');
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Cotizando…';
        }
        setStatus('Consultando paqueterías…');
        if (el('checkoutRates')) el('checkoutRates').innerHTML = '';

        try {
            var res = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: anon,
                    Authorization: 'Bearer ' + anon
                },
                body: JSON.stringify({
                    destino: {
                        codigoPostal: destino.codigoPostal,
                        estado: destino.estado,
                        municipio: destino.municipio,
                        colonia: destino.colonia
                    },
                    items: items.map(function (it) {
                        return {
                            inventarioFilaId: it.inventarioFilaId,
                            cantidad: it.cantidad,
                            tipo: it.tipo
                        };
                    })
                })
            });
            var data = await res.json().catch(function () { return {}; });
            if (!res.ok || !data.ok) {
                setStatus(data.error || ('Error ' + res.status + ' al cotizar'), true);
                return;
            }
            try {
                sessionStorage.setItem(STORAGE_QUOTE, JSON.stringify({
                    quotationId: data.quotationId,
                    pesoKg: data.pesoKg,
                    at: Date.now()
                }));
            } catch (e) { /* ignore */ }
            renderRates(data.rates || [], data.quotationId, data.pesoKg);
            if ((data.rates || []).length) {
                setStatus('Elige una tarifa para continuar.');
            } else {
                setStatus('Cotización lista, sin tarifas aplicables.', true);
            }
        } catch (err) {
            setStatus('No se pudo cotizar: ' + (err && err.message ? err.message : String(err)), true);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Cotizar envío';
            }
        }
    }

    function leerRateGuardada() {
        var input = selectedRateInput();
        if (input) {
            return {
                id: input.value,
                total: Number(input.getAttribute('data-total')) || 0,
                provider: input.getAttribute('data-provider') || '',
                service: input.getAttribute('data-service') || '',
                quotationId: input.getAttribute('data-qid') || '',
                pesoKg: input.getAttribute('data-peso') || ''
            };
        }
        try {
            var raw = sessionStorage.getItem(STORAGE_RATE);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    async function crearPedidoYPagar() {
        var destino = guardarDestinoForm();
        persistSelectedRate();
        var items = itemsCheckout(leerCarrito());
        var rate = leerRateGuardada();

        if (!items.length) {
            setStatus('El carrito no tiene productos válidos.', true);
            return;
        }
        if (!destino.nombre) {
            setStatus('Escribe tu nombre completo.', true);
            return;
        }
        if (!destino.email || destino.email.indexOf('@') < 0) {
            setStatus('Necesitamos un correo válido para el pago.', true);
            return;
        }
        if (!rate || !rate.id || !rate.quotationId) {
            setStatus('Cotiza y elige una tarifa de envío antes de pagar.', true);
            return;
        }

        var url = cfg().createOrderUrl;
        var anon = cfg().supabaseAnonKey;
        if (!url || !anon) {
            setStatus('Falta createOrderUrl en la configuración.', true);
            return;
        }

        var btn = el('checkoutContinueBtn');
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Creando pedido…';
        }
        setStatus('Reservando inventario y abriendo Mercado Pago…');

        try {
            var res = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: anon,
                    Authorization: 'Bearer ' + anon
                },
                body: JSON.stringify({
                    returnBase: window.location.origin,
                    destino: destino,
                    items: items.map(function (it) {
                        return {
                            inventarioFilaId: it.inventarioFilaId,
                            cantidad: it.cantidad
                        };
                    }),
                    envio: {
                        quotationId: rate.quotationId,
                        rateId: rate.id,
                        total: rate.total,
                        provider: rate.provider,
                        service: rate.service,
                        pesoKg: rate.pesoKg ? Number(rate.pesoKg) : null
                    }
                })
            });
            var data = await res.json().catch(function () { return {}; });
            if (!res.ok || !data.ok || !data.checkoutUrl) {
                setStatus(data.error || ('No se pudo crear el pedido (' + res.status + ')'), true);
                if (btn) {
                    btn.disabled = false;
                    btn.textContent = 'Continuar al pago';
                }
                return;
            }
            try {
                sessionStorage.setItem('obebe_checkout_folio', data.folio || '');
            } catch (e) { /* ignore */ }
            setStatus('Redirigiendo a Mercado Pago…');
            window.location.href = data.checkoutUrl;
        } catch (err) {
            setStatus('Error al crear pedido: ' + (err && err.message ? err.message : String(err)), true);
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Continuar al pago';
            }
        }
    }

    function init() {
        var carrito = leerCarrito();
        var items = itemsCheckout(carrito);
        renderResumen(items);
        cargarDestinoForm();
        actualizarTotales();

        var quoteBtn = el('checkoutQuoteBtn');
        if (quoteBtn) quoteBtn.addEventListener('click', function (e) {
            e.preventDefault();
            cotizar();
        });

        var form = el('checkoutDestinoForm');
        if (form) {
            form.addEventListener('submit', function (e) {
                e.preventDefault();
                cotizar();
            });
            form.addEventListener('change', guardarDestinoForm);
            form.addEventListener('blur', guardarDestinoForm, true);
        }

        var continueBtn = el('checkoutContinueBtn');
        if (continueBtn) {
            continueBtn.addEventListener('click', function (e) {
                e.preventDefault();
                crearPedidoYPagar();
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
