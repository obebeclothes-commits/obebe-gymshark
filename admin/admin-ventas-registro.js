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
            field('vrFecha', 'Fecha', 'date') +
            '<div class="admin-field"><label for="vrRef">Ref (buscar artículo)</label>' +
            '<input id="vrRef" type="text" autocomplete="off" list="vrRefList" placeholder="Buscar ref o nombre…">' +
            '<datalist id="vrRefList"></datalist></div>' +
            field('vrNombre', 'Artículo', 'text') +
            field('vrTipo', 'Tipo', 'text') +
            field('vrPrecio', 'Precio', 'text') +
            '</div>' +
            '<div class="admin-field-row">' +
            '<div class="admin-field"><label>Talla</label><div id="vrTallaSlot"></div></div>' +
            '<div class="admin-field"><label>Color</label><div id="vrColorSlot"></div></div>' +
            '<div class="admin-field"><label for="vrSegmento">Cat.</label><div id="vrSegmentoSlot"></div></div>' +
            '<div class="admin-field"><label for="vrCliente">Cliente</label>' +
            '<input id="vrCliente" type="text" autocomplete="off" list="vrClientesList" placeholder="Elegir o escribir…">' +
            '<datalist id="vrClientesList"></datalist></div>' +
            '</div>' +
            '<div class="admin-field-row">' +
            '<div class="admin-field"><label for="vrVendedor">Vendedor</label><div id="vrVendedorSlot"></div></div>' +
            '<div class="admin-field"><label for="vrCuenta">Quien tiene el dinero</label><div id="vrCuentaSlot"></div></div>' +
            '<div class="admin-field"><label>Red social</label><div id="vrRedSlot"></div></div>' +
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
        ['vrNombre', 'vrTallaSlot', 'vrColorSlot'].forEach(function (id) {
            var el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('input', sincronizarRefDesdeArticulo);
            el.addEventListener('change', sincronizarRefDesdeArticulo);
        });
        var refInput = document.getElementById('vrRef');
        if (refInput) {
            refInput.addEventListener('change', aplicarArticuloDesdeRef);
            refInput.addEventListener('input', function () { llenarListaRefs(refInput.value); });
            refInput.addEventListener('focus', function () { llenarListaRefs(refInput.value); });
        }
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
    var origModal = {};

    var METODOS_PAGO_MAYOREO = ['Efectivo', 'Transferencia', 'Tarjeta crédito'];
    var CUENTAS_VENTA = ['Ugo', 'Daniel', 'Fer', 'Tarjeta crédito'];
    var EQUIPO_VENTA = ['Ugo', 'Daniel', 'Fer'];

    function normTxt(s) {
        return String(s == null ? '' : s).trim().toLowerCase();
    }

    function camposUi() {
        return global.ObebeAdminCamposUi || null;
    }

    function filasInvModal() {
        try {
            return (ObebeAdminData.getEstado().filas || []);
        } catch (e) {
            return [];
        }
    }

    /** Conserva mayúsculas/minúsculas originales si el valor elegido es el mismo. */
    function conservarForma(nuevo, original) {
        nuevo = String(nuevo == null ? '' : nuevo).trim();
        var o = String(original == null ? '' : original).trim();
        if (o && normTxt(nuevo) === normTxt(o)) return o;
        return nuevo;
    }

    function fechaRawAIso(raw) {
        var t = String(raw || '').trim();
        if (!t) return '';
        var iso = '';
        if (ObebeAdminData.parseFechaVenta) {
            try { iso = ObebeAdminData.parseFechaVenta(t) || ''; } catch (e) { iso = ''; }
        }
        if (!iso) {
            var m = t.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
            if (m) {
                var a = parseInt(m[3], 10);
                if (a < 100) a += 2000;
                iso = a + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
            }
        }
        return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : '';
    }

    function isoAFechaRaw(iso) {
        var p = String(iso || '').split('-');
        if (p.length !== 3 || !p[0] || !p[1] || !p[2]) return '';
        return p[2] + '/' + p[1] + '/' + p[0];
    }

    function opcionesListaHtml(lista, actual) {
        var act = String(actual == null ? '' : actual).trim();
        var html = '<option value="">— Elegir —</option>';
        var hay = false;
        lista.forEach(function (n) {
            var sel = act && normTxt(n) === normTxt(act);
            if (sel) hay = true;
            html += '<option value="' + esc(n) + '"' + (sel ? ' selected' : '') + '>' + esc(n) + '</option>';
        });
        if (act && !hay) html += '<option value="' + esc(act) + '" selected>' + esc(act) + '</option>';
        return html;
    }

    function pintarSlotTalla(valor) {
        var slot = document.getElementById('vrTallaSlot');
        var ui = camposUi();
        if (!slot) return;
        if (!ui) { slot.innerHTML = '<input id="vrTallaTxt" type="text" value="' + esc(valor) + '">'; return; }
        slot.innerHTML = ui.htmlSelectConOtro({
            lista: ui.listaTallasCatalogo(), valor: valor,
            selectClass: 'vr-talla-sel', otroClass: 'vr-talla-otro', otroPlaceholder: 'Otra talla…'
        });
        ui.bindSelectOtros(slot);
    }

    function pintarSlotColor(valor) {
        var slot = document.getElementById('vrColorSlot');
        var ui = camposUi();
        if (!slot) return;
        if (!ui) { slot.innerHTML = '<input id="vrColorTxt" type="text" value="' + esc(valor) + '">'; return; }
        slot.innerHTML = ui.htmlSelectConOtro({
            lista: ui.listaColoresCatalogo(filasInvModal()), valor: valor,
            selectClass: 'vr-color-sel', otroClass: 'vr-color-otro', otroPlaceholder: 'Otro color…'
        });
        ui.bindSelectOtros(slot);
    }

    function pintarSlotRed(valor) {
        var slot = document.getElementById('vrRedSlot');
        var ui = camposUi();
        if (!slot) return;
        if (!ui) { slot.innerHTML = '<input id="vrRedTxt" type="text" value="' + esc(valor) + '">'; return; }
        slot.innerHTML = ui.htmlRedSocialField('vr-red-sel', 'vr-red-otro', valor);
        ui.bindSelectOtros(slot);
    }

    function pintarSlotSegmento(valor) {
        var slot = document.getElementById('vrSegmentoSlot');
        if (!slot) return;
        slot.innerHTML = '<select id="vrSegmento" class="admin-venta-pago-select">' +
            opcionesListaHtml(['Hombre', 'Mujer'], valor) + '</select>';
    }

    function nombreVendedorFijo() {
        return String((opts.edicionMayoreo && opts.edicionMayoreo.vendedor) || 'NATY');
    }

    function pintarSlotVendedor(valor) {
        var slot = document.getElementById('vrVendedorSlot');
        if (!slot) return;
        if (opts.edicionMayoreo) {
            slot.innerHTML = '<input id="vrVendedor" type="text" value="' + esc(nombreVendedorFijo()) + '" readonly ' +
                'title="El vendedor no se puede modificar">';
            return;
        }
        slot.innerHTML = '<select id="vrVendedor" class="admin-venta-pago-select">' +
            opcionesListaHtml(EQUIPO_VENTA, valor) + '</select>';
    }

    function pintarSlotCuenta(valor) {
        var slot = document.getElementById('vrCuentaSlot');
        if (!slot) return;
        var lista = opts.edicionMayoreo ? METODOS_PAGO_MAYOREO : CUENTAS_VENTA;
        slot.innerHTML = '<select id="vrCuenta" class="admin-venta-pago-select">' +
            opcionesListaHtml(lista, valor) + '</select>';
    }

    function leerSlotOtro(slotId, selClase, otroClase, idFallback) {
        var slot = document.getElementById(slotId);
        var ui = camposUi();
        if (!slot) return '';
        var fb = document.getElementById(idFallback);
        if (fb) return fb.value.trim();
        var sel = slot.querySelector('.' + selClase);
        var otro = slot.querySelector('.' + otroClase);
        return ui ? ui.leerSelectOtro(sel, otro) : '';
    }

    function nombresClientesModal() {
        var mapa = {};
        function poner(n) {
            var t = String(n || '').trim();
            if (t) mapa[normTxt(t)] = t;
        }
        try {
            if (opts.edicionMayoreo && opts.edicionMayoreo.clientesNombres) {
                (opts.edicionMayoreo.clientesNombres() || []).forEach(poner);
            } else {
                (ObebeAdminData.getEstado().ventas || []).forEach(function (v) { poner(v && v.cliente); });
            }
        } catch (e) { /* ignore */ }
        return Object.keys(mapa).map(function (k) { return mapa[k]; })
            .sort(function (a, b) { return a.localeCompare(b, 'es'); });
    }

    function llenarListasModal() {
        var dlC = document.getElementById('vrClientesList');
        if (dlC) {
            dlC.innerHTML = nombresClientesModal().map(function (n) {
                return '<option value="' + esc(n) + '"></option>';
            }).join('');
        }
        llenarListaRefs('');
    }

    /**
     * Sugerencias de ref ordenadas por relevancia: ref exacta, ref que empieza con lo escrito,
     * ref que lo contiene y al final coincidencias por nombre/color.
     */
    function llenarListaRefs(texto) {
        var dlR = document.getElementById('vrRefList');
        if (!dlR) return;
        var q = normTxt(texto);
        var esNum = /^\d+$/.test(q);
        var vistos = {};
        var items = [];
        filasInvModal().forEach(function (f) {
            var r = parseInt(f && f.ref, 10);
            if (!r || vistos[r]) return;
            vistos[r] = true;
            var rs = String(r);
            var nombre = f.nombre || '';
            var color = f.color || '';
            var etiqueta = r + ' · ' + nombre + ' · ' + color;
            var prio = 9;
            if (!q) {
                prio = 0;
            } else if (esNum && rs === q) {
                prio = 0;
            } else if (esNum && rs.indexOf(q) === 0) {
                prio = 1;
            } else if (esNum && rs.indexOf(q) > 0) {
                prio = 2;
            } else if (normTxt(nombre + ' ' + color).indexOf(q) >= 0) {
                prio = esNum ? 3 : 1;
            }
            if (prio === 9) return;
            items.push({ r: r, prio: prio, etiqueta: etiqueta });
        });
        items.sort(function (a, b) {
            return a.prio - b.prio || a.r - b.r;
        });
        dlR.innerHTML = items.slice(0, 60).map(function (it) {
            return '<option value="' + it.r + '">' + esc(it.etiqueta) + '</option>';
        }).join('');
    }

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
        origModal = { talla: c.talla, color: c.color, segmento: c.segmento, red: c.redSocial,
            cuenta: c.cuenta, vendedor: c.vendedor, fechaRaw: c.fechaRaw };
        llenarListasModal();
        setVal('vrFecha', fechaRawAIso(c.fechaRaw));
        setVal('vrNombre', c.nombre);
        setVal('vrRef', venta ? (ObebeAdminData.refParaArticulo(venta) || '') : '');
        setVal('vrTipo', c.tipo);
        setVal('vrPrecio', c.precio);
        pintarSlotTalla(c.talla);
        pintarSlotColor(c.color);
        pintarSlotSegmento(c.segmento);
        setVal('vrCliente', c.cliente);
        pintarSlotVendedor(c.vendedor);
        pintarSlotCuenta(c.cuenta);
        pintarSlotRed(c.redSocial);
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
            talla: leerSlotOtro('vrTallaSlot', 'vr-talla-sel', 'vr-talla-otro', 'vrTallaTxt'),
            color: leerSlotOtro('vrColorSlot', 'vr-color-sel', 'vr-color-otro', 'vrColorTxt')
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
        pintarSlotTalla(f.talla || '');
        pintarSlotColor(f.color || '');
        setVal('vrTipo', f.tipo || '');
        setVal('vrPrecio', f.precio != null ? f.precio : '');
        pintarSlotSegmento(f.segmento || '');
    }

    function leerCamposModal() {
        var link = getVal('vrLink').trim();
        var ref = parseInt(getVal('vrRef'), 10) || 0;
        if (ObebeAdminData && ObebeAdminData.linkConMetaRef) {
            link = ObebeAdminData.linkConMetaRef(link, ref);
        }
        var iso = getVal('vrFecha').trim();
        var fechaRaw = iso;
        if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
            fechaRaw = (origModal.fechaRaw && fechaRawAIso(origModal.fechaRaw) === iso)
                ? origModal.fechaRaw
                : isoAFechaRaw(iso);
        }
        return {
            fechaRaw: fechaRaw,
            nombre: getVal('vrNombre').trim(),
            tipo: getVal('vrTipo').trim(),
            precio: getVal('vrPrecio').trim(),
            talla: conservarForma(leerSlotOtro('vrTallaSlot', 'vr-talla-sel', 'vr-talla-otro', 'vrTallaTxt'), origModal.talla),
            color: conservarForma(leerSlotOtro('vrColorSlot', 'vr-color-sel', 'vr-color-otro', 'vrColorTxt'), origModal.color),
            segmento: conservarForma(getVal('vrSegmento'), origModal.segmento),
            cliente: getVal('vrCliente').trim(),
            vendedor: opts.edicionMayoreo ? nombreVendedorFijo() : getVal('vrVendedor').trim(),
            cuenta: getVal('vrCuenta').trim(),
            redSocial: conservarForma(leerSlotOtro('vrRedSlot', 'vr-red-sel', 'vr-red-otro', 'vrRedTxt'), origModal.red),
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
        if (opts.barraSlotId) return '';
        return barraSeleccionHtml(editable);
    }

    function barraSeleccionHtml(editable) {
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

    /** Miniatura del artículo vendido (por # de ref; prueba hombre/mujer y varias extensiones). */
    function thumbVenta(v, refV) {
        var D = global.ObebeAdminData;
        var cands = [];
        var seg = /muj/i.test(String(v.segmento || '')) ? 'Mujer' : 'Hombre';
        var fila = {
            ref: refV || 0,
            nombre: v.nombre || '',
            marca: v.marca || '',
            segmento: seg,
            celdas: [],
            soloComprasEarly: true
        };
        try {
            if (refV && D && D.candidatosImagenInventarioAdmin) cands = D.candidatosImagenInventarioAdmin(fila) || [];
        } catch (e) { cands = []; }
        if (!cands.length && refV) {
            var carpetas = seg === 'Mujer' ? ['mujer', 'hombre'] : ['hombre', 'mujer'];
            carpetas.forEach(function (c) {
                ['webp', 'avif', 'jpeg', 'jpg'].forEach(function (ext) {
                    cands.push('../' + c + '/' + refV + '.' + ext);
                });
            });
        }
        if (!cands.length) return '<span class="admin-venta-thumb admin-venta-thumb--empty" aria-hidden="true"></span>';
        return '<img class="admin-venta-thumb" src="' + esc(cands[0]) + '" alt="" loading="lazy" decoding="async" ' +
            'data-candidate-step="0" data-candidates="' + esc(cands.join('|')) + '" ' +
            'onerror="typeof adminMayoreoImgFallback===\'function\'&&adminMayoreoImgFallback(this)">';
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
                '<td class="admin-venta-col-articulo"><div class="admin-venta-art">' + thumbVenta(v, refV) +
                '<span class="admin-venta-art-txt">' + esc(v.nombre) + '</span></div></td><td>' + esc(v.tipo) + '</td>' +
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
        var btn = (root && root.querySelector('#adminVrBorrarSel')) || document.getElementById('adminVrBorrarSel');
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
            if (ext) ext.hidden = !!modoSeleccion || !editable;
        }

        function pintarBarraSlot() {
            if (!opts.barraSlotId) return;
            var slot = document.getElementById(opts.barraSlotId);
            if (!slot) return;
            slot.innerHTML = barraSeleccionHtml(editable);
            if (!slot._vrBound) {
                slot._vrBound = true;
                slot.addEventListener('click', onTableClick);
            }
        }

        function pintar(lista) {
            el.innerHTML = tablaHtml(lista, editable);
            pintarBarraSlot();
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
