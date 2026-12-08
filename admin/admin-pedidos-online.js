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
        hasta: ''
    };

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/"/g, '&quot;');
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

    function setMsg(msg, isErr) {
        state.msg = isErr ? '' : (msg || '');
        state.err = isErr ? (msg || '') : '';
    }

    function cargar() {
        state.loading = true;
        setMsg('');
        render();
        return backend().callAdminApi('getPedidosOnline', { limit: 120 }).then(function (res) {
            state.pedidos = (res && res.pedidos) || [];
            state.loading = false;
            setMsg(state.pedidos.length ? '' : 'No hay pedidos online aún.');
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
            var blob = [
                p.folio, p.estado, p.mpStatus, p.clienteNombre, p.clienteEmail,
                p.clienteTelefono, p.destino,
                p.envio && p.envio.numeroGuia
            ].join(' ').toLowerCase();
            return blob.indexOf(q) >= 0;
        });
    }

    function chip(id, label) {
        var on = state.estado === id ? ' is-active' : '';
        return '<button type="button" class="admin-po-chip' + on + '" data-estado="' + esc(id) + '">' +
            esc(label) + '</button>';
    }

    function filaHtml(p) {
        var env = p.envio || {};
        var items = (p.items || []).map(function (it) {
            return esc(it.nombre) + (it.talla ? ' (' + esc(it.talla) + ')' : '') + ' ×' + it.cantidad;
        }).join('<br>');
        var acciones = [];
        if (env.etiquetaUrl) {
            acciones.push(
                '<a class="admin-btn admin-btn-sm admin-po-btn-label" href="' + esc(env.etiquetaUrl) +
                '" target="_blank" rel="noopener">Imprimir etiqueta</a>'
            );
        }
        if (env.numeroGuia) {
            var track = env.rastreoUrl || ('https://www.skydropx.com/tracking/' + encodeURIComponent(env.numeroGuia));
            acciones.push(
                '<a class="admin-btn admin-btn-ghost admin-btn-sm" href="' + esc(track) +
                '" target="_blank" rel="noopener">Rastrear ' + esc(env.numeroGuia) + '</a>'
            );
        }
        if (p.estado === 'pendiente_pago') {
            acciones.push('<button type="button" class="admin-btn admin-btn-sm" data-confirm="' + esc(p.folio) + '">Confirmar pago</button>');
        }
        if (p.estado === 'pagado' || p.estado === 'enviado' || env.numeroGuia) {
            acciones.push(
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-ship="' +
                esc(p.folio) + '">' + (env.etiquetaUrl ? 'Refrescar etiqueta' : 'Actualizar guía') + '</button>'
            );
        }
        return '<tr>' +
            '<td><strong>' + esc(p.folio) + '</strong><div class="admin-muted-text">' + fmtFecha(p.createdAt) + '</div></td>' +
            '<td>' + esc(p.clienteNombre || '—') +
            '<div class="admin-muted-text">' + esc(p.clienteEmail || '') + '</div>' +
            '<div class="admin-muted-text">' + esc(p.destino || '') + '</div></td>' +
            '<td>' + (items || '—') + '</td>' +
            '<td>' + money(p.totalCentavos) + '</td>' +
            '<td>' + tagEstado(p.estado) +
            '<div class="admin-muted-text">MP: ' + esc(p.mpStatus || '—') + '</div></td>' +
            '<td>' + tagEstado(env.estado || 'sin envío') +
            '<div class="admin-muted-text">' + esc(env.numeroGuia || 'Sin guía') + '</div>' +
            (env.errorMensaje ? '<div class="admin-muted-text" title="' + esc(String(env.errorMensaje).slice(0, 300)) + '">Error envío</div>' : '') +
            '</td>' +
            '<td class="admin-actions-cell">' + (acciones.join(' ') || '—') + '</td>' +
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

    function render() {
        var root = state.root;
        if (!root) return;
        var rows = pedidosFiltrados();
        root.innerHTML =
            '<div class="admin-panel-head">' +
            '<div><h2 class="admin-h2">Pedidos online</h2>' +
            '<p class="admin-lead">Tienda obebe.store · Mercado Pago + Skydropx</p></div>' +
            '<div class="admin-toolbar">' +
            '<button type="button" class="admin-btn" id="poRefresh"' + (state.loading ? ' disabled' : '') + '>' +
            (state.loading ? 'Cargando…' : 'Actualizar') + '</button>' +
            '</div></div>' +
            '<div class="admin-po-filters">' +
            '<input type="search" id="poFiltro" class="admin-input" placeholder="Buscar folio, cliente, guía…" value="' + esc(state.filtro) + '">' +
            '<label class="admin-po-date">Desde <input type="date" id="poDesde" value="' + esc(state.desde) + '"></label>' +
            '<label class="admin-po-date">Hasta <input type="date" id="poHasta" value="' + esc(state.hasta) + '"></label>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" id="poClearDates">Quitar fechas</button>' +
            '</div>' +
            '<div class="admin-po-chips">' +
            chip('todos', 'Todos') +
            chip('pendiente_pago', 'Pendiente pago') +
            chip('pagado', 'Pagado') +
            chip('enviado', 'Enviado') +
            chip('cancelado', 'Cancelado') +
            '</div>' +
            (state.err ? '<p class="admin-msg admin-msg-error">' + esc(state.err) + '</p>' : '') +
            (state.msg ? '<p class="admin-msg">' + esc(state.msg) + '</p>' : '') +
            '<p class="admin-muted-text">' + rows.length + ' de ' + state.pedidos.length + ' pedidos</p>' +
            '<div class="admin-table-wrap">' +
            '<table class="admin-table admin-table-compact">' +
            '<thead><tr>' +
            '<th>Folio</th><th>Cliente</th><th>Artículos</th><th>Total</th><th>Pedido</th><th>Envío</th><th>Acciones</th>' +
            '</tr></thead><tbody>' +
            (rows.length ? rows.map(filaHtml).join('') : '<tr><td colspan="7">Sin resultados</td></tr>') +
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
                if (!confirm('¿Confirmar pago de ' + folio + ' contra Mercado Pago?')) return;
                b.disabled = true;
                setMsg('Confirmando ' + folio + '…');
                render();
                backend().callAdminApi('confirmPedidoOnline', { folio: folio }).then(function (res) {
                    if (!res || res.ok === false) throw new Error((res && res.error) || 'No se pudo confirmar');
                    setMsg('Pago confirmado: ' + folio);
                    return cargar();
                }).catch(function (err) {
                    setMsg((err && err.message) || String(err), true);
                    render();
                });
            });
        });
    }

    function mount(el) {
        state.root = el;
        state.filtro = '';
        state.estado = 'todos';
        state.desde = '';
        state.hasta = '';
        cargar();
    }

    global.ObebeAdminPedidosOnline = { mount: mount };
})(typeof window !== 'undefined' ? window : globalThis);
