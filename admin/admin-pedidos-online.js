(function (global) {
    'use strict';

    var state = {
        pedidos: [],
        loading: false,
        msg: '',
        err: '',
        filtro: '',
        estado: 'todos',
        desde: '',
        hasta: '',
        editando: false,
        seleccion: {},
        borrando: false,
        root: null
    };

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function urlSegura(u) {
        var s = String(u || '').trim();
        if (!/^https:\/\//i.test(s)) return '';
        return s;
    }

    function money(centavos) {
        var n = (Number(centavos) || 0) / 100;
        return '$' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function tagEstado(estado) {
        var e = String(estado || '');
        var cls = 'admin-tag-muted';
        if (e === 'enviado' || e === 'pagado' || e === 'creado') cls = 'admin-tag-ok';
        else if (e === 'cancelado' || e === 'error') cls = 'admin-tag-danger';
        else if (e === 'pendiente_pago' || e === 'pendiente') cls = 'admin-tag-warn';
        return '<span class="admin-tag ' + cls + '">' + esc(e || '—') + '</span>';
    }

    function fmtFecha(iso) {
        if (!iso) return '—';
        try {
            var d = new Date(iso);
            if (isNaN(d.getTime())) return esc(iso);
            return d.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
        } catch (e) {
            return esc(iso);
        }
    }

    function diaLocal(iso) {
        if (!iso) return '';
        var d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        var y = d.getFullYear();
        var m = String(d.getMonth() + 1).padStart(2, '0');
        var day = String(d.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
    }

    function backend() {
        return global.ObebeAdminBackend;
    }

    function dialog() {
        return global.ObebeAdminDialog;
    }

    function setMsg(msg, isErr) {
        state.msg = isErr ? '' : (msg || '');
        state.err = isErr ? (msg || '') : '';
    }

    function cargar(mantenerMensaje) {
        state.loading = true;
        if (!mantenerMensaje) setMsg('');
        render();
        return backend().callAdminApi('getPedidosOnline', { limit: 120 }).then(function (res) {
            state.pedidos = (res && res.pedidos) || [];
            state.loading = false;
            if (!mantenerMensaje) {
                setMsg(state.pedidos.length ? '' : 'No hay pedidos online aún.');
            }
            render();
        }).catch(function (err) {
            state.loading = false;
            setMsg((err && err.message) || String(err), true);
            render();
        });
    }

    function pedidosFiltrados() {
        var q = String(state.filtro || '').trim().toLowerCase();
        return state.pedidos.filter(function (p) {
            if (state.estado && state.estado !== 'todos' && String(p.estado) !== state.estado) {
                return false;
            }
            var dia = diaLocal(p.createdAt);
            if (state.desde && dia && dia < state.desde) return false;
            if (state.hasta && dia && dia > state.hasta) return false;
            if (!q) return true;
            var refs = ((p.items || []).map(function (it) { return it.ref || ''; }).join(' '));
            var blob = [
                p.folio, p.estado, p.mpStatus, p.clienteNombre, p.clienteEmail,
                p.clienteTelefono, p.destino, refs,
                p.envio && p.envio.numeroGuia
            ].join(' ').toLowerCase();
            return blob.indexOf(q) >= 0;
        });
    }

    function filaInventarioDeItem(it) {
        try {
            var st = global.ObebeAdminData && global.ObebeAdminData.getEstado ? global.ObebeAdminData.getEstado() : null;
            var filas = (st && st.filas) || [];
            var id = Number(it.inventarioFilaId) || 0;
            if (id) {
                for (var i = 0; i < filas.length; i++) {
                    if (Number(filas[i].inventarioDbId) === id) return filas[i];
                }
            }
        } catch (e) { /* ignore */ }
        return { ref: parseInt(it.ref, 10) || 0, nombre: it.nombre || '', celdas: [] };
    }

    function candidatosFotoItem(it) {
        var cands = [];
        var D = global.ObebeAdminData;
        try {
            if (D && D.candidatosImagenInventarioAdmin) {
                cands = D.candidatosImagenInventarioAdmin(filaInventarioDeItem(it)) || [];
            }
        } catch (e) { cands = []; }
        var ref = String(it.ref || '').replace(/[^\d.]/g, '');
        if (!cands.length && ref) {
            ['hombre', 'mujer'].forEach(function (c) {
                ['webp', 'avif', 'jpeg', 'jpg'].forEach(function (ext) {
                    cands.push('../' + c + '/' + ref + '.' + ext);
                });
            });
        }
        return cands;
    }

    function thumbItemHtml(it) {
        var cands = candidatosFotoItem(it);
        if (!cands.length) return '<span class="admin-po-thumb admin-po-thumb-empty" aria-hidden="true"></span>';
        return '<img class="admin-po-thumb" src="' + esc(cands[0]) + '" alt="' + esc(it.nombre || 'Artículo') + '" ' +
            'loading="lazy" decoding="async" data-candidate-step="0" data-candidates="' + esc(cands.join('|')) + '" ' +
            'onerror="typeof adminMayoreoImgFallback===\'function\'&&adminMayoreoImgFallback(this)">';
    }

    function itemHtml(it) {
        var qty = Number(it.cantidad) || 1;
        var unit = Number(it.precioCentavos) || 0;
        var detalle = [it.talla ? 'Talla ' + it.talla : '', it.color ? it.color : ''].filter(Boolean).join(' · ');
        var precio = money(unit) + ' c/u' + (qty > 1 ? ' · subtotal ' + money(unit * qty) : '');
        return '<div class="admin-po-item">' +
            thumbItemHtml(it) +
            '<div class="admin-po-item-info">' +
            '<div class="admin-po-item-nombre">' + esc(it.nombre || '—') +
            ' <span class="admin-po-item-qty">× ' + qty + '</span></div>' +
            (detalle ? '<div class="admin-muted-text">' + esc(detalle) + '</div>' : '') +
            '<div class="admin-po-item-precio">' + esc(precio) + '</div>' +
            '</div></div>';
    }

    function estaPagado(p) {
        var e = String((p && p.estado) || '');
        return e === 'pagado' || e === 'enviado' || e === 'entregado';
    }

    function puedeRegistrarVenta(p) {
        return estaPagado(p) && p.inventarioDescontado && !p.ventaRegistrada;
    }

    function sePuedeBorrar(p) {
        var e = String((p && p.estado) || '');
        return e !== 'pagado' && e !== 'enviado' && e !== 'entregado';
    }

    function chip(id, label) {
        var on = state.estado === id ? ' is-active' : '';
        return '<button type="button" class="admin-po-chip' + on + '" data-estado="' + esc(id) + '">' +
            esc(label) + '</button>';
    }

    function td(label, html, extraClass) {
        return '<td data-label="' + esc(label) + '"' +
            (extraClass ? ' class="' + esc(extraClass) + '"' : '') +
            '><div class="admin-po-value">' + html + '</div></td>';
    }

    function accionesHtml(p) {
        var env = p.envio || {};
        var acciones = [];
        var etiqueta = urlSegura(env.etiquetaUrl);
        if (etiqueta) {
            acciones.push(
                '<a class="admin-btn admin-btn-sm admin-po-btn-label" href="' + esc(etiqueta) +
                '" target="_blank" rel="noopener">Imprimir etiqueta</a>'
            );
        }
        if (env.numeroGuia) {
            var track = urlSegura(env.rastreoUrl) || ('https://www.skydropx.com/tracking/' + encodeURIComponent(env.numeroGuia));
            acciones.push(
                '<a class="admin-btn admin-btn-ghost admin-btn-sm admin-po-track" href="' + esc(track) +
                '" target="_blank" rel="noopener" title="Rastrear ' + esc(env.numeroGuia) + '">' +
                '<span class="admin-po-track-prefix">Rastrear</span> ' +
                '<span class="admin-po-track-guia">' + esc(env.numeroGuia) + '</span></a>'
            );
        }
        if (p.estado === 'pendiente_pago') {
            acciones.push(
                '<button type="button" class="admin-btn admin-btn-success admin-btn-sm" data-confirm="' +
                esc(p.folio) +
                '" title="Consulta Mercado Pago por si el pago ya entró y el webhook falló">Confirmar pago</button>'
            );
        }
        if (puedeRegistrarVenta(p)) {
            acciones.push(
                '<button type="button" class="admin-btn admin-btn-success admin-btn-sm" data-venta="' +
                esc(p.folio) +
                '" title="Agrega el pedido a Ventas y al cliente en Clientes (no vuelve a bajar stock)">Registrar venta</button>'
            );
        }
        if (estaPagado(p) && p.inventarioDescontado && p.ventaRegistrada) {
            acciones.push(
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-venta="' +
                esc(p.folio) + '" data-rehacer="1" ' +
                'title="Borra las líneas de este pedido en Ventas y las vuelve a crear con la comisión de Mercado Pago (−4.06%)">' +
                'Rehacer venta</button>'
            );
        }
        if (estaPagado(p) && p.clienteEmail) {
            acciones.push(
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-correo="' +
                esc(p.folio) + '" title="Manda al cliente el correo con sus artículos, total y guía">' +
                (p.correoEnviado ? 'Reenviar correo' : 'Enviar correo') + '</button>'
            );
        }
        if (p.estado === 'pagado' || p.estado === 'enviado' || env.numeroGuia) {
            acciones.push(
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-ship="' +
                esc(p.folio) + '" title="' +
                (env.etiquetaUrl
                    ? 'Vuelve a pedir la etiqueta PDF a Skydropx'
                    : 'Genera o actualiza la guía en Skydropx') +
                '">' + (env.etiquetaUrl ? 'Refrescar etiqueta' : 'Actualizar guía') + '</button>'
            );
        }
        if (!acciones.length) {
            return '<span class="admin-muted-text">—</span>';
        }
        return '<div class="admin-po-actions">' + acciones.join('') + '</div>';
    }

    function filaHtml(p) {
        var env = p.envio || {};
        var items = (p.items || []).map(itemHtml).join('');
        var refs = (p.items || []).map(function (it) {
            return '<div class="admin-po-ref-row">' + esc(it.ref || '—') + '</div>';
        }).join('');
        var folio = String(p.folio || '');
        var elegido = !!(state.editando && state.seleccion[folio]);
        var check = '';
        if (state.editando) {
            var puede = sePuedeBorrar(p);
            var titulo = puede
                ? 'Seleccionar para borrar'
                : 'Los pedidos pagados, enviados o entregados no se pueden borrar';
            check = td(
                'Elegir',
                '<input type="checkbox" data-select="' + esc(folio) + '"' +
                (elegido ? ' checked' : '') +
                (puede ? '' : ' disabled') +
                ' aria-label="' + esc(titulo) + '" title="' + esc(titulo) + '">',
                'admin-po-select-cell'
            );
        }
        return '<tr' + (elegido ? ' class="admin-po-row-selected"' : '') + '>' +
            check +
            td(
                'Folio',
                '<div class="admin-po-folio"><strong>' + esc(p.folio) + '</strong></div>' +
                '<div class="admin-muted-text">' + fmtFecha(p.createdAt) + '</div>',
                'admin-po-folio-cell'
            ) +
            td('Cliente', esc(p.clienteNombre || '—') +
                '<div class="admin-muted-text">' + esc(p.clienteEmail || '') + '</div>' +
                '<div class="admin-muted-text">Tel: ' + esc(p.clienteTelefono || '—') + '</div>' +
                '<div class="admin-muted-text">' + esc(p.destino || '') + '</div>',
                'admin-po-cliente-cell') +
            td('Artículos', items || '—', 'admin-po-items-cell') +
            td('#REF', '<span class="admin-po-refs">' + (refs || '—') + '</span>', 'admin-po-ref-cell') +
            td('Total', money(p.totalCentavos), 'admin-po-total-cell') +
            td('Pedido', tagEstado(p.estado) +
                '<div class="admin-muted-text">MP: ' + esc(p.mpStatus || '—') + '</div>' +
                (estaPagado(p)
                    ? '<div class="admin-muted-text">' + (p.ventaRegistrada ? 'Venta registrada' : 'Venta sin registrar') + '</div>' +
                      '<div class="admin-muted-text">' + (p.correoEnviado ? 'Correo enviado' : 'Correo sin enviar') + '</div>'
                    : '')) +
            td('Envío', tagEstado(env.estado || 'sin envío') +
                '<div class="admin-muted-text">' + esc(env.numeroGuia || 'Sin guía') + '</div>' +
                (env.errorMensaje
                    ? '<div class="admin-muted-text" title="' + esc(String(env.errorMensaje).slice(0, 300)) + '">Error envío</div>'
                    : '')) +
            td('Acciones', accionesHtml(p), 'admin-actions-cell') +
            '</tr>';
    }

    function bindFiltros(root) {
        var filtro = root.querySelector('#poFiltro');
        if (filtro) {
            filtro.addEventListener('input', function () {
                state.filtro = filtro.value || '';
                render();
                var f2 = state.root && state.root.querySelector('#poFiltro');
                if (f2) {
                    f2.focus();
                    try { f2.setSelectionRange(f2.value.length, f2.value.length); } catch (e) { /* ignore */ }
                }
            });
        }
        var desde = root.querySelector('#poDesde');
        var hasta = root.querySelector('#poHasta');
        if (desde) {
            desde.addEventListener('change', function () {
                state.desde = desde.value || '';
                render();
            });
        }
        if (hasta) {
            hasta.addEventListener('change', function () {
                state.hasta = hasta.value || '';
                render();
            });
        }
        root.querySelectorAll('[data-estado]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                state.estado = btn.getAttribute('data-estado') || 'todos';
                render();
            });
        });
        var limpia = root.querySelector('#poClearDates');
        if (limpia) {
            limpia.addEventListener('click', function () {
                state.desde = '';
                state.hasta = '';
                render();
            });
        }
    }

    function confirmDialog(opts) {
        var dlg = dialog();
        if (dlg && typeof dlg.confirm === 'function') {
            return dlg.confirm(opts);
        }
        return Promise.resolve(window.confirm((opts && opts.message) || '¿Confirmar?'));
    }

    function alertDialog(opts) {
        var dlg = dialog();
        if (dlg && typeof dlg.alert === 'function') {
            return dlg.alert(opts);
        }
        window.alert((opts && opts.message) || '');
        return Promise.resolve();
    }

    function render() {
        var root = state.root;
        if (!root) return;
        var rows = pedidosFiltrados();
        root.innerHTML =
            '<div class="admin-po-filters">' +
            '<input type="search" id="poFiltro" class="admin-input admin-po-search" placeholder="Buscar folio, cliente, guía, ref…" value="' +
            esc(state.filtro) + '">' +
            '<div class="admin-po-dates">' +
            '<label class="admin-po-date">Desde <input type="date" id="poDesde" value="' + esc(state.desde) + '"></label>' +
            '<label class="admin-po-date">Hasta <input type="date" id="poHasta" value="' + esc(state.hasta) + '"></label>' +
            '</div>' +
            '<div class="admin-po-filter-actions">' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" id="poClearDates">Quitar fechas</button>' +
            '<button type="button" class="admin-btn admin-btn-sm" id="poRefresh"' +
            (state.loading ? ' disabled' : '') + '>' +
            (state.loading ? 'Cargando…' : 'Actualizar') + '</button>' +
            '</div></div>' +
            '<div class="admin-po-chips">' +
            chip('todos', 'Todos') +
            chip('pendiente_pago', 'Pendiente pago') +
            chip('pagado', 'Pagado') +
            chip('enviado', 'Enviado') +
            chip('cancelado', 'Cancelado') +
            '<span class="admin-po-edit-tools">' +
            '<button type="button" class="admin-po-chip admin-po-edit' +
            (state.editando ? ' is-active' : '') + '" id="poEdit" aria-pressed="' +
            (state.editando ? 'true' : 'false') + '"' +
            (state.borrando ? ' disabled' : '') + '>Editar</button>' +
            (state.editando
                ? '<button type="button" class="admin-btn admin-btn-danger admin-btn-sm admin-po-borrar" id="poBorrar"' +
                  (state.borrando ? ' disabled' : '') + '>Borrar</button>'
                : '') +
            '</span></div>' +
            (state.err ? '<p class="admin-msg admin-msg-error">' + esc(state.err) + '</p>' : '') +
            (state.msg ? '<p class="admin-msg">' + esc(state.msg) + '</p>' : '') +
            '<p class="admin-muted-text admin-po-count">' + rows.length + ' de ' + state.pedidos.length + ' pedidos</p>' +
            '<div class="admin-table-wrap admin-po-table-wrap">' +
            '<table class="admin-table admin-table-compact admin-po-table">' +
            '<thead><tr>' +
            (state.editando ? '<th class="admin-po-select-head"></th>' : '') +
            '<th>Folio</th><th>Cliente</th><th>Artículos</th><th>#REF</th><th>Total</th><th>Pedido</th><th>Envío</th><th>Acciones</th>' +
            '</tr></thead><tbody>' +
            (rows.length
                ? rows.map(filaHtml).join('')
                : '<tr><td data-label="" colspan="' + (state.editando ? '9' : '8') + '">Sin resultados</td></tr>') +
            '</tbody></table></div>';

        bindFiltros(root);
        var btn = root.querySelector('#poRefresh');
        if (btn) btn.addEventListener('click', function () { cargar(); });

        root.querySelectorAll('[data-ship]').forEach(function (b) {
            b.addEventListener('click', function () {
                var folio = b.getAttribute('data-ship');
                b.disabled = true;
                setMsg('Actualizando guía ' + folio + '…');
                render();
                backend().callAdminApi('retryPedidoOnlineShipment', { folio: folio }).then(function (res) {
                    if (!res || res.ok === false) throw new Error((res && res.error) || 'No se pudo actualizar la guía');
                    var label = res.shipment && (res.shipment.labelUrl || (res.shipment.body && res.shipment.body.labelUrl));
                    setMsg(label ? ('Etiqueta lista: ' + folio) : ('Guía actualizada: ' + folio));
                    return cargar();
                }).catch(function (err) {
                    setMsg((err && err.message) || String(err), true);
                    render();
                });
            });
        });

        root.querySelectorAll('[data-confirm]').forEach(function (b) {
            b.addEventListener('click', function () {
                var folio = b.getAttribute('data-confirm');
                confirmDialog({
                    title: 'Confirmar pago',
                    message: '¿Consultar Mercado Pago y confirmar el pago de ' + folio + '?',
                    confirmText: 'Confirmar pago',
                    cancelText: 'Cancelar',
                    variant: 'warn',
                    confirmSuccess: true
                }).then(function (ok) {
                    if (!ok) return;
                    b.disabled = true;
                    setMsg('Confirmando ' + folio + '…');
                    render();
                    var p = backend().callAdminApi('confirmPedidoOnline', { folio: folio });
                    var busy = dialog() && dialog().mientras ? dialog().mientras(p, 'Confirmando pago…') : p;
                    return busy.then(function (res) {
                        if (!res || res.ok === false) throw new Error((res && res.error) || 'No se pudo confirmar');
                        setMsg('Pago confirmado: ' + folio);
                        return cargar();
                    }).catch(function (err) {
                        setMsg((err && err.message) || String(err), true);
                        render();
                        return alertDialog({
                            title: 'No se pudo confirmar',
                            message: (err && err.message) || String(err)
                        });
                    });
                });
            });
        });

        root.querySelectorAll('[data-correo]').forEach(function (b) {
            b.addEventListener('click', function () {
                var folio = b.getAttribute('data-correo');
                var pedido = state.pedidos.find(function (x) { return x.folio === folio; }) || {};
                confirmDialog({
                    title: pedido.correoEnviado ? 'Reenviar correo' : 'Enviar correo',
                    message: '¿Seguro que quieres ' + (pedido.correoEnviado ? 'reenviar' : 'enviar') +
                        ' el correo del pedido ' + folio + ' a ' + (pedido.clienteEmail || 'el cliente') + '?',
                    confirmText: 'Enviar',
                    cancelText: 'Cancelar',
                    variant: 'warn',
                    confirmSuccess: true
                }).then(function (ok) {
                    if (!ok) return;
                    b.disabled = true;
                    setMsg('Enviando correo ' + folio + '…');
                    render();
                    var p = backend().callAdminApi('enviarCorreoPedidoOnline', { folio: folio, force: true });
                    var busy = dialog() && dialog().mientras ? dialog().mientras(p, 'Enviando correo…') : p;
                    return busy.then(function (res) {
                        if (!res || res.ok === false) throw new Error((res && res.error) || 'No se pudo enviar el correo');
                        setMsg('Correo enviado a ' + (res.email || pedido.clienteEmail || 'el cliente') + ' (' + folio + ').');
                        return cargar(true);
                    }).catch(function (err) {
                        setMsg((err && err.message) || String(err), true);
                        render();
                        return alertDialog({
                            title: 'No se pudo enviar el correo',
                            message: (err && err.message) || String(err)
                        });
                    });
                });
            });
        });

        root.querySelectorAll('[data-venta]').forEach(function (b) {
            b.addEventListener('click', function () {
                var folio = b.getAttribute('data-venta');
                var rehacer = b.getAttribute('data-rehacer') === '1';
                var pedido = state.pedidos.find(function (x) { return x.folio === folio; }) || {};
                var nArt = (pedido.items || []).reduce(function (s, it) { return s + (Number(it.cantidad) || 0); }, 0);
                confirmDialog({
                    title: rehacer ? 'Rehacer venta' : 'Registrar venta',
                    message: rehacer
                        ? '¿Seguro que quieres rehacer la venta del pedido ' + folio + '? Se borrarán sus líneas actuales en Ventas ' +
                          'y se crearán de nuevo con cada artículo −4.06% (comisión Mercado Pago). No toca el stock.'
                        : '¿Seguro que quieres registrar la venta del pedido ' + folio +
                          (nArt ? ' (' + nArt + ' artículo(s), ' + money(pedido.totalCentavos) + ')' : '') +
                          '? Cada artículo se registra con −4.06% (comisión Mercado Pago). El cliente aparecerá en Clientes. No vuelve a bajar el stock.',
                    confirmText: rehacer ? 'Sí, rehacer' : 'Sí, registrar',
                    cancelText: 'Cancelar',
                    variant: 'warn',
                    confirmSuccess: true
                }).then(function (ok) {
                    if (!ok) return;
                    b.disabled = true;
                    setMsg('Registrando venta ' + folio + '…');
                    render();
                    var p = backend().callAdminApi('registrarVentaPedidoOnline', { folio: folio, rehacer: rehacer });
                    var busy = dialog() && dialog().mientras ? dialog().mientras(p, 'Registrando venta…') : p;
                    return busy.then(function (res) {
                        if (!res || res.ok === false) throw new Error((res && res.error) || 'No se pudo registrar la venta');
                        setMsg(res.already
                            ? ('La venta de ' + folio + ' ya estaba registrada.')
                            : rehacer
                            ? ('Venta rehecha: ' + folio + ' (' + (res.ventas || 0) + ' artículo(s) con −4.06%).')
                            : ('Venta registrada: ' + folio + ' (' + (res.ventas || 0) + ' artículo(s)). El cliente ya aparece en Clientes.'));
                        if (state.opts && typeof state.opts.onVentaRegistrada === 'function') {
                            try { state.opts.onVentaRegistrada(res); } catch (e) { /* ignore */ }
                        }
                        return cargar(true);
                    }).catch(function (err) {
                        setMsg((err && err.message) || String(err), true);
                        render();
                        return alertDialog({
                            title: 'No se pudo registrar la venta',
                            message: (err && err.message) || String(err)
                        });
                    });
                });
            });
        });

        var editBtn = root.querySelector('#poEdit');
        if (editBtn) {
            editBtn.addEventListener('click', function () {
                if (state.borrando) return;
                state.editando = !state.editando;
                if (!state.editando) state.seleccion = {};
                render();
            });
        }
        var borrarBtn = root.querySelector('#poBorrar');
        if (borrarBtn) borrarBtn.addEventListener('click', borrarSeleccion);

        root.querySelectorAll('[data-select]').forEach(function (input) {
            input.addEventListener('change', function () {
                var folio = input.getAttribute('data-select') || '';
                if (!folio || input.disabled) return;
                if (input.checked) state.seleccion[folio] = true;
                else delete state.seleccion[folio];
                var tr = input.closest('tr');
                if (tr) tr.classList.toggle('admin-po-row-selected', !!input.checked);
            });
        });
    }

    function borrarSeleccion() {
        if (state.borrando) return;
        var folios = Object.keys(state.seleccion).filter(function (folio) {
            return state.seleccion[folio];
        });
        if (!folios.length) {
            alertDialog({
                title: 'Nada seleccionado',
                message: 'Marca los pedidos que quieres borrar.'
            });
            return;
        }
        var detalle = folios.length === 1
            ? folios[0]
            : (folios.length + ' pedidos (' + folios.join(', ') + ')');
        confirmDialog({
            title: 'Borrar pedidos',
            message: '¿Seguro que quieres borrar ' + detalle + '? Esta acción no se puede deshacer.',
            confirmText: 'Sí, borrar',
            cancelText: 'No',
            variant: 'danger'
        }).then(function (ok) {
            if (!ok) return;
            state.borrando = true;
            setMsg('Eliminando ' + folios.length + ' pedido(s)…');
            render();
            var okN = 0;
            var fallos = [];
            var cadena = Promise.resolve();
            folios.forEach(function (folio) {
                cadena = cadena.then(function () {
                    return backend().callAdminApi('deletePedidoOnline', { folio: folio }).then(function (res) {
                        if (!res || res.ok === false) {
                            throw new Error((res && res.error) || 'No se pudo borrar');
                        }
                        okN += 1;
                        delete state.seleccion[folio];
                    }).catch(function (err) {
                        fallos.push(folio + ': ' + ((err && err.message) || String(err)));
                    });
                });
            });
            var busy = dialog() && dialog().mientras
                ? dialog().mientras(cadena, 'Eliminando pedidos…')
                : cadena;
            return busy.then(function () {
                state.borrando = false;
                if (!fallos.length) {
                    state.editando = false;
                    state.seleccion = {};
                    setMsg('');
                } else {
                    setMsg(
                        'No se pudieron borrar: ' + fallos.join(' · '),
                        true
                    );
                }
                return cargar(!!fallos.length);
            });
        });
    }

    function mount(el, opts) {
        state.root = el;
        state.opts = opts || {};
        state.filtro = '';
        state.estado = 'todos';
        state.desde = '';
        state.hasta = '';
        state.editando = false;
        state.seleccion = {};
        state.borrando = false;
        cargar();
    }

    global.ObebeAdminPedidosOnline = { mount: mount };
})(typeof window !== 'undefined' ? window : globalThis);
