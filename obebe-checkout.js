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

    function precioSegunPiezas(item, piezas) {
        var menudeo = Number(item.precioMenudeo) || 0;
        var actual = Number(item.precio) || 0;
        var p20 = Number(item.precioMayoreo) || 0;
        var p50 = Number(item.precioMayoreo50) || 0;
        var rebaja = Number(item.precioOfertaSemanal) || 0;
        if (!p20 && item.esMayoreo && menudeo > 0 && actual > 0 && actual < menudeo - 0.009) p20 = actual;
        var retail = menudeo > 0 ? menudeo : actual;
        if (!(rebaja > 0) && item.esOfertaSemanal && actual > 0 && actual < retail) rebaja = actual;
        var tier = retail;
        if (piezas >= 50 && p50 > 0) tier = p50;
        else if (piezas >= 20 && p20 > 0) tier = p20;
        else if (piezas >= 20 && retail > 0 && !(p20 > 0 || p50 > 0)) tier = Math.round(retail * 0.9);
        else if ((item.esMayoreo || item.mayoreo) && retail > 0 && piezas < 20) tier = retail;
        if (rebaja > 0 && rebaja < tier) return rebaja;
        return tier > 0 ? tier : actual;
    }

    function itemsCheckout(carrito) {
        var base = (carrito || []).map(function (item) {
            return {
                inventarioFilaId: filaIdDe(item),
                cantidad: Math.max(1, parseInt(item.cantidad, 10) || 1),
                id: item.id,
                nombre: item.nombre || 'Producto',
                talla: item.talla || '',
                color: item.color || '',
                precio: Number(item.precio) || 0,
                precioMenudeo: Number(item.precioMenudeo) || 0,
                precioMayoreo: Number(item.precioMayoreo) || 0,
                precioMayoreo50: Number(item.precioMayoreo50) || 0,
                esMayoreo: !!item.esMayoreo || !!item.mayoreo,
                mayoreo: !!item.mayoreo || !!item.esMayoreo,
                esOfertaSemanal: !!item.esOfertaSemanal,
                precioOfertaSemanal: Number(item.precioOfertaSemanal) || 0,
                imagen1: item.imagen1 || '',
                tipo: item.tipo || ''
            };
        }).filter(function (it) { return it.inventarioFilaId > 0; });
        var piezas = base.reduce(function (s, it) { return s + it.cantidad; }, 0);
        base.forEach(function (it) {
            it.precio = precioSegunPiezas(it, piezas);
        });
        return base;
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

    function normalizarTelefono(v) {
        return String(v || '').replace(/\D/g, '').slice(0, 10);
    }

    function emailValido(v) {
        var s = String(v || '').trim();
        return s.length > 3 && s.indexOf('@') > 0 && s.indexOf('.') > s.indexOf('@');
    }

    function guardarDestinoForm() {
        var telEl = el('destTelefono');
        if (telEl) telEl.value = normalizarTelefono(telEl.value);
        var data = {
            nombre: (el('destNombre') && el('destNombre').value || '').trim(),
            telefono: normalizarTelefono(telEl && telEl.value),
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
            if (el('destTelefono')) el('destTelefono').value = normalizarTelefono(d.telefono || '');
            if (el('destEmail')) el('destEmail').value = d.email || '';
            if (el('destCalle')) el('destCalle').value = d.calle || '';
            if (el('destNumero')) el('destNumero').value = d.numero || '';
            if (el('destCp')) el('destCp').value = d.codigoPostal || '';
            if (el('destEstado')) el('destEstado').value = d.estado || '';
            if (el('destMunicipio')) el('destMunicipio').value = d.municipio || '';
            if (el('destColonia')) el('destColonia').value = d.colonia || '';
        } catch (e) { /* ignore */ }
    }

    function candidatosImagenCheckout(fuente) {
        if (!fuente) return [];
        var q = '';
        var qi = fuente.indexOf('?');
        var path = fuente;
        if (qi >= 0) {
            q = fuente.slice(qi);
            path = fuente.slice(0, qi);
        }
        var base = path.replace(/\.(png|jpe?g|webp|avif|gif)$/i, '');
        // Preferir avif/jpeg antes que webp: Uniqlo casi no tiene .webp en disco.
        var todos = [base + '.avif' + q, base + '.jpeg' + q, base + '.jpg' + q, base + '.webp' + q, base + '.png' + q, path + q];
        return todos.filter(function (v, i, a) { return v && a.indexOf(v) === i; });
    }

    function candidatosImagenLineaCheckout(it) {
        var fuente = String(it && it.imagen1 || '').trim();
        var list = candidatosImagenCheckout(fuente);
        var id = String(it && it.id != null ? it.id : '').trim();
        if (!/^\d+$/.test(id)) {
            var m = fuente.match(/(\d+)(?:\.\d+)?\.(?:webp|jpe?g|png|gif|avif)(?:\?|$)/i);
            if (m) id = m[1];
        }
        if (/^\d+$/.test(id)) {
            list = list.concat(candidatosImagenCheckout('hombre/' + id + '.webp'));
            list = list.concat(candidatosImagenCheckout('mujer/' + id + '.webp'));
        }
        return list.filter(function (v, i, a) { return v && a.indexOf(v) === i; });
    }

    var cacheUrlImagenCheckout = Object.create(null);

    function resolverUrlImagenCheckout(candidatos, done) {
        var clave = candidatos.join('|');
        if (Object.prototype.hasOwnProperty.call(cacheUrlImagenCheckout, clave)) {
            done(cacheUrlImagenCheckout[clave] || '');
            return;
        }
        var i = 0;
        var probe = new Image();
        var timer = null;
        var vivo = true;
        function cleanup() {
            if (timer) {
                clearTimeout(timer);
                timer = null;
            }
            probe.onload = null;
            probe.onerror = null;
        }
        function terminar(url) {
            if (!vivo) return;
            vivo = false;
            cleanup();
            cacheUrlImagenCheckout[clave] = url || '';
            done(url || '');
        }
        function next() {
            if (!vivo) return;
            cleanup();
            if (i >= candidatos.length) {
                terminar('');
                return;
            }
            var url = candidatos[i++];
            timer = setTimeout(function () { next(); }, 700);
            probe.onload = function () {
                if (probe.naturalWidth > 0) terminar(url);
                else next();
            };
            probe.onerror = next;
            probe.src = url;
        }
        next();
    }

    function cablearImagenesCheckout(root) {
        if (!root) return;
        var imgs = root.querySelectorAll('img[data-checkout-img]');
        Array.prototype.forEach.call(imgs, function (img) {
            var raw = '';
            try { raw = decodeURIComponent(img.getAttribute('data-checkout-src') || ''); } catch (e) { raw = img.getAttribute('data-checkout-src') || ''; }
            var id = img.getAttribute('data-checkout-id') || '';
            var candidatos = candidatosImagenLineaCheckout({ imagen1: raw, id: id });
            function reemplazarFallback() {
                var ph = document.createElement('div');
                ph.className = 'checkout-line-img-fallback';
                ph.setAttribute('aria-hidden', 'true');
                if (img.parentNode) img.parentNode.replaceChild(ph, img);
            }
            if (!candidatos.length) {
                reemplazarFallback();
                return;
            }
            resolverUrlImagenCheckout(candidatos, function (url) {
                if (!url) {
                    reemplazarFallback();
                    return;
                }
                img.onerror = reemplazarFallback;
                img.src = url;
            });
        });
    }

    function htmlLineasPedido(items) {
        return items.map(function (it) {
            var line = it.precio * it.cantidad;
            var meta = [it.talla ? 'Talla ' + it.talla : '', it.color ? 'Color ' + it.color : '']
                .filter(Boolean).join(' · ');
            var imgSrc = String(it.imagen1 || '').trim();
            var esImg = /^(https?:|data:|\/|\.\/|\.\.\/)/i.test(imgSrc) ||
                /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(imgSrc) ||
                /^\d+$/.test(String(it.id || '').trim());
            var media = esImg
                ? '<img class="checkout-line-img" alt="' + escapeHtml(it.nombre) + '" loading="lazy" data-checkout-img="1" data-checkout-src="' +
                    encodeURIComponent(imgSrc) + '" data-checkout-id="' + escapeHtml(it.id) + '">'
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
    }

    function renderResumen(items) {
        var list = el('checkoutItems');
        var subEl = el('checkoutSubtotal');
        var empty = el('checkoutEmpty');
        var formWrap = el('checkoutMain');
        var mobileSummary = el('checkoutMobileSummary');
        var mobileItems = el('checkoutMobileSummaryItems');
        if (!list) return;

        if (!items.length) {
            list.innerHTML = '';
            if (mobileItems) mobileItems.innerHTML = '';
            if (subEl) subEl.textContent = '$0.00';
            if (empty) empty.hidden = false;
            if (formWrap) formWrap.hidden = true;
            if (mobileSummary) mobileSummary.hidden = true;
            return;
        }
        if (empty) empty.hidden = true;
        if (formWrap) formWrap.hidden = false;
        if (mobileSummary) mobileSummary.hidden = false;

        var subtotal = subtotalItems(items);
        var html = htmlLineasPedido(items);
        list.innerHTML = html;
        if (mobileItems) mobileItems.innerHTML = html;
        cablearImagenesCheckout(list);
        if (mobileItems) cablearImagenesCheckout(mobileItems);

        if (subEl) subEl.textContent = '$' + formatearPrecio(subtotal);
        if (el('checkoutMobileSubtotal')) el('checkoutMobileSubtotal').textContent = '$' + formatearPrecio(subtotal);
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
        var totalTxt = '$' + formatearPrecio(sub + envio);
        var envioTxt = envio > 0 ? ('$' + formatearPrecio(envio)) : '—';
        var subTxt = '$' + formatearPrecio(sub);
        if (el('checkoutSubtotal')) el('checkoutSubtotal').textContent = subTxt;
        if (el('checkoutShipping')) el('checkoutShipping').textContent = envioTxt;
        if (el('checkoutGrand')) el('checkoutGrand').textContent = totalTxt;
        if (el('checkoutMobileSubtotal')) el('checkoutMobileSubtotal').textContent = subTxt;
        if (el('checkoutMobileShipping')) el('checkoutMobileShipping').textContent = envioTxt;
        if (el('checkoutMobileGrand')) el('checkoutMobileGrand').textContent = totalTxt;
        if (el('checkoutMobileSummaryTotal')) el('checkoutMobileSummaryTotal').textContent = totalTxt;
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
        if (!emailValido(destino.email)) {
            setStatus('El correo electrónico es obligatorio.', true);
            return;
        }
        if (!destino.telefono || destino.telefono.length !== 10) {
            setStatus('El teléfono es obligatorio (10 dígitos).', true);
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
        if (!emailValido(destino.email)) {
            setStatus('El correo electrónico es obligatorio.', true);
            return;
        }
        if (!destino.telefono || destino.telefono.length !== 10) {
            setStatus('El teléfono es obligatorio (10 dígitos).', true);
            return;
        }
        if (!destino.calle) {
            setStatus('Escribe la calle.', true);
            return;
        }
        if (!destino.numero) {
            setStatus('Escribe el número exterior.', true);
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
        setStatus('Calculando el total…');

        var payload = {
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
                provider: rate.provider,
                service: rate.service
            }
        };

        function postPedido(body) {
            return fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: anon,
                    Authorization: 'Bearer ' + anon
                },
                body: JSON.stringify(body)
            }).then(function (res) {
                return res.json().catch(function () { return {}; }).then(function (data) {
                    return { res: res, data: data };
                });
            });
        }

        function pintarLineasServidor(lineas) {
            if (!lineas || !lineas.length) return;
            ['checkoutItems', 'checkoutMobileSummaryItems'].forEach(function (id) {
                var box = el(id);
                if (!box) return;
                var prices = box.querySelectorAll('.checkout-line-price');
                lineas.forEach(function (ln, i) {
                    if (!prices[i]) return;
                    var qty = Math.max(1, parseInt(ln.cantidad, 10) || 1);
                    var unit = Number(ln.precio) || 0;
                    prices[i].textContent = '$' + formatearPrecio(unit * qty);
                });
            });
        }

        function pintarTotalesServidor(data) {
            var subTxt = '$' + formatearPrecio(data.subtotal);
            var envioTxt = '$' + formatearPrecio(data.envio);
            var totalTxt = '$' + formatearPrecio(data.total);
            pintarLineasServidor(data.lineas);
            if (el('checkoutSubtotal')) el('checkoutSubtotal').textContent = subTxt;
            if (el('checkoutShipping')) el('checkoutShipping').textContent = envioTxt;
            if (el('checkoutGrand')) el('checkoutGrand').textContent = totalTxt;
            if (el('checkoutMobileSubtotal')) el('checkoutMobileSubtotal').textContent = subTxt;
            if (el('checkoutMobileShipping')) el('checkoutMobileShipping').textContent = envioTxt;
            if (el('checkoutMobileGrand')) el('checkoutMobileGrand').textContent = totalTxt;
            if (el('checkoutMobileSummaryTotal')) el('checkoutMobileSummaryTotal').textContent = totalTxt;
        }

        try {
            var previo = await postPedido(Object.assign({ preview: true }, payload));
            if (!previo.res.ok || !previo.data.ok) {
                setStatus(previo.data.error || 'No se pudo calcular el total.', true);
                if (btn) {
                    btn.disabled = false;
                    btn.textContent = 'Continuar al pago';
                }
                return;
            }
            pintarTotalesServidor(previo.data);
            setStatus('Reservando inventario y abriendo Mercado Pago…');
            var creado = await postPedido(payload);
            var data = creado.data;
            if (!creado.res.ok || !data.ok || !data.checkoutUrl) {
                setStatus(data.error || 'No se pudo crear el pedido.', true);
                if (btn) {
                    btn.disabled = false;
                    btn.textContent = 'Continuar al pago';
                }
                return;
            }
            pintarTotalesServidor(data);
            try {
                sessionStorage.setItem('obebe_checkout_folio', data.folio || '');
                sessionStorage.setItem('obebe_checkout_token', data.accesoToken || '');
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

    function listoCheckout() {
        var sk = el('checkoutSkeleton');
        if (sk) sk.hidden = true;
        document.body.classList.add('checkout-ready');
    }

    function init() {
        var carrito = leerCarrito();
        var items = itemsCheckout(carrito);
        renderResumen(items);
        cargarDestinoForm();
        actualizarTotales();
        listoCheckout();

        var telInput = el('destTelefono');
        if (telInput) {
            telInput.addEventListener('input', function () {
                var pos = telInput.selectionStart;
                var before = telInput.value.length;
                telInput.value = normalizarTelefono(telInput.value);
                var diff = before - telInput.value.length;
                if (typeof pos === 'number') {
                    try { telInput.setSelectionRange(Math.max(0, pos - diff), Math.max(0, pos - diff)); } catch (e) { /* ignore */ }
                }
                guardarDestinoForm();
            });
        }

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

        var termsModal = el('checkoutTermsModal');
        var termsBtn = el('checkoutTermsBtn');
        function seleccionarPolitica(id) {
            if (!termsModal || !id) return;
            termsModal.querySelectorAll('[data-policy-tab]').forEach(function (t) {
                var on = t.getAttribute('data-policy-tab') === id;
                t.classList.toggle('is-active', on);
                t.setAttribute('aria-selected', on ? 'true' : 'false');
            });
            termsModal.querySelectorAll('[data-policy-panel]').forEach(function (panel) {
                panel.hidden = panel.getAttribute('data-policy-panel') !== id;
            });
            var sel = el('checkoutPolicySelect');
            if (sel && sel.value !== id) sel.value = id;
        }
        function cerrarTerminos() {
            if (!termsModal) return;
            termsModal.classList.remove('is-open');
            termsModal.hidden = true;
            document.body.style.overflow = '';
        }
        function abrirTerminos() {
            if (!termsModal) return;
            termsModal.hidden = false;
            termsModal.classList.add('is-open');
            document.body.style.overflow = 'hidden';
        }
        if (termsBtn) {
            termsBtn.addEventListener('click', function (e) {
                e.preventDefault();
                abrirTerminos();
            });
        }
        if (termsModal) {
            termsModal.querySelectorAll('[data-terms-close]').forEach(function (node) {
                node.addEventListener('click', cerrarTerminos);
            });
            document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape') cerrarTerminos();
            });
            termsModal.querySelectorAll('[data-policy-tab]').forEach(function (tab) {
                tab.addEventListener('click', function () {
                    seleccionarPolitica(tab.getAttribute('data-policy-tab'));
                });
            });
            var policySelect = el('checkoutPolicySelect');
            if (policySelect) {
                policySelect.addEventListener('change', function () {
                    seleccionarPolitica(policySelect.value);
                });
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
