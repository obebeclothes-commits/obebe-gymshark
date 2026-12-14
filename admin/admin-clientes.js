(function (global) {
    'use strict';

    var clientesCache = [];
    var opts = {};
    var clienteAbiertoId = null;

    function esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/"/g, '&quot;');
    }

    function linkHtml(url) {
        var u = String(url || '').trim();
        if (!u) return '—';
        var href = u;
        if (href.indexOf('http://') !== 0 && href.indexOf('https://') !== 0) {
            href = 'https://' + href.replace(/^\/+/, '');
        }
        return '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(u.length > 42 ? u.slice(0, 40) + '…' : u) + '</a>';
    }

    function totalVendido(lista) {
        var t = 0;
        (lista || []).forEach(function (c) { t += c.gasto || 0; });
        return t;
    }

    function totalArticulosVendidos(lista) {
        var t = 0;
        (lista || []).forEach(function (c) { t += c.articulos || 0; });
        return t;
    }

    function tablaClientes(lista) {
        if (!lista.length) {
            return '<p class="admin-muted-text" style="padding:1rem">No hay clientes con compras registradas.</p>';
        }
        var rows = lista.map(function (c) {
            return '<tr data-cliente-id="' + esc(c.id) + '">' +
                '<td><strong>#' + c.ranking + '</strong></td>' +
                '<td><button type="button" class="admin-cli-nombre" data-cliente-id="' +
                esc(c.id) + '">' + esc(c.nombre) + '</button></td>' +
                '<td>' + esc(c.telefono || '—') + '</td>' +
                '<td>' + linkHtml(c.link) + '</td>' +
                '<td>' + esc(c.redPrincipal) + '</td>' +
                '<td>' + c.articulos + '</td>' +
                '<td>' + ObebeAdminData.formatoMoney(c.gasto) + '</td>' +
                '<td>' + esc(c.tipoPrincipal) + '</td>' +
                '<td>' + esc(ObebeAdminData.formatoFecha(c.ultimaCompraIso, c.ultimaCompraRaw)) + '</td>' +
                '<td class="admin-vr-acciones">' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm admin-cli-edit" data-cliente-id="' +
                esc(c.id) + '">Editar</button></td></tr>';
        }).join('');
        return '<div class="admin-table-wrap admin-table-wrap--sticky-cliente"><table class="admin-table admin-table-clientes"><thead><tr>' +
            '<th>#</th><th>Cliente</th><th>Teléfono</th><th>Link</th><th>Red</th>' +
            '<th>Artículos</th><th>Total</th><th>Tipo favorito</th><th>Última compra</th><th></th>' +
            '</tr></thead><tbody>' + rows + '</tbody></table></div>';
    }

    function ensureModal() {
        var root = document.getElementById('adminClienteModalRoot');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'adminClienteModalRoot';
        root.className = 'admin-vr-modal-root admin-hidden';
        root.innerHTML =
            '<div class="admin-vr-modal-backdrop" data-cli-dismiss="1"></div>' +
            '<div class="admin-vr-modal" role="dialog" aria-modal="true">' +
            '<div class="admin-vr-modal-head"><h3>Editar cliente</h3>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-vr-modal-close" data-cli-dismiss="1">×</button></div>' +
            '<form id="adminClienteModalForm" class="admin-vr-modal-body">' +
            '<div class="admin-field"><label for="adminCliNombre">Nombre</label>' +
            '<input id="adminCliNombre" type="text" autocomplete="off" required></div>' +
            '<div class="admin-field-row">' +
            '<div class="admin-field"><label for="adminCliTel">Teléfono</label><input id="adminCliTel" type="text" autocomplete="off"></div>' +
            '<div class="admin-field"><label for="adminCliRed">Red social</label><div id="adminCliRedSlot"></div></div>' +
            '</div>' +
            '<div class="admin-field"><label for="adminCliLink">Link</label><input id="adminCliLink" type="text" autocomplete="off"></div>' +
            '<p id="adminCliModalError" class="admin-vr-modal-error" role="alert"></p>' +
            '<div class="admin-vr-modal-actions">' +
            '<button type="button" class="admin-btn admin-btn-danger" data-cli-dismiss="1">Cancelar</button>' +
            '<button type="submit" class="admin-btn admin-btn-success admin-vr-modal-save">Guardar</button></div></form></div>';
        document.body.appendChild(root);
        root.querySelectorAll('[data-cli-dismiss]').forEach(function (el) {
            el.addEventListener('click', function () { cerrarModal(); });
        });
        document.getElementById('adminClienteModalForm').addEventListener('submit', onSubmitModal);
        return root;
    }

    var editId = null;

    function leerRedCliente() {
        var slot = document.getElementById('adminCliRedSlot');
        if (!slot) return '';
        var txt = document.getElementById('adminCliRedTxt');
        if (txt) return txt.value.trim();
        var ui = window.ObebeAdminCamposUi;
        return ui ? ui.leerRedSocial(slot.querySelector('.adm-cli-red-sel'), slot.querySelector('.adm-cli-red-otro')) : '';
    }

    function cerrarModal() {
        editId = null;
        var root = document.getElementById('adminClienteModalRoot');
        if (root) {
            root.classList.add('admin-hidden');
            document.body.classList.remove('admin-vr-modal-open');
        }
    }

    function abrirModal(cliente) {
        ensureModal();
        editId = cliente.id;
        document.getElementById('adminCliNombre').value = cliente.nombre || '';
        document.getElementById('adminCliTel').value = cliente.telefono || '';
        document.getElementById('adminCliLink').value = cliente.link || '';
        var ui = window.ObebeAdminCamposUi;
        var slotRed = document.getElementById('adminCliRedSlot');
        if (ui) {
            slotRed.innerHTML = ui.htmlRedSocialField('adm-cli-red-sel', 'adm-cli-red-otro', cliente.redPrincipal || '');
            ui.bindSelectOtros(slotRed);
        } else {
            slotRed.innerHTML = '<input id="adminCliRedTxt" type="text" value="' + String(cliente.redPrincipal || '').replace(/"/g, '&quot;') + '">';
        }
        document.getElementById('adminCliModalError').textContent = '';
        var root = document.getElementById('adminClienteModalRoot');
        root.classList.remove('admin-hidden');
        document.body.classList.add('admin-vr-modal-open');
        document.getElementById('adminCliNombre').focus();
    }

    function guardarDesdeModal() {
        if (!editId) return;
        var err = document.getElementById('adminCliModalError');
        err.textContent = '';
        var campos = {
            nombre: document.getElementById('adminCliNombre').value.trim(),
            telefono: document.getElementById('adminCliTel').value.trim(),
            link: document.getElementById('adminCliLink').value.trim(),
            redPrincipal: leerRedCliente()
        };
        var guardarP = opts.persistirCliente
            ? Promise.resolve(opts.persistirCliente(editId, campos))
            : ObebeAdminData.actualizarContactoCliente(editId, campos);
        Promise.resolve(guardarP).then(function (res) {
            if (!res || !res.ok) {
                err.textContent = (res && res.error) || 'No se pudo guardar.';
                return;
            }
            cerrarModal();
            if (opts.refrescarClientes) {
                clientesCache = opts.refrescarClientes() || clientesCache;
            } else {
                clientesCache = ObebeAdminData.calcularPerfilesClientes(ObebeAdminData.getEstado().ventas);
            }
            if (opts.onChanged) opts.onChanged();
            pintarKpis(clientesCache);
            pintarTabla((document.getElementById('adminSearchClientes') || {}).value || '');
        }).catch(function (e) {
            err.textContent = e.message || String(e);
        });
    }

    function onSubmitModal(ev) {
        ev.preventDefault();
        if (!editId) return;
        var nombre = document.getElementById('adminCliNombre').value.trim();
        if (!nombre) {
            document.getElementById('adminCliModalError').textContent = 'Indica el nombre del cliente.';
            return;
        }
        var dialog = global.ObebeAdminDialog;
        if (!dialog || !dialog.confirm) {
            guardarDesdeModal();
            return;
        }
        dialog.confirm({
            title: '¿Guardar cambios?',
            message: 'Se actualizarán todas las ventas donde aparezca este cliente (nombre y datos de contacto).',
            confirmText: 'Sí, guardar',
            cancelText: 'Cancelar',
            variant: 'warn'
        }).then(function (ok) {
            if (ok) guardarDesdeModal();
        });
    }

    function pintarKpis(lista) {
        var el = document.getElementById('adminClientesKpi');
        if (!el) return;
        var top = lista[0];
        var total = totalVendido(lista);
        var piezas = totalArticulosVendidos(lista);
        el.innerHTML =
            '<div class="admin-kpi"><div class="label">Cliente top</div><div class="value">' +
            (top ? esc(top.nombre) : '—') + '</div>' +
            '<div class="hint">' + (top ? ObebeAdminData.formatoMoney(top.gasto) : '') + '</div></div>' +
            '<div class="admin-kpi"><div class="label">Total vendido</div><div class="value">' +
            ObebeAdminData.formatoMoney(total) + '</div>' +
            '<div class="hint">' + lista.length + ' clientes</div></div>' +
            '<div class="admin-kpi"><div class="label">Artículos</div><div class="value">' +
            piezas + '</div></div>';
    }

    function pintarTabla(q) {
        var f = ObebeAdminData.filtrarClientes(clientesCache, q);
        document.getElementById('adminClientesTable').innerHTML = tablaClientes(f);
    }

    function ordenarVentas(list) {
        return (list || []).slice().sort(function (a, b) {
            var ia = String(a.fechaIso || '');
            var ib = String(b.fechaIso || '');
            if (ia !== ib) return ia > ib ? -1 : 1;
            return (parseInt(b.filaSheet, 10) || 0) - (parseInt(a.filaSheet, 10) || 0);
        });
    }

    function ventasDeCliente(c) {
        if (!c) return [];
        if (typeof opts.ventasDeCliente === 'function') {
            return ordenarVentas(opts.ventasDeCliente(c) || []);
        }
        var estado = ObebeAdminData.getEstado ? ObebeAdminData.getEstado() : {};
        return ordenarVentas((estado.ventas || []).filter(function (v) {
            if (!v) return false;
            var precio = Number(v.precio);
            if (isNaN(precio) || precio < 0) return false;
            return ('nom:' + String(v.cliente || '').trim().toLowerCase()) === c.id;
        }));
    }

    function clientePorId(id) {
        return clientesCache.find(function (x) { return x.id === id; }) || null;
    }

    function refrescarCacheClientes() {
        if (opts.refrescarClientes) {
            clientesCache = opts.refrescarClientes() || clientesCache;
        } else if (ObebeAdminData.getEstado && ObebeAdminData.calcularPerfilesClientes) {
            clientesCache = ObebeAdminData.calcularPerfilesClientes(ObebeAdminData.getEstado().ventas || []);
        }
        if (opts.onChanged) opts.onChanged();
    }

    function mostrarLista() {
        var lista = document.getElementById('adminClientesLista');
        var detalle = document.getElementById('adminClientesDetalle');
        var kpis = document.getElementById('adminClientesKpi');
        if (lista) lista.classList.remove('admin-hidden');
        if (detalle) detalle.classList.add('admin-hidden');
        if (kpis) kpis.classList.remove('admin-hidden');
    }

    function pintarDetalle(c) {
        var lista = document.getElementById('adminClientesLista');
        var detalle = document.getElementById('adminClientesDetalle');
        var kpis = document.getElementById('adminClientesKpi');
        var nombre = document.getElementById('adminClienteDetalleNombre');
        var meta = document.getElementById('adminClienteDetalleMeta');
        var tabla = document.getElementById('adminClienteVentasTable');
        if (!detalle || !tabla || !c) return;
        if (lista) lista.classList.add('admin-hidden');
        if (kpis) kpis.classList.add('admin-hidden');
        detalle.classList.remove('admin-hidden');
        if (nombre) nombre.textContent = c.nombre || 'Cliente';
        var ventas = ventasDeCliente(c);
        var total = 0;
        ventas.forEach(function (v) { total += Number(v.precio) || 0; });
        if (meta) {
            meta.textContent = ventas.length + (ventas.length === 1 ? ' artículo' : ' artículos') +
                ' · ' + ObebeAdminData.formatoMoney(total);
        }
        if (!global.ObebeAdminVentasRegistro || !ObebeAdminVentasRegistro.renderInto) {
            tabla.innerHTML = '<p class="admin-muted-text" style="padding:1rem">No se pudo cargar la tabla de ventas.</p>';
            return;
        }
        var editable = !opts.ventasSoloLectura &&
            ObebeAdminData.edicionVentasHabilitada && ObebeAdminData.edicionVentasHabilitada();
        ObebeAdminVentasRegistro.renderInto(tabla, ventas, {
            editable: editable,
            seleccionAlEditar: true,
            editarEnBuscador: true,
            barraSlotId: 'adminCliBarraSlot',
            editarALaIzquierda: true,
            limite: 500,
            resetSeleccion: true,
            getVentas: function () {
                return ventasDeCliente(clientePorId(clienteAbiertoId));
            },
            onChanged: function (res) {
                refrescarCacheClientes();
                pintarKpis(clientesCache);
                pintarTabla((document.getElementById('adminSearchClientes') || {}).value || '');
                if (res && res.resync) return;
                var actual = clientePorId(clienteAbiertoId);
                if (!actual) {
                    clienteAbiertoId = null;
                    mostrarLista();
                    return;
                }
                pintarDetalle(actual);
            }
        });
    }

    function mount(container, clientes, options) {
        opts = options || {};
        clientesCache = clientes || [];
        clienteAbiertoId = null;

        container.innerHTML =
            '<div class="admin-kpi-grid" id="adminClientesKpi"></div>' +
            '<div id="adminClientesLista">' +
            '<div class="admin-panel"><div class="admin-panel-head"><h3>Ranking de clientes</h3>' +
            '<input type="search" class="admin-search" id="adminSearchClientes" placeholder="Buscar nombre, teléfono, red…"></div>' +
            '<div id="adminClientesTable"></div></div></div>' +
            '<div id="adminClientesDetalle" class="admin-hidden">' +
            '<div class="admin-panel"><div class="admin-panel-head admin-panel-head--ventas-reg admin-cli-detalle-head">' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm admin-cli-volver">Volver</button>' +
            '<h3 id="adminClienteDetalleNombre">Cliente</h3></div>' +
            '<div class="admin-cli-detalle-meta-row"><p id="adminClienteDetalleMeta" class="admin-cli-detalle-meta"></p>' +
            '<div class="admin-cli-detalle-acciones"><button type="button" class="admin-btn admin-btn-primary admin-vr-edit-buscador" id="adminVrModoEditar" hidden>Selección multiple</button>' +
            '<span id="adminCliBarraSlot"></span></div></div>' +
            '<div id="adminClienteVentasTable"></div></div></div>';

        pintarKpis(clientesCache);
        pintarTabla('');

        document.getElementById('adminSearchClientes').addEventListener('input', function (ev) {
            pintarTabla(ev.target.value);
        });

        container.addEventListener('click', function (ev) {
            if (ev.target.closest('.admin-cli-volver')) {
                clienteAbiertoId = null;
                mostrarLista();
                return;
            }
            var nombreBtn = ev.target.closest('.admin-cli-nombre');
            if (nombreBtn) {
                clienteAbiertoId = nombreBtn.getAttribute('data-cliente-id');
                var abierto = clientePorId(clienteAbiertoId);
                if (abierto) pintarDetalle(abierto);
                return;
            }
            var btn = ev.target.closest('.admin-cli-edit');
            if (!btn) return;
            var id = btn.getAttribute('data-cliente-id');
            var c = clientePorId(id);
            if (c) abrirModal(c);
        });
    }

    global.ObebeAdminClientes = {
        mount: mount
    };
})(window);
