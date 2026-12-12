(function (global) {
    'use strict';

    var VR_PAGE_SIZE = 100;
    var mountEl = null;
    var opts = {};
    var modalOpen = false;
    var seleccionVentas = {};
    var modoSeleccion = false;
    var repintarTabla = null;

    function esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/"/g, '&quot;');
    }

    function linkCortoVentas(url) {
        var u = String(url || '').trim();
        if (!u) return '—';
        var href = u.indexOf('http') === 0 ? u : 'https://' + u.replace(/^\/+/, '');
        var txt = u.length > 28 ? u.slice(0, 26) + '…' : u;
        return '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(txt) + '</a>';
    }

    function ventaId(v) {
        return v && v.filaSheet ? parseInt(v.filaSheet, 10) : 0;
    }

    function edicionVentasLista() {
        return !!(opts.editable && (opts.edicionMayoreo || ObebeAdminData.edicionVentasHabilitada()));
    }

    function ensureModalRoot() {
        var root = document.getElementById('adminVentaRegistroModal');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'adminVentaRegistroModal';
        root.className = 'admin-vr-modal-root admin-hidden';
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML =
            '<div class="admin-vr-modal-backdrop" data-vr-dismiss="1"></div>' +
            '<div class="admin-vr-modal" role="dialog" aria-modal="true">' +
            '<div class="admin-vr-modal-head">' +
            '<h3 id="adminVrModalTitle">Editar venta</h3>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-vr-modal-close" data-vr-dismiss="1" aria-label="Cerrar">×</button>' +
            '</div>' +
            '<form id="adminVrModalForm" class="admin-vr-modal-body">' +
            '<div class="admin-field-row">' +
            field('vrFecha', 'Fecha', 'text', 'dd/mm/aaaa') +
            field('vrRef', 'Ref', 'text', 'No. de imagen') +
            field('vrNombre', 'Artículo', 'text') +
            field('vrTipo', 'Tipo', 'text') +
            field('vrPrecio', 'Precio', 'text') +
            '</div>' +
            '<div class="admin-field-row">' +
            field('vrTalla', 'Talla', 'text') +
            field('vrColor', 'Color', 'text') +
            field('vrSegmento', 'Cat.', 'text') +
            field('vrCliente', 'Cliente', 'text') +
            '</div>' +
            '<div class="admin-field-row">' +
            field('vrVendedor', 'Vendedor', 'text') +
            field('vrCuenta', 'Quien tiene el dinero', 'text') +
            field('vrRed', 'Red social', 'text') +
            field('vrTel', 'Teléfono', 'text') +
            '</div>' +
            field('vrLink', 'Link', 'text') +
            '<label class="admin-vr-check" id="adminVrStockWrap">' +
            '<input type="checkbox" id="adminVrAjustarStock" checked> ' +
            '<span id="adminVrStockLabel">Ajustar inventario (descontar o devolver 1 unidad si coincide artículo/talla/color)</span>' +
            '</label>' +
            '<p id="adminVrModalError" class="admin-vr-modal-error" role="alert"></p>' +
            '<div class="admin-vr-modal-actions">' +
            '<button type="button" class="admin-btn admin-btn-danger" data-vr-dismiss="1">Cancelar</button>' +
            '<button type="submit" class="admin-btn admin-btn-primary admin-vr-modal-save" id="adminVrModalSave">Guardar</button>' +
            '</div></form></div>';
        document.body.appendChild(root);

        root.querySelectorAll('[data-vr-dismiss]').forEach(function (el) {
            el.addEventListener('click', function (ev) {
                ev.preventDefault();
                intentarCerrarModal();
            });
        });
        document.getElementById('adminVrModalForm').addEventListener('submit', onSubmitModal);
        ['vrNombre', 'vrTalla', 'vrColor'].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.addEventListener('input', sincronizarRefDesdeArticulo);
        });
        var refInput = document.getElementById('vrRef');
        if (refInput) refInput.addEventListener('change', aplicarArticuloDesdeRef);
        document.addEventListener('keydown', function (ev) {
            if (ev.key === 'Escape' && modalOpen) {
                ev.preventDefault();
                intentarCerrarModal();
            }
        });
        return root;
    }

    function field(id, label, type, placeholder) {
        return '<div class="admin-field"><label for="' + id + '">' + esc(label) + '</label>' +
            '<input id="' + id + '" type="' + type + '" autocomplete="off"' +
            (placeholder ? ' placeholder="' + esc(placeholder) + '"' : '') + '></div>';
    }

    var modalMode = 'edit';
    var modalVentaId = 0;
    var modalSnapshot = '';

    function openModal(mode, venta) {
        ensureModalRoot();
        modalMode = mode;
        modalVentaId = venta ? ventaId(venta) : 0;
        modalOpen = true;
        var root = document.getElementById('adminVentaRegistroModal');
        var title = document.getElementById('adminVrModalTitle');
        var stockWrap = document.getElementById('adminVrStockWrap');
        var err = document.getElementById('adminVrModalError');
        if (err) err.textContent = '';
        title.textContent = mode === 'create' ? 'Agregar línea de venta' : 'Editar venta';
        if (stockWrap) {
            stockWrap.classList.toggle('admin-hidden', mode === 'edit');
        }
        var c = venta ? ObebeAdminData.ventaCamposDesdeObj(venta) : {
            fechaRaw: '', nombre: '', tipo: '', precio: 0, talla: '', color: '', segmento: '',
            cliente: '', vendedor: '', cuenta: '', redSocial: '', link: '', telefono: ''
        };
        if (mode === 'create' && !c.fechaRaw) {
            var d0 = new Date();
            c.fechaRaw = ('0' + d0.getDate()).slice(-2) + '/' + ('0' + (d0.getMonth() + 1)).slice(-2) + '/' + d0.getFullYear();
        }
        setVal('vrFecha', c.fechaRaw);
        setVal('vrNombre', c.nombre);
        setVal('vrRef', venta ? (ObebeAdminData.refParaArticulo(venta) || '') : '');
        setVal('vrTipo', c.tipo);
        setVal('vrPrecio', c.precio);
        setVal('vrTalla', c.talla);
        setVal('vrColor', c.color);
        setVal('vrSegmento', c.segmento);
        setVal('vrCliente', c.cliente);
        setVal('vrVendedor', c.vendedor);
        setVal('vrCuenta', c.cuenta);
        setVal('vrRed', c.redSocial);
        setVal('vrLink', c.link);
        setVal('vrTel', c.telefono);
        var chk = document.getElementById('adminVrAjustarStock');
        if (chk) chk.checked = mode === 'create';
        root.classList.remove('admin-hidden');
        root.setAttribute('aria-hidden', 'false');
        document.body.classList.add('admin-vr-modal-open');
        modalSnapshot = snapshotModalCampos();
        document.getElementById('vrNombre').focus();
    }

    function snapshotModalCampos() {
        var snap = leerCamposModal();
        if (modalMode === 'create') {
            var chk = document.getElementById('adminVrAjustarStock');
            snap._ajustarStock = chk ? !!chk.checked : false;
        }
        return JSON.stringify(snap);
    }

    function modalTieneCambios() {
        if (!modalOpen) return false;
        return modalSnapshot !== snapshotModalCampos();
    }

    function cerrarModalForzado() {
        modalOpen = false;
        modalSnapshot = '';
        var root = document.getElementById('adminVentaRegistroModal');
        if (!root) return;
        root.classList.add('admin-hidden');
        root.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('admin-vr-modal-open');
    }

    function intentarCerrarModal() {
        if (!modalOpen) return;
        if (!modalTieneCambios()) {
            cerrarModalForzado();
            return;
        }
        ObebeAdminDialog.confirm({
            title: '¿Guardar cambios?',
            message: 'Modificaste datos de la venta. ¿Quieres guardarlos antes de salir?',
            confirmText: 'Guardar',
            cancelText: 'Salir sin guardar',
            variant: 'warn'
        }).then(function (guardar) {
            if (guardar) {
                document.getElementById('adminVrModalForm').requestSubmit();
            } else {
                cerrarModalForzado();
            }
        });
    }

    function setVal(id, v) {
        var el = document.getElementById(id);
        if (el) el.value = v == null ? '' : String(v);
    }

    function getVal(id) {
        var el = document.getElementById(id);
        return el ? el.value : '';
    }


    function sincronizarRefDesdeArticulo() {
        if (document.activeElement && document.activeElement.id === 'vrRef') return;
        var ref = ObebeAdminData.refParaArticulo({
            nombre: getVal('vrNombre'),
            talla: getVal('vrTalla'),
            color: getVal('vrColor')
        });
        setVal('vrRef', ref || '');
    }

    function aplicarArticuloDesdeRef() {
        var filas = ObebeAdminData.filasPorRef(getVal('vrRef'));
        if (!filas.length) return;
        var nombres = {};
        filas.forEach(function (f) { if (f.nombre) nombres[f.nombre] = true; });
        var keys = Object.keys(nombres);
        if (keys.length === 1) setVal('vrNombre', keys[0]);
        if (filas.length !== 1) return;
        var f = filas[0];
        setVal('vrNombre', f.nombre || '');
        setVal('vrTalla', f.talla || '');
        setVal('vrColor', f.color || '');
        setVal('vrTipo', f.tipo || '');
        setVal('vrPrecio', f.precio != null ? f.precio : '');
        setVal('vrSegmento', f.segmento || '');
    }

    function leerCamposModal() {
        var link = getVal('vrLink').trim();
        var ref = parseInt(getVal('vrRef'), 10) || 0;
        if (ObebeAdminData && ObebeAdminData.linkConMetaRef) {
            link = ObebeAdminData.linkConMetaRef(link, ref);
        }
        return {
            fechaRaw: getVal('vrFecha').trim(),
            nombre: getVal('vrNombre').trim(),
            tipo: getVal('vrTipo').trim(),
            precio: getVal('vrPrecio').trim(),
            talla: getVal('vrTalla').trim(),
            color: getVal('vrColor').trim(),
            segmento: getVal('vrSegmento').trim(),
            cliente: getVal('vrCliente').trim(),
            vendedor: getVal('vrVendedor').trim(),
            cuenta: getVal('vrCuenta').trim(),
            redSocial: getVal('vrRed').trim(),
            link: link,
            telefono: getVal('vrTel').trim(),
            ref: ref > 0 ? ref : 0
        };
    }

    function onSubmitModal(ev) {
        ev.preventDefault();
        var err = document.getElementById('adminVrModalError');
        var btn = document.getElementById('adminVrModalSave');
        var campos = leerCamposModal();
        if (!campos.nombre && !campos.fechaRaw) {
            if (err) err.textContent = 'Indica al menos fecha o artículo.';
            return;
        }
        if (parseFloat(String(campos.precio).replace(',', '.')) < 0) {
            if (err) err.textContent = 'El precio no puede ser negativo.';
            return;
        }
        if (err) err.textContent = '';
        if (btn) btn.disabled = true;
        var ajustar = !!(document.getElementById('adminVrAjustarStock') || {}).checked;
        var prom;
        if (opts.edicionMayoreo) {
            if (modalMode === 'create') {
                prom = Promise.resolve({ ok: false, error: 'Usa Registrar venta para agregar ventas nuevas.' });
            } else {
                var vEdit = findVenta(modalVentaId);
                prom = opts.edicionMayoreo.guardarEdicion(vEdit, campos);
            }
        } else if (modalMode === 'create') {
            prom = ObebeAdminData.crearVentaLineaManual(campos, { ajustarStock: ajustar });
        } else {
            prom = ObebeAdminData.actualizarVentaLinea(modalVentaId, campos);
        }
        prom.then(function (res) {
            if (!res || res.ok === false) {
                throw new Error((res && res.error) || 'No se pudo guardar.');
            }
            cerrarModalForzado();
            if (opts.onChanged) return opts.onChanged(res);
        }).catch(function (e) {
            if (err) err.textContent = e.message || String(e);
        }).finally(function () {
            if (btn) btn.disabled = false;
        });
    }

    function idsSeleccionados() {
        return Object.keys(seleccionVentas).filter(function (k) {
            return seleccionVentas[k];
        }).map(function (k) { return parseInt(k, 10); }).filter(function (n) { return n > 0; });
    }

    function puedeSeleccionar() {
        return !!(opts.seleccionAlEditar && modoSeleccion);
    }

    function esFilaEncabezadoVentas(v) {
        var n = String(v && v.nombre || '').trim().toUpperCase();
        if (n === 'ARTICULO' || n === 'ARTÍCULO' || n === 'NOMBRE') return true;
        var f = String(v && v.fechaRaw || '').trim().toUpperCase();
        if (f === 'FECHA') return true;
        return false;
    }

    function filaVentaSeleccionable(v) {
        var id = ventaId(v);
        if (!id) return false;
        if (esFilaEncabezadoVentas(v)) return false;
        if (opts.edicionMayoreo && !(v && v.mayoreoVentaId)) return false;
        return true;
    }

    function barraSeleccion(editable) {
        if (!editable || !opts.seleccionAlEditar) return '';
        if (!modoSeleccion) {
            if (opts.editarEnBuscador) return '';
            return '<div class="admin-vr-bulk">' +
                '<button type="button" class="admin-btn admin-btn-primary admin-btn-compact" id="adminVrModoEditar">Editar</button></div>';
        }
        var n = idsSeleccionados().length;
        return '<div class="admin-vr-bulk">' +
            '<button type="button" class="admin-btn admin-btn-danger admin-btn-compact" id="adminVrBorrarSel"' +
            (n ? '' : ' disabled') + '>Borrar seleccionadas (' + n + ')</button>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-compact" id="adminVrModoListo">Listo</button></div>';
    }

    function usaPaginacionVentas() {
        return !(opts.limite && opts.limite < VR_PAGE_SIZE);
    }

    function estadoPagina(el) {
        if (!el._vrPage) el._vrPage = { page: 0, clave: null };
        return el._vrPage;
    }

    function clavePaginaVentas() {
        if (!usaPaginacionVentas()) return '';
        return String((document.getElementById('adminSearchVentas') || {}).value || '');
    }

    function packPaginaVentas(ventas) {
        var list = ventas || [];
        var total = list.length;
        if (!usaPaginacionVentas()) {
            var n = opts.limite || VR_PAGE_SIZE;
            return { slice: list.slice(0, n), page: 0, maxPage: 0, total: total, paginar: false };
        }
        var st = mountEl ? estadoPagina(mountEl) : { page: 0 };
        var maxPage = Math.max(0, Math.ceil(total / VR_PAGE_SIZE) - 1);
        var page = Math.max(0, parseInt(st.page, 10) || 0);
        if (page > maxPage) page = maxPage;
        st.page = page;
        var start = page * VR_PAGE_SIZE;
        return {
            slice: list.slice(start, start + VR_PAGE_SIZE),
            page: page,
            maxPage: maxPage,
            total: total,
            paginar: total > VR_PAGE_SIZE
        };
    }

    function htmlPagerVentas(pack) {
        if (!pack || !pack.paginar) return '';
        return '<div class="admin-inv-pager" role="navigation" aria-label="Paginación de ventas">' +
            '<div class="admin-inv-pager-btns">' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-compact" data-vr-page="prev"' +
            (pack.page <= 0 ? ' disabled' : '') + '>Anterior</button>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-compact" data-vr-page="next"' +
            (pack.page >= pack.maxPage ? ' disabled' : '') + '>Siguiente</button>' +
            '</div>' +
            '<span class="admin-muted-text admin-inv-pager-info">página ' + (pack.page + 1) +
            ' de ' + (pack.maxPage + 1) + '</span></div>';
    }

    function tablaHtml(ventas, editable) {
        var pack = packPaginaVentas(ventas);
        var slice = pack.slice;
        var seleccionActiva = editable && puedeSeleccionar();
        var editIzq = !!(editable && opts.editarALaIzquierda && !seleccionActiva);
        var selHead = seleccionActiva ? '<th class="admin-vr-sel-col" aria-hidden="true"></th>' : '';
        var editHead = editIzq ? '<th class="admin-vr-edit-izq" aria-label="Editar"></th>' : '';
        var accHead = editable ? '<th>Opciones</th>' : '';
        var rows = slice.map(function (v) {
            var id = ventaId(v);
            var acc = '';
            var sel = '';
            var puedeSel = filaVentaSeleccionable(v);
            if (editable && id) {
                if (seleccionActiva) {
                    if (puedeSel) {
                        sel = '<td class="admin-vr-sel-col"><input type="checkbox" class="admin-vr-sel" data-id="' + id + '"' +
                            (seleccionVentas[id] ? ' checked' : '') + ' aria-label="Seleccionar venta"></td>';
                    } else {
                        sel = '<td class="admin-vr-sel-col"></td>';
                    }
                    acc = '<td class="admin-vr-acciones">—</td>';
                } else {
                    acc = '<td class="admin-vr-acciones">' +
                        (editIzq ? '' : '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-vr-edit="' + id + '">Editar</button> ') +
                        '<button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-vr-del="' + id + '">Borrar</button>' +
                        '</td>';
                }
            } else if (editable) {
                if (seleccionActiva) sel = '<td></td>';
                acc = '<td>—</td>';
            }
            var marcada = seleccionActiva && id && seleccionVentas[id] ? ' class="admin-vr-row-sel"' : '';
            var editCell = '';
            if (editIzq) {
                editCell = id
                    ? '<td class="admin-vr-edit-izq"><button type="button" class="admin-btn admin-btn-ghost admin-vr-edit-mini" data-vr-edit="' + id + '">Editar</button></td>'
                    : '<td class="admin-vr-edit-izq">—</td>';
            }
            var refV = ObebeAdminData.refParaArticulo(v);
            return '<tr data-venta-id="' + id + '"' + marcada + '>' + editCell + sel +
                '<td>' + esc(ObebeAdminData.formatoFecha(v.fechaIso, v.fechaRaw)) + '</td>' +
                '<td>' + (refV ? esc(String(refV)) : '—') + '</td>' +
                '<td class="admin-venta-col-articulo">' + esc(v.nombre) + '</td><td>' + esc(v.tipo) + '</td>' +
                htmlPrecioVentaCelda(v) +
                '<td>' + esc(v.talla) + '</td><td>' + esc(v.color) + '</td>' +
                '<td>' + esc(v.segmento) + '</td><td>' + esc(v.cliente) + '</td>' +
                '<td>' + esc(v.vendedor) + '</td><td>' + esc(opts.edicionMayoreo ? v.cuenta : ObebeAdminData.etiquetaCuentaVentas(v.cuenta)) + '</td>' +
                '<td>' + esc(v.redSocial) + '</td><td>' + linkCortoVentas(v.linkVisible != null ? v.linkVisible : v.link) + '</td>' +
                '<td>' + esc(v.telefono) + '</td>' + acc + '</tr>';
        }).join('');
        var colSpan = (editable ? (seleccionActiva ? 16 : 15) : 14) + (editIzq ? 1 : 0);
        return barraSeleccion(editable) + htmlPagerVentas(pack) +
            '<div class="admin-table-wrap admin-table-wrap--ventas-reg"><table class="admin-table admin-table-ventas' +
            (editIzq ? ' admin-table-ventas--edit-izq' : '') + '"><thead><tr>' +
            editHead + selHead +
            '<th>Fecha</th><th>Ref</th><th>Artículo</th><th>Tipo</th><th>Precio</th><th>Talla</th><th>Color</th>' +
            '<th>Cat.</th><th>Cliente</th><th>Vendedor</th><th>' + (opts.edicionMayoreo ? 'Método de pago' : 'Quien tiene el dinero') + '</th>' +
            '<th>Red</th><th>Link</th><th>Tel.</th>' + accHead +
            '</tr></thead><tbody>' +
            (rows || '<tr><td colspan="' + colSpan + '">Sin ventas</td></tr>') + '</tbody></table></div>';
    }

    function htmlPrecioVentaCelda(v) {
        var cobradoN = Number(v.precio) || 0;
        var cobrado = ObebeAdminData.formatoMoney(cobradoN);
        var orig = Number(v.precioOriginal) || 0;
        var dif = orig > 0 && Math.abs(orig - cobradoN) >= 0.01;
        if (!dif) return '<td>' + cobrado + '</td>';
        var titulo = opts.edicionMayoreo ? 'Ver precio de referencia' : 'Ver precio original';
        return '<td><button type="button" class="admin-venta-precio-btn" data-precio="' + esc(String(cobradoN)) +
            '" data-orig="' + esc(String(orig)) + '" title="' + esc(titulo) + '">' + cobrado + '</button></td>';
    }

    function findVenta(id) {
        var list = opts.getVentas ? opts.getVentas() : [];
        id = parseInt(id, 10);
        return list.find(function (v) { return ventaId(v) === id; });
    }

    function onTableClick(ev) {
        var pageBtn = ev.target.closest && ev.target.closest('[data-vr-page]');
        if (pageBtn && ev.currentTarget.contains(pageBtn)) {
            if (pageBtn.disabled) return;
            var st = estadoPagina(ev.currentTarget);
            var dir = pageBtn.getAttribute('data-vr-page');
            if (dir === 'prev' && st.page > 0) st.page -= 1;
            else if (dir === 'next') st.page += 1;
            else return;
            if (repintarTabla) repintarTabla();
            var head = ev.currentTarget.querySelector('.admin-table-ventas');
            if (head && head.scrollIntoView) head.scrollIntoView({ block: 'start' });
            return;
        }
        var precioBtn = ev.target.closest('.admin-venta-precio-btn');
        if (precioBtn) {
            ev.preventDefault();
            ev.stopPropagation();
            var origN = parseFloat(precioBtn.getAttribute('data-orig'));
            var cobN = parseFloat(precioBtn.getAttribute('data-precio'));
            var lblOrig = opts.edicionMayoreo ? 'Precio de referencia' : 'Precio original';
            ObebeAdminDialog.alert({
                title: 'Precio de la venta',
                message: lblOrig + ': ' + ObebeAdminData.formatoMoney(origN) +
                    '\nPrecio registrado: ' + ObebeAdminData.formatoMoney(cobN),
                confirmText: 'Entendido'
            });
            return;
        }
        if (!edicionVentasLista()) return;
        var edit = ev.target.closest('[data-vr-edit]');
        if (edit) {
            var v = findVenta(edit.getAttribute('data-vr-edit'));
            if (v) openModal('edit', v);
            return;
        }
        var del = ev.target.closest('[data-vr-del]');
        if (del) {
            var v2 = findVenta(del.getAttribute('data-vr-del'));
            if (!v2) return;
            var nombreLinea = v2.nombre || 'venta';
            var devolverStock = opts.edicionMayoreo
                ? true
                : (ObebeAdminData.ventaDebeDevolverStock
                    ? ObebeAdminData.ventaDebeDevolverStock(v2)
                    : /\[\[stock:\d+:-?\d+\]\]/.test(String(v2.link || '')) ||
                        /\[\[suc:[^\]]+\]\]/.test(String(v2.link || '')));
            var msg = 'Se eliminará la línea: ' + nombreLinea + '.';
            if (devolverStock) {
                msg += (ObebeAdminData.ventaDevuelveASucursal && ObebeAdminData.ventaDevuelveASucursal(v2))
                    ? ' Se devolverá la unidad a la sucursal.'
                    : ' Se devolverá la unidad al inventario.';
            }
            ObebeAdminDialog.confirm({
                title: '¿Borrar venta?',
                message: msg,
                confirmText: 'Borrar',
                cancelText: 'Cancelar'
            }).then(function (ok) {
                if (!ok) return;
                if (opts.edicionMayoreo && opts.edicionMayoreo.eliminarLinea) {
                    return opts.edicionMayoreo.eliminarLinea(v2);
                }
                return ObebeAdminData.eliminarVentaLinea(ventaId(v2), { ajustarStock: devolverStock });
            }).then(function (res) {
                if (!res) return;
                if (res.ok === false) {
                    return ObebeAdminDialog.alert({ message: res.error || 'No se pudo borrar.' });
                }
                if (opts.onChanged) return opts.onChanged(res);
            }).catch(function (e) {
                ObebeAdminDialog.alert({ message: e.message || String(e) });
            });
            return;
        }
        var entrar = ev.target.closest('#adminVrModoEditar');
        if (entrar) {
            modoSeleccion = true;
            seleccionVentas = {};
            if (repintarTabla) repintarTabla();
            return;
        }
        if (modoSeleccion && ev.target.closest('thead')) {
            return;
        }
        var listo = ev.target.closest('#adminVrModoListo');
        if (listo) {
            modoSeleccion = false;
            seleccionVentas = {};
            if (repintarTabla) repintarTabla();
            return;
        }
        var bulk = ev.target.closest('#adminVrBorrarSel');
        if (bulk) {
            var ids = idsSeleccionados();
            if (!ids.length || bulk.disabled) return;
            ObebeAdminDialog.confirm({
                title: '¿Estás seguro?',
                message: 'Se borrarán ' + ids.length + ' venta(s). Solo se devolverá stock en líneas con baja de inventario registrada.',
                confirmText: 'Sí, borrar',
                cancelText: 'Cancelar',
                variant: 'danger'
            }).then(function (ok) {
                if (!ok) return;
                var chain = Promise.resolve();
                var fallo = null;
                ids.forEach(function (id) {
                    chain = chain.then(function () {
                        if (fallo) return;
                        var vDel = findVenta(id);
                        var devolver = opts.edicionMayoreo
                            ? true
                            : (vDel && (ObebeAdminData.ventaDebeDevolverStock
                                ? ObebeAdminData.ventaDebeDevolverStock(vDel)
                                : /\[\[stock:\d+:-?\d+\]\]/.test(String(vDel.link || ''))));
                        var delProm = (opts.edicionMayoreo && opts.edicionMayoreo.eliminarLinea && vDel)
                            ? opts.edicionMayoreo.eliminarLinea(vDel)
                            : ObebeAdminData.eliminarVentaLinea(id, { ajustarStock: !!devolver });
                        return delProm.then(function (res) {
                            if (!res || res.ok === false) {
                                fallo = (res && res.error) || 'No se pudo borrar una venta.';
                                return;
                            }
                            delete seleccionVentas[id];
                        });
                    });
                });
                return chain.then(function () {
                    if (fallo) {
                        return ObebeAdminDialog.alert({ message: fallo });
                    }
                    if (opts.onChanged) return opts.onChanged({ ok: true, borradas: ids.length });
                });
            }).catch(function (e) {
                ObebeAdminDialog.alert({ message: e.message || String(e) });
            });
        }
    }

    function onTableChange(ev) {
        var root = ev.currentTarget;
        if (ev.target && ev.target.id === 'adminVrSelAll') {
            ev.target.checked = false;
            return;
        }
        var cb = ev.target.classList && ev.target.classList.contains('admin-vr-sel') ? ev.target : null;
        if (!cb) return;
        var id = parseInt(cb.getAttribute('data-id'), 10);
        if (!id) return;
        var v = findVenta(id);
        if (v && !filaVentaSeleccionable(v)) {
            cb.checked = false;
            return;
        }
        seleccionVentas[id] = !!cb.checked;
        var tr = cb.closest('tbody tr');
        if (tr) tr.classList.toggle('admin-vr-row-sel', !!cb.checked);
        var btn = root && root.querySelector('#adminVrBorrarSel');
        var n = idsSeleccionados().length;
        if (btn) {
            btn.disabled = !n;
            btn.textContent = 'Borrar seleccionadas (' + n + ')';
        }
    }

    function renderInto(el, ventas, options) {
        if (!el) return;
        mountEl = el;
        opts = options || {};
        if (opts.resetSeleccion) {
            modoSeleccion = false;
            seleccionVentas = {};
        }
        var editable = edicionVentasLista();
        var list = ventas || [];
        var stPag = estadoPagina(el);
        if (usaPaginacionVentas()) {
            var clave = clavePaginaVentas();
            if (clave !== stPag.clave) {
                stPag.clave = clave;
                stPag.page = 0;
            }
        }

        function syncEditarBuscador() {
            if (!opts.editarEnBuscador) return;
            var ext = document.getElementById('adminVrModoEditar');
            if (ext) ext.hidden = !!modoSeleccion;
        }

        function pintar(lista) {
            el.innerHTML = tablaHtml(lista, editable);
            syncEditarBuscador();
        }

        repintarTabla = function () {
            var frescas = opts.getVentas ? opts.getVentas() : list;
            pintar(frescas);
        };

        pintar(list);

        if (editable && ObebeAdminData.ventasNecesitanSincronizarIds &&
            ObebeAdminData.ventasNecesitanSincronizarIds(list)) {
            ObebeAdminData.sincronizarVentasParaEdicion().then(function () {
                var fresh = opts.getVentas ? opts.getVentas() : (ObebeAdminData.getEstado().ventas || list);
                pintar(fresh);
                if (opts.onChanged) opts.onChanged({ ok: true, resync: true });
            }).catch(function () { /* tabla ya visible */ });
        }

        if (!el._vrBound) {
            el._vrBound = true;
            el.addEventListener('click', onTableClick);
            el.addEventListener('change', onTableChange);
        }
        if (opts.editarEnBuscador) {
            var extEdit = document.getElementById('adminVrModoEditar');
            if (extEdit && !extEdit._vrBound) {
                extEdit._vrBound = true;
                extEdit.addEventListener('click', function () {
                    modoSeleccion = true;
                    seleccionVentas = {};
                    if (repintarTabla) repintarTabla();
                });
            }
            syncEditarBuscador();
        }
    }

    function bindAgregar(btn) {
        if (!btn || btn._vrAddBound) return;
        btn._vrAddBound = true;
        btn.addEventListener('click', function () {
            if (!ObebeAdminData.edicionVentasHabilitada()) {
                ObebeAdminDialog.alert({
                    message: 'Para editar ventas necesitas Supabase configurado o modo local del admin.'
                });
                return;
            }
            openModal('create', null);
        });
    }

    global.ObebeAdminVentasRegistro = {
        renderInto: renderInto,
        bindAgregar: bindAgregar
    };
})(window);
