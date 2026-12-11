(function (global) {
    'use strict';

    var EQUIPO = ['Ugo', 'Daniel', 'Fer'];
    var filtroEstado = 'activo';
    var abonoApartadoId = null;
    var abonoEditPagoId = null;
    var tipoCliente = 'existente';
    var clienteSeleccionadoId = '';
    var clientesLista = [];
    var getFilasInv = function () { return []; };
    var inventarioPickRowEl = null;
    var inventarioPickSelected = null;
    var editarApartadoId = null;

    function esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/"/g, '&quot;');
    }

    function fmt(n) {
        return ObebeAdminData.formatoMoney(n || 0);
    }

    function hoyRaw() {
        var d = new Date();
        return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
    }

    function hoyIsoDate() {
        var d = new Date();
        return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    }

    function rawFechaToIso(raw) {
        var p = String(raw || '').trim().split(/[\/\-]/);
        if (p.length !== 3) return '';
        var d = parseInt(p[0], 10);
        var m = parseInt(p[1], 10);
        var y = parseInt(p[2], 10);
        if (y < 100) y += 2000;
        if (isNaN(d) || isNaN(m) || isNaN(y)) return '';
        return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
    }

    function isoFechaToRaw(iso) {
        var p = String(iso || '').trim().split('-');
        if (p.length !== 3) return '';
        return ('0' + parseInt(p[2], 10)).slice(-2) + '/' +
            ('0' + parseInt(p[1], 10)).slice(-2) + '/' + p[0];
    }

    function totalPrendasForm(container) {
        var sum = 0;
        (container.querySelectorAll('.admin-apartado-prenda-row') || []).forEach(function (row) {
            var nombre = ((row.querySelector('.admin-ap-prenda-nombre') || {}).value || '').trim();
            if (!nombre) return;
            var precio = ObebeApartadosStore.parseMonto((row.querySelector('.admin-ap-prenda-precio') || {}).value);
            var qty = parseInt((row.querySelector('.admin-ap-prenda-cant') || {}).value, 10);
            if (isNaN(qty) || qty < 1) qty = 1;
            sum += precio * qty;
        });
        return Math.round(sum * 100) / 100;
    }

    function pintarTotalApartadoForm() {
        var box = document.getElementById('adminApartadoTotalDisplay');
        if (!box) return;
        var rows = document.getElementById('adminApartadoPrendasRows');
        box.textContent = fmt(totalPrendasForm(rows));
    }

    function selectEquipo(id, label, valor) {
        var opts = '<option value="">— Elegir —</option>' +
            EQUIPO.map(function (n) {
                return '<option value="' + esc(n) + '"' + (valor === n ? ' selected' : '') + '>' + esc(n) + '</option>';
            }).join('');
        return '<div class="admin-field"><label for="' + id + '">' + esc(label) + '</label>' +
            '<select id="' + id + '" class="admin-venta-pago-select">' + opts + '</select></div>';
    }

    function htmlPrendaRow(p, idx) {
        p = p || {};
        var Ui = global.ObebeAdminCamposUi;
        return '<div class="admin-apartado-prenda-row" data-prenda-idx="' + idx + '">' +
            '<input type="hidden" class="admin-ap-prenda-pid" value="' + esc(p.id || '') + '">' +
            '<input type="hidden" class="admin-ap-prenda-entregada" value="' + (p.entregada ? '1' : '0') + '">' +
            '<input type="hidden" class="admin-ap-prenda-invid" value="' + esc(p.inventarioId || '') + '">' +
            '<input type="hidden" class="admin-ap-prenda-filasheet" value="' + esc(p.filaSheet || '') + '">' +
            '<div class="admin-field admin-ap-field-ref"><label>Ref</label>' +
            '<input type="text" class="admin-ap-prenda-ref" inputmode="numeric" value="' +
            esc(p.ref || ObebeAdminData.refParaArticulo(p) || '') + '" placeholder="Ref"></div>' +
            '<div class="admin-field admin-field-grow admin-ap-field-nombre"><label>Nombre</label>' +
            '<input type="text" class="admin-ap-prenda-nombre" value="' + esc(p.nombre) + '" placeholder="Prenda…">' +
            (String(p.inventarioId || '').trim() || parseInt(p.filaSheet, 10) > 0
                ? ''
                : '<span class="admin-muted-text admin-ap-generico-hint">Genérico. Con Inv. lo cambias por uno del stock.</span>') +
            '</div>' +
            '<div class="admin-field admin-field-select-otro"><label>Marca</label>' +
            (Ui ? Ui.htmlSelectConOtro({
                lista: Ui.MARCAS_APARTADO,
                valor: p.marca,
                selectClass: 'admin-ap-prenda-marca-select',
                otroClass: 'admin-ap-prenda-marca-otro',
                otroPlaceholder: 'Otra marca…'
            }) : '') + '</div>' +
            '<div class="admin-field admin-field-select-otro"><label>Color</label>' +
            (Ui ? Ui.htmlSelectConOtro({
                lista: Ui.COLORES_APARTADO,
                valor: p.color,
                selectClass: 'admin-ap-prenda-color-select',
                otroClass: 'admin-ap-prenda-color-otro',
                otroPlaceholder: 'Otro color…'
            }) : '') + '</div>' +
            '<div class="admin-field admin-field-talla admin-field-select-otro"><label>Talla</label>' +
            (Ui ? Ui.htmlSelectConOtro({
                lista: Ui.TALLAS_APARTADO,
                valor: p.talla,
                selectClass: 'admin-ap-prenda-talla-select',
                otroClass: 'admin-ap-prenda-talla-otro',
                otroPlaceholder: 'Otra talla…'
            }) : '') + '</div>' +
            '<div class="admin-ap-prenda-tail">' +
            '<div class="admin-field admin-field-narrow"><label>Precio</label>' +
            '<input type="text" class="admin-ap-prenda-precio" inputmode="decimal" maxlength="5" value="' +
            (p.precio != null && p.precio !== '' ? esc(String(p.precio)) : '') + '" placeholder="0"' +
            (String(p.inventarioId || '').trim() || parseInt(p.filaSheet, 10) > 0 ? ' readonly tabindex="-1"' : '') +
            '></div>' +
            '<div class="admin-field admin-field-narrow"><label>Cant.</label>' +
            '<input type="number" min="1" class="admin-ap-prenda-cant" value="' +
            (p.cantidad != null ? esc(String(p.cantidad)) : '1') + '"></div>' +
            '<div class="admin-ap-prenda-inv-col">' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-ap-prenda-inv" title="Vincular inventario">Inv.</button></div>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm admin-ap-prenda-quitar" title="Quitar prenda">×</button>' +
            '</div></div>';
    }

    function urlThumbFilaApartado(r) {
        var url = '';
        if (r && esEarlyFilaApartado(r) && ObebeAdminData.urlsFotosTiendaObebe) {
            var pack = ObebeAdminData.urlsFotosTiendaObebe(r);
            url = pack.foto1 || (pack.candidatos1 && pack.candidatos1[0]) || '';
        }
        if (!url && r) url = ObebeAdminData.urlImagenFilaInventario(r);
        return url || '';
    }

    function precioSugeridoFila(f) {
        if (f && ObebeAdminData.precioVentaRetailFila) {
            var n = ObebeAdminData.precioVentaRetailFila(f);
            if (n > 0) return n;
        }
        return (f && f.precio) || 0;
    }

    function prendaInventarioDesdeFila(f, extra) {
        extra = extra || {};
        return {
            id: extra.id || '',
            entregada: !!extra.entregada,
            nombre: (extra.nombre || f.nombre || ''),
            marca: (extra.marca || f.marca || ''),
            color: (extra.color || f.color || ''),
            talla: (extra.talla || f.talla || ''),
            ref: extra.ref || f.ref || '',
            inventarioId: extra.inventarioId || ObebeAdminData.idFilaInventario(f),
            filaSheet: extra.filaSheet || f.filaSheet || '',
            precio: precioSugeridoFila(f) || extra.precio || 0,
            cantidad: extra.cantidad || 1,
            stockMax: stockVistaApartado(f),
            imagenUrl: urlThumbFilaApartado(f)
        };
    }

    function buscarFilaDePrenda(p) {
        var all = getFilasInv();
        var invId = String((p && p.inventarioId) || '');
        var fs = parseInt(p && p.filaSheet, 10) || 0;
        var ref = parseInt(p && (p.ref || ObebeAdminData.refParaArticulo(p)), 10) || 0;
        var i;
        for (i = 0; i < all.length; i++) {
            var r = all[i];
            if (invId && String(ObebeAdminData.idFilaInventario(r)) === invId) return r;
            if (fs && r.filaSheet === fs) return r;
        }
        if (ref) {
            for (i = 0; i < all.length; i++) {
                if (parseInt(all[i].ref, 10) === ref) return all[i];
            }
        }
        return null;
    }

    function htmlPrendaInventario(p, idx) {
        p = p || {};
        var thumb = p.imagenUrl
            ? '<img class="admin-ap-inv-pick-thumb" src="' + esc(p.imagenUrl) + '" alt="" loading="lazy" onerror="adminMayoreoImgFallback(this)">'
            : '<span class="admin-ap-inv-pick-thumb admin-ap-inv-pick-thumb--empty" aria-hidden="true"></span>';
        var refTxt = p.ref ? ObebeAdminData.htmlRef(p.ref) : '<span class="admin-muted-text">Sin ref</span>';
        return '<div class="admin-apartado-prenda-row admin-apartado-prenda-invline" data-prenda-idx="' + idx + '">' +
            '<input type="hidden" class="admin-ap-prenda-pid" value="' + esc(p.id || '') + '">' +
            '<input type="hidden" class="admin-ap-prenda-entregada" value="' + (p.entregada ? '1' : '0') + '">' +
            '<input type="hidden" class="admin-ap-prenda-invid" value="' + esc(p.inventarioId || '') + '">' +
            '<input type="hidden" class="admin-ap-prenda-filasheet" value="' + esc(p.filaSheet || '') + '">' +
            '<input type="hidden" class="admin-ap-prenda-ref" value="' + esc(p.ref || '') + '">' +
            '<input type="hidden" class="admin-ap-prenda-nombre" value="' + esc(p.nombre) + '">' +
            '<input type="hidden" class="admin-ap-prenda-marca" value="' + esc(p.marca) + '">' +
            '<input type="hidden" class="admin-ap-prenda-color" value="' + esc(p.color) + '">' +
            '<input type="hidden" class="admin-ap-prenda-talla" value="' + esc(p.talla) + '">' +
            thumb +
            '<div class="admin-ap-inv-pick-text">' + refTxt + ' <strong>' + esc(p.nombre) + '</strong>' +
            '<span class="admin-muted-text"> · ' + esc(p.talla) + ' · ' + esc(p.color) +
            (p.marca ? ' · ' + esc(p.marca) : '') + '</span></div>' +
            '<div class="admin-ap-prenda-tail">' +
            '<div class="admin-field admin-field-narrow"><label>Precio</label>' +
            '<input type="text" class="admin-ap-prenda-precio" inputmode="decimal" maxlength="5" readonly tabindex="-1" value="' +
            (p.precio != null && p.precio !== '' ? esc(String(p.precio)) : '') + '"></div>' +
            '<div class="admin-field admin-field-narrow admin-ap-cant-field"><label>Cant.</label>' +
            '<input type="number" inputmode="numeric" min="1" class="admin-ap-prenda-cant" value="' +
            (function () {
                var n = parseInt(p.cantidad, 10);
                if (!(n > 0)) n = 1;
                var max = parseInt(p.stockMax, 10) || 0;
                if (max > 0 && n > max) n = max;
                return esc(String(n));
            })() + '"' +
            (parseInt(p.stockMax, 10) > 0 ? ' max="' + parseInt(p.stockMax, 10) + '" data-max="' + parseInt(p.stockMax, 10) + '"' : '') +
            '></div>' +
            '<button type="button" class="admin-btn admin-btn-danger admin-btn-compact admin-ap-prenda-quitar">Quitar</button>' +
            '</div>' +
            '</div>';
    }

    function htmlLineaPrenda(p, idx) {
        var fila = buscarFilaDePrenda(p);
        var ligado = !!(p && (String(p.inventarioId || '').trim() || parseInt(p.filaSheet, 10) > 0));
        if (ligado && (fila || p.inventarioId || p.filaSheet || p.ref)) {
            var base = fila
                ? prendaInventarioDesdeFila(fila, p)
                : {
                    id: p.id || '',
                    entregada: !!p.entregada,
                    nombre: p.nombre || '',
                    marca: p.marca || '',
                    color: p.color || '',
                    talla: p.talla || '',
                    ref: p.ref || '',
                    inventarioId: p.inventarioId || '',
                    filaSheet: p.filaSheet || '',
                    precio: p.precio,
                    cantidad: p.cantidad,
                    imagenUrl: ''
                };
            return htmlPrendaInventario(base, idx);
        }
        return htmlPrendaRow(p, idx);
    }

    function htmlBuscadorPrendas(inputId, listaId) {
        return '<div class="admin-ap-buscar">' +
            '<label for="' + inputId + '">Agregar artículo</label>' +
            '<input type="search" id="' + inputId + '" class="admin-search" maxlength="60" placeholder="Nombre o #ref" autocomplete="off">' +
            '<div id="' + listaId + '" class="admin-ap-buscar-lista"></div></div>';
    }

    function textoSoloNumero(valor, conDecimal) {
        var s = String(valor == null ? '' : valor);
        if (conDecimal) {
            s = s.replace(/,/g, '.').replace(/[^\d.]/g, '');
            var punto = s.indexOf('.');
            if (punto >= 0) s = s.slice(0, punto + 1) + s.slice(punto + 1).replace(/\./g, '');
            return s;
        }
        return s.replace(/\D/g, '');
    }

    function aplicarLimiteCampo(input) {
        if (!input || !input.classList) return;
        var esPrecio = input.classList.contains('admin-ap-prenda-precio') || input.id === 'adminApartadoAnticipoMonto';
        if (esPrecio) {
            var limpio = textoSoloNumero(input.value, true).slice(0, 5);
            if (input.value !== limpio) input.value = limpio;
            return;
        }
        if (!input.classList.contains('admin-ap-prenda-cant')) return;
        var digits = textoSoloNumero(input.value, false);
        if (!digits) {
            if (input.value !== '') input.value = '';
            return;
        }
        var n = parseInt(digits, 10);
        if (n < 1) n = 1;
        var max = parseInt(input.getAttribute('data-max'), 10);
        if (max > 0 && n > max) n = max;
        var next = String(n);
        if (input.value !== next) input.value = next;
    }

    function coincideBusquedaApartado(r, q) {
        var n = String(q || '').replace(/^#/, '').trim();
        if (/^\d+$/.test(n) && String(r.ref) === n) return true;
        var blob = [r.nombre, r.marca, r.color, r.talla, r.tipo, String(r.ref || '')].join(' ').toLowerCase();
        return blob.indexOf(String(q || '').trim().toLowerCase()) >= 0;
    }

    function agregarFilaApartado(rowsEl, fila) {
        var id = String(ObebeAdminData.idFilaInventario(fila) || '');
        var existente = null;
        rowsEl.querySelectorAll('.admin-apartado-prenda-row').forEach(function (row) {
            var inv = String(((row.querySelector('.admin-ap-prenda-invid') || {}).value || ''));
            var fs = parseInt((row.querySelector('.admin-ap-prenda-filasheet') || {}).value, 10) || 0;
            if ((id && inv === id) || (fila.filaSheet && fs === fila.filaSheet)) existente = row;
        });
        if (existente) {
            var cant = existente.querySelector('.admin-ap-prenda-cant');
            if (cant) {
                var n = (parseInt(cant.value, 10) || 1) + 1;
                var max = stockVistaApartado(fila);
                if (max > 0 && n > max) n = max;
                cant.value = String(Math.max(1, n));
            }
            return;
        }
        var idx = rowsEl.querySelectorAll('.admin-apartado-prenda-row').length;
        rowsEl.insertAdjacentHTML('beforeend', htmlPrendaInventario(prendaInventarioDesdeFila(fila), idx));
    }

    function pintarBusquedaApartado(inputEl, listaEl) {
        var q = String(inputEl.value || '').trim();
        if (!q) {
            listaEl.innerHTML = '';
            listaEl._hits = [];
            return;
        }
        var hits = filasPickerApartados().filter(function (r) {
            return coincideBusquedaApartado(r, q);
        }).slice(0, 8);
        listaEl._hits = hits;
        var generico = '<button type="button" class="admin-ap-inv-pick admin-ap-generico" data-ap-generico="1">' +
            '<span class="admin-ap-inv-pick-text"><strong>Artículo genérico</strong>' +
            ' <span class="admin-muted-text">«' + esc(q) + '» · luego lo cambias por uno del stock</span></span></button>';
        if (!hits.length) {
            listaEl.innerHTML = generico;
            return;
        }
        listaEl.innerHTML = hits.map(function (r, i) {
            var stk = stockVistaApartado(r);
            var stockLbl = esEarlyFilaApartado(r) && stk <= 0 ? 'Próximo' : ('stock ' + stk);
            return '<button type="button" class="admin-ap-inv-pick" data-ap-hit="' + i + '">' +
                thumbInvHtml(r) +
                '<span class="admin-ap-inv-pick-text">' + ObebeAdminData.htmlRef(r.ref) +
                ' <strong>' + esc(r.nombre) + '</strong>' +
                ' <span class="admin-muted-text">' + esc(r.talla) + ' · ' + esc(r.color) +
                ' · ' + esc(stockLbl) + '</span></span></button>';
        }).join('') + generico;
    }

    function agregarGenericoApartado(rowsEl, texto) {
        var q = String(texto || '').replace(/^#/, '').trim();
        if (!q || !rowsEl) return;
        var esRef = /^\d+$/.test(q);
        var idx = rowsEl.querySelectorAll('.admin-apartado-prenda-row').length;
        rowsEl.insertAdjacentHTML('beforeend', htmlPrendaRow({
            nombre: esRef ? ('Ref ' + q) : q,
            ref: esRef ? parseInt(q, 10) : 0,
            marca: '',
            color: '',
            talla: '',
            precio: '',
            cantidad: 1,
            generico: true
        }, idx));
        if (global.ObebeAdminCamposUi) global.ObebeAdminCamposUi.bindSelectOtros(rowsEl);
    }

    function bindBuscadorPrendas(inputId, listaId, rowsId, onCambio) {
        var input = document.getElementById(inputId);
        var lista = document.getElementById(listaId);
        var rows = document.getElementById(rowsId);
        if (!input || !lista || !rows || input._apBuscarBound) return;
        input._apBuscarBound = true;
        input.addEventListener('input', function () {
            pintarBusquedaApartado(input, lista);
        });
        lista.addEventListener('click', function (ev) {
            if (ev.target.closest('[data-ap-generico]')) {
                agregarGenericoApartado(rows, input.value);
                input.value = '';
                lista.innerHTML = '';
                lista._hits = [];
                if (onCambio) onCambio();
                return;
            }
            var btn = ev.target.closest('[data-ap-hit]');
            if (!btn) return;
            var fila = (lista._hits || [])[parseInt(btn.getAttribute('data-ap-hit'), 10)];
            if (!fila) return;
            agregarFilaApartado(rows, fila);
            input.value = '';
            lista.innerHTML = '';
            lista._hits = [];
            if (onCambio) onCambio();
        });
    }

    function quitarPrendaRow(row) {
        if (!row) return;
        var box = row.parentElement;
        row.remove();
        if (box) {
            box.querySelectorAll('.admin-apartado-prenda-row').forEach(function (el, i) {
                el.setAttribute('data-prenda-idx', String(i));
            });
        }
    }

    function leerPrendasDelForm(container) {
        var rows = container.querySelectorAll('.admin-apartado-prenda-row');
        var out = [];
        rows.forEach(function (row) {
            var nombre = (row.querySelector('.admin-ap-prenda-nombre') || {}).value || '';
            nombre = nombre.trim();
            if (!nombre) return;
            function campoPrenda(selectCls, otroCls, hiddenCls) {
                var sel = row.querySelector(selectCls);
                if (sel && global.ObebeAdminCamposUi) {
                    return global.ObebeAdminCamposUi.leerSelectOtro(sel, row.querySelector(otroCls));
                }
                return ((row.querySelector(hiddenCls) || {}).value || '').trim();
            }
            var item = {
                nombre: nombre,
                marca: campoPrenda('.admin-ap-prenda-marca-select', '.admin-ap-prenda-marca-otro', '.admin-ap-prenda-marca'),
                color: campoPrenda('.admin-ap-prenda-color-select', '.admin-ap-prenda-color-otro', '.admin-ap-prenda-color'),
                talla: campoPrenda('.admin-ap-prenda-talla-select', '.admin-ap-prenda-talla-otro', '.admin-ap-prenda-talla'),
                ref: parseInt((row.querySelector('.admin-ap-prenda-ref') || {}).value, 10) || 0,
                inventarioId: ((row.querySelector('.admin-ap-prenda-invid') || {}).value || '').trim(),
                filaSheet: parseInt((row.querySelector('.admin-ap-prenda-filasheet') || {}).value, 10) || 0,
                precio: (function () {
                    var escrito = ObebeApartadosStore.parseMonto((row.querySelector('.admin-ap-prenda-precio') || {}).value);
                    var filaPrecio = buscarFilaDePrenda({
                        inventarioId: ((row.querySelector('.admin-ap-prenda-invid') || {}).value || '').trim(),
                        filaSheet: parseInt((row.querySelector('.admin-ap-prenda-filasheet') || {}).value, 10) || 0,
                        ref: parseInt((row.querySelector('.admin-ap-prenda-ref') || {}).value, 10) || 0,
                        nombre: nombre
                    });
                    if (filaPrecio) {
                        var cat = precioSugeridoFila(filaPrecio);
                        if (cat > 0) return cat;
                    }
                    return escrito;
                })(),
                cantidad: (function () {
                    var cantIn = row.querySelector('.admin-ap-prenda-cant');
                    var n = parseInt(cantIn && cantIn.value, 10) || 1;
                    var max = parseInt(cantIn && cantIn.getAttribute('data-max'), 10);
                    if (n < 1) n = 1;
                    if (max > 0 && n > max) n = max;
                    return n;
                })()
            };
            var pid = ((row.querySelector('.admin-ap-prenda-pid') || {}).value || '').trim();
            if (pid) item.id = pid;
            out.push(item);
        });
        return out;
    }

    function opcionesClientesExistentes() {
        return '<option value="">— Selecciona cliente —</option>' +
            clientesLista.map(function (c) {
                return '<option value="' + esc(c.id || c.nombre) + '">' + esc(c.nombre) + '</option>';
            }).join('');
    }

    function clienteExistenteHit() {
        if (!clienteSeleccionadoId) return null;
        return clientesLista.find(function (c) {
            return (c.id || c.nombre) === clienteSeleccionadoId;
        }) || null;
    }

    function actualizarPanelClienteApartado(container) {
        var nuevo = document.getElementById('adminApartadoPanelNuevo');
        var exist = document.getElementById('adminApartadoPanelExistente');
        if (nuevo) nuevo.classList.toggle('admin-hidden', tipoCliente !== 'nuevo');
        if (exist) exist.classList.toggle('admin-hidden', tipoCliente !== 'existente');
        var resumen = document.getElementById('adminApartadoClienteResumen');
        if (resumen) resumen.classList.toggle('admin-hidden', tipoCliente !== 'existente');
        container.querySelectorAll('.admin-ap-tipo-btn').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-tipo') === tipoCliente);
        });
    }

    function pintarResumenClienteApartado() {
        var box = document.getElementById('adminApartadoClienteResumen');
        if (!box) return;
        var c = clienteExistenteHit();
        if (!c) {
            box.innerHTML = '';
            return;
        }
        box.innerHTML = '<p class="admin-muted-text"><strong>Contacto:</strong> ' +
            esc(c.telefono || '—') + ' · ' + esc(c.redPrincipal || '—') +
            (c.link ? ' · ' + esc(c.link) : '') + '</p>';
    }

    function leerClienteFormulario() {
        if (tipoCliente === 'nuevo') {
            var Ui = global.ObebeAdminCamposUi;
            return {
                cliente: ((document.getElementById('adminApartadoNombreNuevo') || {}).value || '').trim(),
                clienteId: '',
                telefono: (document.getElementById('adminApartadoTelNuevo') || {}).value || '',
                redSocial: Ui ? Ui.leerRedSocial(
                    document.getElementById('adminApartadoRedNuevoSelect'),
                    document.getElementById('adminApartadoRedNuevoOtro')
                ) : '',
                link: (document.getElementById('adminApartadoLinkNuevo') || {}).value || ''
            };
        }
        var c = clienteExistenteHit();
        return {
            cliente: c ? c.nombre : '',
            clienteId: c ? (c.id || c.nombre) : '',
            telefono: c ? (c.telefono || '') : '',
            redSocial: c ? (c.redPrincipal || '') : '',
            link: c ? (c.link || '') : ''
        };
    }

    function prendaPuedeEntregarse(p) {
        if (!p || p.entregada) return false;
        if (p.inventarioId || p.filaSheet) return true;
        return !!(global.ObebeAdminData && ObebeAdminData.buscarFilaInventarioApartado(p));
    }

    function etiquetaEstadoPrenda(p) {
        if (p && (String(p.inventarioId || '').trim() || parseInt(p.filaSheet, 10) > 0)) {
            return '<span class="admin-tag admin-tag-ok">En apartado</span>';
        }
        return '<span class="admin-tag admin-tag-muted">Genérico</span>';
    }

    function esEarlyFilaApartado(r) {
        if (!r) return false;
        if (r.soloComprasEarly) return true;
        return !!(global.ObebeComprasEarlyStore && ObebeComprasEarlyStore.esEarlyAccessFila(r));
    }

    function stockVistaApartado(r) {
        if (!r) return 0;
        if (global.ObebeAdminData && ObebeAdminData.stockDisponibleConEntregas) {
            var d = ObebeAdminData.stockDisponibleConEntregas(r);
            if (d > 0) return d;
        }
        if (r.celdas && ObebeAdminData.idxInventario) {
            var idx = ObebeAdminData.idxInventario();
            var col = idx.stock != null ? idx.stock : 2;
            var n = parseInt(r.celdas[col], 10);
            if (!isNaN(n)) return Math.max(0, n);
        }
        return Math.max(0, r.stock || 0);
    }

    /** Inventario + Early; oculta stock 0 salvo Early access. */
    function filasPickerApartados() {
        var base = getFilasInv().slice();
        if (global.ObebeAdminData && ObebeAdminData.combinarInventarioConComprasEarly) {
            base = ObebeAdminData.combinarInventarioConComprasEarly(base);
        }
        return base.filter(function (r) {
            if (esEarlyFilaApartado(r)) return true;
            return stockVistaApartado(r) > 0;
        });
    }

    function thumbInvHtml(r) {
        var url = urlThumbFilaApartado(r);
        if (!url) {
            return '<span class="admin-ap-inv-pick-thumb admin-ap-inv-pick-thumb--empty" aria-hidden="true"></span>';
        }
        return '<img class="admin-ap-inv-pick-thumb" src="' + esc(url) + '" alt="" loading="lazy" onerror="adminMayoreoImgFallback(this)">';
    }

    function pctPagado(ap) {
        var total = ObebeApartadosStore.parseMonto(ap.totalAPagar);
        if (total <= 0) return 0;
        return Math.min(100, Math.round((ObebeApartadosStore.totalPagado(ap) / total) * 100));
    }

    function htmlPrendasTabla(ap) {
        var prendas = (ap && ap.prendas) || [];
        if (!prendas.length) {
            return '<p class="admin-muted-text">Sin prendas registradas.</p>';
        }
        var rows = prendas.map(function (p) {
            var qty = p.cantidad > 0 ? p.cantidad : 1;
            var filaVista = buscarFilaDePrenda(p);
            var precioN = p.precio;
            if (filaVista) {
                var catVista = precioSugeridoFila(filaVista);
                if (catVista > 0) precioN = catVista;
            }
            var precioLbl = precioN > 0 ? fmt(precioN) + (qty > 1 ? ' ×' + qty : '') : '—';
            var refN = parseInt(p.ref, 10) || 0;
            if (!refN) {
                var filaRef = buscarFilaDePrenda(p);
                refN = filaRef ? (parseInt(filaRef.ref, 10) || 0) : 0;
            }
            var refHtml = refN ? ObebeAdminData.htmlRef(refN) + ' ' : '';
            return '<tr><td><span class="admin-ap-prenda-nombre-cell" title="' + esc(p.nombre) + '">' +
                refHtml + esc(p.nombre) + '</span></td><td>' + esc(p.marca) + '</td>' +
                '<td>' + esc(p.color) + '</td><td>' + esc(p.talla) + '</td>' +
                '<td>' + precioLbl + '</td>' +
                '<td>' + etiquetaEstadoPrenda(p) + '</td></tr>';
        }).join('');
        return '<div class="admin-table-wrap admin-apartado-prendas-wrap"><table class="admin-table admin-table-compact">' +
            '<thead><tr><th>Prenda</th><th>Marca</th><th>Color</th><th>Talla</th><th>Precio</th><th>Estado</th></tr></thead><tbody>' +
            rows + '</tbody></table></div>';
    }

    function htmlPagosLista(ap) {
        var pagos = (ap.pagos || []).slice();
        if (!pagos.length) {
            return '<p class="admin-muted-text">Aún no hay abonos.</p>';
        }
        var rows = pagos.map(function (p, i) {
            var pid = p.id || ('idx-' + i);
            return '<tr><td>' + esc(ObebeAdminData.formatoFecha('', p.fechaRaw)) + '</td>' +
                '<td>' + fmt(p.monto) + '</td>' +
                '<td>' + esc(ObebeAdminData.etiquetaCuentaVentas(p.cuenta)) + '</td>' +
                '<td>' + esc(p.vendedor || '—') + '</td>' +
                '<td><button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-ap-editar-pago="' +
                esc(ap.id) + '" data-pago-id="' + esc(pid) + '">Editar</button></td></tr>';
        }).join('');
        return '<div class="admin-table-wrap"><table class="admin-table admin-table-compact">' +
            '<thead><tr><th>Fecha</th><th>Monto</th><th>Cuenta</th><th>Vendedor</th><th></th></tr></thead><tbody>' +
            rows + '</tbody></table></div>';
    }

    function tagEstado(ap) {
        var st = ObebeApartadosStore.estadoCalculado(ap);
        if (st === 'completado') return '<span class="admin-tag admin-tag-ok">Liquidado</span>';
        if (st === 'cancelado') return '<span class="admin-tag admin-tag-danger">Cancelado</span>';
        return '<span class="admin-tag admin-tag-warn">Activo</span>';
    }

    function htmlTarjetaApartado(ap) {
        var pagado = ObebeApartadosStore.totalPagado(ap);
        var pendiente = ObebeApartadosStore.saldoPendiente(ap);
        var pct = pctPagado(ap);
        var st = ObebeApartadosStore.estadoCalculado(ap);
        var acciones = '';
        var btnAbono = '';
        if (st === 'activo') {
            acciones = '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-ap-editar="' + esc(ap.id) +
                '">Editar apartado</button> ';
            btnAbono = '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm admin-ap-btn-abono" data-ap-abono="' +
                esc(ap.id) + '">Registrar abono</button>';
        } else if (st === 'completado') {
            acciones = '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-ap-desliquidar="' + esc(ap.id) + '">Desliquidar</button>';
        }
        acciones += ' <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" data-ap-borrar="' + esc(ap.id) + '">Eliminar</button>';
        return '<article class="admin-apartado-card" data-ap-id="' + esc(ap.id) + '">' +
            '<details class="admin-apartado-details">' +
            '<summary class="admin-apartado-summary">' +
            '<div class="admin-apartado-summary-main">' +
            '<div><strong class="admin-apartado-cliente">' + esc(ap.cliente) + '</strong> ' + tagEstado(ap) +
            '<p class="admin-muted-text admin-apartado-meta">' + (ap.prendas || []).length + ' prenda(s) · Creado ' +
            ObebeAdminData.formatoFechaLarga(ap.creadoEn) + '</p></div>' +
            '<div class="admin-apartado-montos">' +
            '<span>Total <strong>' + fmt(ap.totalAPagar) + '</strong></span>' +
            '<span>Abonado <strong>' + fmt(pagado) + '</strong></span>' +
            '<span>Pendiente <strong>' + fmt(pendiente) + '</strong></span></div></div>' +
            '<span class="admin-apartado-chevron" aria-hidden="true">▾</span></summary>' +
            '<div class="admin-apartado-details-body">' +
            '<div class="admin-apartado-progress" aria-hidden="true"><div class="admin-apartado-progress-fill" style="width:' + pct + '%"></div></div>' +
            '<div class="admin-apartado-card-body">' +
            '<div class="admin-apartado-col"><h4>Prendas</h4>' + htmlPrendasTabla(ap) + '</div>' +
            '<div class="admin-apartado-col"><div class="admin-ap-col-head"><h4>Abonos</h4>' + btnAbono +
            '</div>' + htmlPagosLista(ap) + '</div></div>' +
            (ap.notas ? '<p class="admin-apartado-notas"><span class="admin-muted-text">Notas:</span> ' + esc(ap.notas) + '</p>' : '') +
            '<div class="admin-apartado-card-actions">' + acciones + '</div></div></details></article>';
    }

    function ensureInventarioModal() {
        var root = document.getElementById('adminApartadoInvModal');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'adminApartadoInvModal';
        root.className = 'admin-apartado-modal-root admin-hidden';
        root.innerHTML =
            '<div class="admin-apartado-modal-backdrop" data-ap-inv-dismiss="1"></div>' +
            '<div class="admin-apartado-modal admin-apartado-modal--wide" role="dialog">' +
            '<div class="admin-apartado-modal-head"><h3>Vincular inventario</h3>' +
            '<button type="button" class="admin-btn admin-btn-ghost" data-ap-inv-dismiss="1">×</button></div>' +
            '<div class="admin-apartado-modal-body">' +
            '<input type="search" class="admin-search" id="adminApartadoInvBuscar" placeholder="Buscar nombre, marca, talla…">' +
            '<p id="adminApartadoInvContador" class="admin-muted-text admin-ap-inv-contador"></p>' +
            '<div id="adminApartadoInvLista" class="admin-ap-inv-lista"></div>' +
            '<div class="admin-apartado-modal-actions admin-ap-inv-modal-actions">' +
            '<button type="button" class="admin-btn admin-btn-ghost" data-ap-inv-dismiss="1">Cancelar</button>' +
            '<button type="button" class="admin-btn admin-btn-primary" id="adminApartadoInvConfirm" disabled>Confirmar vínculo</button>' +
            '</div></div></div>';
        document.body.appendChild(root);
        root.querySelectorAll('[data-ap-inv-dismiss]').forEach(function (el) {
            el.addEventListener('click', function () { cerrarInventarioModal(); });
        });
        document.getElementById('adminApartadoInvBuscar').addEventListener('input', function () {
            inventarioPickSelected = null;
            pintarListaInventarioPicker();
        });
        document.getElementById('adminApartadoInvConfirm').addEventListener('click', confirmarInventarioPicker);
        return root;
    }

    function cerrarInventarioModal() {
        inventarioPickRowEl = null;
        inventarioPickSelected = null;
        var root = document.getElementById('adminApartadoInvModal');
        if (root) root.classList.add('admin-hidden');
        document.body.classList.remove('admin-apartado-modal-open');
    }

    function confirmarInventarioPicker() {
        if (!inventarioPickRowEl || !inventarioPickSelected) return;
        var fila = filaInvPorPickId(inventarioPickSelected.invId, inventarioPickSelected.filaSheet);
        if (fila) aplicarInventarioAPrendaRow(inventarioPickRowEl, fila);
        cerrarInventarioModal();
    }

    function pintarListaInventarioPicker() {
        var box = document.getElementById('adminApartadoInvLista');
        if (!box) return;
        var q = String((document.getElementById('adminApartadoInvBuscar') || {}).value || '').trim().toLowerCase();
        var list = filasPickerApartados();
        if (q) {
            list = list.filter(function (r) {
                var blob = [r.nombre, r.marca, r.color, r.talla, r.tipo, String(r.ref || '')].join(' ').toLowerCase();
                return blob.indexOf(q) >= 0;
            });
        }
        list.sort(function (a, b) {
            var ea = esEarlyFilaApartado(a) ? 0 : 1;
            var eb = esEarlyFilaApartado(b) ? 0 : 1;
            if (ea !== eb) return ea - eb;
            return String(a.nombre).localeCompare(String(b.nombre), 'es');
        });
        var cnt = document.getElementById('adminApartadoInvContador');
        if (cnt) {
            var total = filasPickerApartados().length;
            cnt.textContent = list.length + ' artículo(s)' + (list.length < total ? ' (filtrados de ' + total + ')' : ' con stock o Early');
        }
        if (!list.length) {
            box.innerHTML = '<p class="admin-muted-text">Sin resultados.</p>';
            return;
        }
        box.innerHTML = list.map(function (r) {
            var id = ObebeAdminData.idFilaInventario(r);
            var sel = inventarioPickSelected && inventarioPickSelected.invId === id ? ' is-selected' : '';
            var stk = stockVistaApartado(r);
            var early = esEarlyFilaApartado(r)
                ? ' <span class="admin-tag admin-tag-warn">Early</span>' : '';
            var stockLbl = esEarlyFilaApartado(r) && stk <= 0
                ? 'Próximo (compras)'
                : ('Stock ' + stk);
            return '<button type="button" class="admin-ap-inv-pick' + sel + '" data-inv-id="' + esc(id) + '" data-fila="' +
                esc(r.filaSheet) + '">' + thumbInvHtml(r) +
                '<span class="admin-ap-inv-pick-text">' + ObebeAdminData.htmlRef(r.ref) +
                '<strong>' + esc(r.nombre) + '</strong> · ' + esc(r.marca) +
                ' · ' + esc(r.talla) + ' · ' + esc(r.color) + early +
                ' · ' + esc(stockLbl) + '</span></button>';
        }).join('');
        var btnOk = document.getElementById('adminApartadoInvConfirm');
        if (btnOk) btnOk.disabled = !inventarioPickSelected;
    }

    function abrirInventarioPicker(rowEl) {
        inventarioPickRowEl = rowEl;
        inventarioPickSelected = null;
        ensureInventarioModal();
        document.getElementById('adminApartadoInvBuscar').value = '';
        pintarListaInventarioPicker();
        var root = document.getElementById('adminApartadoInvModal');
        root.classList.remove('admin-hidden');
        document.body.classList.add('admin-apartado-modal-open');
    }

    function aplicarInventarioAPrendaRow(rowEl, filaInv) {
        if (!rowEl || !filaInv) return;
        (rowEl.querySelector('.admin-ap-prenda-nombre') || {}).value = filaInv.nombre || '';
        (rowEl.querySelector('.admin-ap-prenda-ref') || {}).value = filaInv.ref || '';
        var Ui = global.ObebeAdminCamposUi;
        if (Ui) {
            Ui.setSelectConOtro(
                rowEl.querySelector('.admin-ap-prenda-marca-select'),
                rowEl.querySelector('.admin-ap-prenda-marca-otro'),
                filaInv.marca,
                Ui.MARCAS_APARTADO
            );
            Ui.setSelectConOtro(
                rowEl.querySelector('.admin-ap-prenda-color-select'),
                rowEl.querySelector('.admin-ap-prenda-color-otro'),
                filaInv.color,
                Ui.COLORES_APARTADO
            );
            Ui.setSelectConOtro(
                rowEl.querySelector('.admin-ap-prenda-talla-select'),
                rowEl.querySelector('.admin-ap-prenda-talla-otro'),
                filaInv.talla,
                Ui.TALLAS_APARTADO
            );
        }
        (rowEl.querySelector('.admin-ap-prenda-invid') || {}).value = ObebeAdminData.idFilaInventario(filaInv);
        (rowEl.querySelector('.admin-ap-prenda-filasheet') || {}).value = filaInv.filaSheet || '';
        var precio = rowEl.querySelector('.admin-ap-prenda-precio');
        if (precio) {
            var sug = precioSugeridoFila(filaInv);
            if (sug) precio.value = String(sug);
            precio.readOnly = true;
            precio.setAttribute('tabindex', '-1');
        }
        var cant = rowEl.querySelector('.admin-ap-prenda-cant');
        var stk = stockVistaApartado(filaInv);
        if (cant && stk > 0) cant.setAttribute('data-max', String(stk));
        var hint = rowEl.querySelector('.admin-ap-generico-hint');
        if (hint) hint.remove();
    }

    function filaInvPorPickId(invId, filaSheet) {
        var list = filasPickerApartados();
        var hit = list.find(function (r) { return ObebeAdminData.idFilaInventario(r) === invId; });
        if (hit) return hit;
        if (filaSheet) {
            return list.find(function (r) { return r.filaSheet === parseInt(filaSheet, 10); }) || null;
        }
        return null;
    }

    function ejecutarEntregarPrenda(apartadoId, prendaId) {
        var p = ObebeApartadosStore.getPrenda(apartadoId, prendaId);
        if (!p) return;
        ObebeAdminDialog.confirm({
            title: '¿Entregar prenda?',
            message: 'Baja 1 del inventario. No se agrega venta (ya pagaron con abonos).',
            confirmText: 'Entregar',
            cancelText: 'Cancelar',
            variant: 'warn'
        }).then(function (ok) {
            if (!ok) return;
            ObebeAdminData.entregarPrendaApartadoInventario(p).then(function (res) {
                if (!res.ok) {
                    ObebeAdminDialog.alert({ title: 'Error', message: res.error || 'Error', confirmText: 'Ok' });
                    return;
                }
                ObebeApartadosStore.updatePrenda(apartadoId, prendaId, {
                    entregada: true,
                    entregadaEn: Date.now()
                });
                if (typeof mount._repintar === 'function') mount._repintar();
                if (typeof mount._onInventarioActualizado === 'function') mount._onInventarioActualizado();
            });
        });
    }

    function ejecutarEntregarTodas(apartadoId) {
        var ap = ObebeApartadosStore.getById(apartadoId);
        if (!ap) return;
        var pend = (ap.prendas || []).filter(function (p) { return prendaPuedeEntregarse(p); });
        if (!pend.length) return;
        ObebeAdminDialog.confirm({
            title: '¿Entregar ' + pend.length + ' prenda(s)?',
            message: 'Se bajará stock por cada pieza. No se crearán líneas en Ventas.',
            confirmText: 'Entregar todas',
            cancelText: 'Cancelar',
            variant: 'warn'
        }).then(function (ok) {
            if (!ok) return;
            var chain = Promise.resolve();
            pend.forEach(function (p) {
                chain = chain.then(function () {
                    return ObebeAdminData.entregarPrendaApartadoInventario(p).then(function (res) {
                        if (!res.ok) throw new Error(res.error || 'Error en ' + p.nombre);
                        ObebeApartadosStore.updatePrenda(apartadoId, p.id, {
                            entregada: true,
                            entregadaEn: Date.now()
                        });
                    });
                });
            });
            chain.then(function () {
                if (typeof mount._repintar === 'function') mount._repintar();
                if (typeof mount._onInventarioActualizado === 'function') mount._onInventarioActualizado();
                ObebeAdminDialog.alert({
                    title: 'Entrega registrada',
                    message: 'Stock actualizado sin duplicar ventas.',
                    confirmText: 'Listo'
                });
            }).catch(function (e) {
                if (typeof mount._repintar === 'function') mount._repintar();
                ObebeAdminDialog.alert({
                    title: 'Entrega parcial',
                    message: e.message || String(e),
                    confirmText: 'Ok'
                });
            });
        });
    }

    function ensureAbonoModal() {
        var root = document.getElementById('adminApartadoAbonoModal');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'adminApartadoAbonoModal';
        root.className = 'admin-apartado-modal-root admin-hidden';
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML =
            '<div class="admin-apartado-modal-backdrop" data-ap-modal-dismiss="1"></div>' +
            '<div class="admin-apartado-modal" role="dialog" aria-modal="true">' +
            '<div class="admin-apartado-modal-head">' +
            '<h3 id="adminApartadoAbonoTitulo">Registrar abono</h3>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-apartado-modal-close" data-ap-modal-dismiss="1">×</button></div>' +
            '<form id="adminApartadoAbonoForm" class="admin-apartado-modal-body">' +
            '<p id="adminApartadoAbonoResumen" class="admin-apartado-abono-resumen"></p>' +
            '<div class="admin-field-row">' +
            '<div class="admin-field"><label for="adminApartadoAbonoFecha">Fecha</label>' +
            '<input id="adminApartadoAbonoFechaPick" type="date" class="admin-ap-fecha-cal" required></div>' +
            '<div class="admin-field"><label for="adminApartadoAbonoMonto">Monto del abono</label>' +
            '<input id="adminApartadoAbonoMonto" type="text" inputmode="decimal" placeholder="0" required></div></div>' +
            '<div class="admin-field-row">' +
            selectEquipo('adminApartadoAbonoCuenta', 'Quién tiene el dinero') +
            selectEquipo('adminApartadoAbonoVendedor', 'Vendedor') +
            '</div>' +
            '<p id="adminApartadoAbonoError" class="admin-login-error" role="alert"></p>' +
            '<div class="admin-apartado-modal-actions">' +
            '<button type="button" class="admin-btn admin-btn-danger" data-ap-modal-dismiss="1">Cerrar</button>' +
            '<button type="submit" class="admin-btn admin-btn-primary" id="adminApartadoAbonoSave">Registrar en ventas</button></div></form></div>';
        document.body.appendChild(root);
        root.querySelectorAll('[data-ap-modal-dismiss]').forEach(function (el) {
            el.addEventListener('click', function (ev) {
                ev.preventDefault();
                cerrarAbonoModal();
            });
        });
        document.getElementById('adminApartadoAbonoForm').addEventListener('submit', onSubmitAbono);
        return root;
    }

    function cerrarAbonoModal() {
        abonoApartadoId = null;
        abonoEditPagoId = null;
        var root = document.getElementById('adminApartadoAbonoModal');
        if (!root) return;
        root.classList.add('admin-hidden');
        root.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('admin-apartado-modal-open');
    }

    function pintarTotalEditApartado() {
        var box = document.getElementById('adminApartadoEditTotal');
        var rows = document.getElementById('adminApartadoEditPrendasRows');
        if (!box || !rows) return;
        box.textContent = fmt(totalPrendasForm(rows));
    }

    function ensureEditarApartadoModal() {
        var root = document.getElementById('adminApartadoEditarModal');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'adminApartadoEditarModal';
        root.className = 'admin-apartado-modal-root admin-hidden';
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML =
            '<div class="admin-apartado-modal-backdrop" data-ap-edit-dismiss="1"></div>' +
            '<div class="admin-apartado-modal admin-apartado-modal--wide" role="dialog" aria-modal="true">' +
            '<div class="admin-apartado-modal-head">' +
            '<h3 id="adminApartadoEditarTitulo">Editar apartado</h3>' +
            '<button type="button" class="admin-btn admin-btn-ghost" data-ap-edit-dismiss="1">×</button></div>' +
            '<form id="adminApartadoEditarForm" class="admin-apartado-modal-body">' +
            '<div class="admin-apartado-prendas-block admin-apartado-prendas-block--modal">' +
            htmlBuscadorPrendas('adminApartadoEditBuscar', 'adminApartadoEditBuscarLista') +
            '<div id="adminApartadoEditPrendasRows" class="admin-apartado-edit-prendas-rows"></div>' +
            '<div class="admin-apartado-total-row">' +
            '<span>Total apartado</span>' +
            '<strong id="adminApartadoEditTotal" class="admin-apartado-total-val">' + fmt(0) + '</strong></div></div>' +
            '<p id="adminApartadoEditError" class="admin-login-error" role="alert"></p>' +
            '<div class="admin-apartado-modal-actions">' +
            '<button type="button" class="admin-btn admin-btn-ghost" data-ap-edit-dismiss="1">Cancelar</button>' +
            '<button type="submit" class="admin-btn admin-btn-primary">Guardar cambios</button></div></form></div>';
        document.body.appendChild(root);
        root.querySelectorAll('[data-ap-edit-dismiss]').forEach(function (el) {
            el.addEventListener('click', function (ev) {
                ev.preventDefault();
                cerrarEditarApartado();
            });
        });
        bindBuscadorPrendas('adminApartadoEditBuscar', 'adminApartadoEditBuscarLista', 'adminApartadoEditPrendasRows', pintarTotalEditApartado);
        document.getElementById('adminApartadoEditPrendasRows').addEventListener('input', function (ev) {
            aplicarLimiteCampo(ev.target);
            pintarTotalEditApartado();
        });
        document.getElementById('adminApartadoEditPrendasRows').addEventListener('focusout', function (ev) {
            var cant = ev.target.closest && ev.target.closest('.admin-ap-prenda-cant');
            if (cant && !String(cant.value || '').trim()) cant.value = '1';
        });
        document.getElementById('adminApartadoEditPrendasRows').addEventListener('click', function (ev) {
            var invBtn = ev.target.closest('.admin-ap-prenda-inv');
            if (invBtn) {
                abrirInventarioPicker(invBtn.closest('.admin-apartado-prenda-row'));
                return;
            }
            var btn = ev.target.closest('.admin-ap-prenda-quitar');
            if (!btn) return;
            quitarPrendaRow(btn.closest('.admin-apartado-prenda-row'));
            pintarTotalEditApartado();
        });
        document.getElementById('adminApartadoEditarForm').addEventListener('submit', onSubmitEditarApartado);
        return root;
    }

    function cerrarEditarApartado() {
        editarApartadoId = null;
        var root = document.getElementById('adminApartadoEditarModal');
        if (!root) return;
        root.classList.add('admin-hidden');
        root.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('admin-apartado-modal-open');
    }

    function abrirEditarApartado(apartadoId) {
        var ap = ObebeApartadosStore.getById(apartadoId);
        if (!ap || ObebeApartadosStore.estadoCalculado(ap) !== 'activo') return;
        ensureEditarApartadoModal();
        editarApartadoId = apartadoId;
        var root = document.getElementById('adminApartadoEditarModal');
        document.getElementById('adminApartadoEditarTitulo').textContent = 'Editar apartado · ' + ap.cliente;
        var err = document.getElementById('adminApartadoEditError');
        if (err) err.textContent = '';
        var box = document.getElementById('adminApartadoEditPrendasRows');
        var prendas = (ap.prendas || []).slice();
        box.innerHTML = prendas.map(function (p, i) { return htmlLineaPrenda(p, i); }).join('');
        var buscarEdit = document.getElementById('adminApartadoEditBuscar');
        var listaEdit = document.getElementById('adminApartadoEditBuscarLista');
        if (buscarEdit) buscarEdit.value = '';
        if (listaEdit) {
            listaEdit.innerHTML = '';
            listaEdit._hits = [];
        }
        if (global.ObebeAdminCamposUi) ObebeAdminCamposUi.bindSelectOtros(box);
        pintarTotalEditApartado();
        root.classList.remove('admin-hidden');
        root.setAttribute('aria-hidden', 'false');
        document.body.classList.add('admin-apartado-modal-open');
    }

    function onSubmitEditarApartado(ev) {
        ev.preventDefault();
        if (!editarApartadoId) return;
        var ap = ObebeApartadosStore.getById(editarApartadoId);
        if (!ap) return;
        var err = document.getElementById('adminApartadoEditError');
        if (err) err.textContent = '';
        var rowsEl = document.getElementById('adminApartadoEditPrendasRows');
        var prendas = leerPrendasDelForm(rowsEl);
        var total = totalPrendasForm(rowsEl);
        if (!prendas.length) {
            if (err) err.textContent = 'Agrega al menos un artículo.';
            return;
        }
        if (total <= 0) {
            if (err) err.textContent = 'Indica el precio de cada prenda.';
            return;
        }
        var sinPrecio = prendas.some(function (p) { return !(p.precio > 0); });
        if (sinPrecio) {
            if (err) err.textContent = 'Cada prenda debe tener precio mayor a 0.';
            return;
        }
        var pagado = ObebeApartadosStore.totalPagado(ap);
        function guardarCambios() {
            var stockP = ObebeAdminData.aplicarStockApartado
                ? ObebeAdminData.aplicarStockApartado(ap.prendas || [], prendas)
                : Promise.resolve({ ok: true, prendas: prendas });
            stockP.then(function (res) {
                if (!res || res.ok === false) {
                    if (err) err.textContent = (res && res.error) || 'No se pudo actualizar el stock.';
                    return;
                }
                ObebeApartadosStore.actualizarPrendasApartado(ap.id, res.prendas || prendas, total);
                if (typeof mount._onInventarioActualizado === 'function') mount._onInventarioActualizado();
                cerrarEditarApartado();
                if (typeof mount._repintar === 'function') mount._repintar();
                ObebeAdminDialog.alert({
                    title: 'Apartado actualizado',
                    message: 'Prendas y total guardados (' + fmt(total) + '). El stock ya se ajustó.',
                    confirmText: 'Listo'
                });
            }).catch(function (e) {
                if (err) err.textContent = e.message || String(e);
            });
        }
        if (total + 0.01 < pagado) {
            ObebeAdminDialog.confirm({
                title: 'Total menor que abonos',
                message: 'El nuevo total (' + fmt(total) + ') es menor que lo abonado (' + fmt(pagado) +
                    '). ¿Guardar igual?',
                confirmText: 'Guardar',
                cancelText: 'Cancelar',
                variant: 'warn'
            }).then(function (ok) { if (ok) guardarCambios(); });
            return;
        }
        ObebeAdminDialog.confirm({
            title: '¿Guardar cambios?',
            message: 'Se actualizarán las prendas y el total a ' + fmt(total) + '.',
            confirmText: 'Guardar',
            cancelText: 'Cancelar',
            variant: 'warn'
        }).then(function (ok) { if (ok) guardarCambios(); });
    }

    function abrirAbonoModal(apartadoId, opts) {
        opts = opts || {};
        var ap = ObebeApartadosStore.getById(apartadoId);
        if (!ap) return;
        ensureAbonoModal();
        abonoApartadoId = apartadoId;
        abonoEditPagoId = null;
        var root = document.getElementById('adminApartadoAbonoModal');
        var pend = ObebeApartadosStore.saldoPendiente(ap);
        document.getElementById('adminApartadoAbonoTitulo').textContent = 'Abono · ' + ap.cliente;
        document.getElementById('adminApartadoAbonoResumen').innerHTML =
            'Pendiente: <strong>' + fmt(pend) + '</strong> de ' + fmt(ap.totalAPagar);
        var pickHoy = document.getElementById('adminApartadoAbonoFechaPick');
        if (pickHoy) pickHoy.value = hoyIsoDate();
        document.getElementById('adminApartadoAbonoMonto').value = '';
        document.getElementById('adminApartadoAbonoError').textContent = '';
        var vendDef = opts.vendedorDefault || '';
        if (EQUIPO.indexOf(vendDef) < 0) vendDef = '';
        var selC = document.getElementById('adminApartadoAbonoCuenta');
        var selV = document.getElementById('adminApartadoAbonoVendedor');
        var btnSave = document.getElementById('adminApartadoAbonoSave');
        if (selC) selC.value = '';
        if (selV) selV.value = vendDef;
        if (btnSave) btnSave.textContent = 'Registrar en ventas';
        root.classList.remove('admin-hidden');
        root.setAttribute('aria-hidden', 'false');
        document.body.classList.add('admin-apartado-modal-open');
        document.getElementById('adminApartadoAbonoMonto').focus();
    }

    function pagoPorId(ap, pagoId) {
        var pagos = (ap && ap.pagos) || [];
        var i;
        for (i = 0; i < pagos.length; i++) {
            var pid = pagos[i].id || ('idx-' + i);
            if (pid === pagoId) return pagos[i];
        }
        return null;
    }

    function ventaDePago(pago) {
        var id = parseInt(pago && pago.ventaId, 10);
        if (!id || !ObebeAdminData.getEstado) return null;
        var ventas = (ObebeAdminData.getEstado().ventas || []);
        var i;
        for (i = 0; i < ventas.length; i++) {
            if (parseInt(ventas[i].filaSheet, 10) === id) return ventas[i];
        }
        return null;
    }

    function abrirEditarAbono(apartadoId, pagoId) {
        var ap = ObebeApartadosStore.getById(apartadoId);
        if (!ap) return;
        var pago = pagoPorId(ap, pagoId);
        if (!pago) return;
        ensureAbonoModal();
        abonoApartadoId = apartadoId;
        abonoEditPagoId = pagoId;
        var root = document.getElementById('adminApartadoAbonoModal');
        document.getElementById('adminApartadoAbonoTitulo').textContent = 'Editar abono · ' + ap.cliente;
        document.getElementById('adminApartadoAbonoResumen').innerHTML =
            'Monto actual: <strong>' + fmt(pago.monto) + '</strong>';
        var pick = document.getElementById('adminApartadoAbonoFechaPick');
        if (pick) pick.value = rawFechaToIso(pago.fechaRaw) || hoyIsoDate();
        document.getElementById('adminApartadoAbonoMonto').value = pago.monto != null ? String(pago.monto) : '';
        document.getElementById('adminApartadoAbonoError').textContent = '';
        var selC = document.getElementById('adminApartadoAbonoCuenta');
        var selV = document.getElementById('adminApartadoAbonoVendedor');
        var btnSave = document.getElementById('adminApartadoAbonoSave');
        if (selC) selC.value = EQUIPO.indexOf(pago.cuenta) >= 0 ? pago.cuenta : '';
        if (selV) selV.value = EQUIPO.indexOf(pago.vendedor) >= 0 ? pago.vendedor : '';
        if (btnSave) btnSave.textContent = 'Guardar cambios';
        root.classList.remove('admin-hidden');
        root.setAttribute('aria-hidden', 'false');
        document.body.classList.add('admin-apartado-modal-open');
        document.getElementById('adminApartadoAbonoMonto').focus();
    }

    function guardarEdicionAbono(ap, pago, err) {
        var pagoId = abonoEditPagoId;
        var prev = pagoPorId(ap, pagoId);
        if (!prev) {
            if (err) err.textContent = 'No se encontró el abono.';
            return;
        }
        var editado = {
            fechaRaw: pago.fechaRaw,
            monto: pago.monto,
            cuenta: pago.cuenta,
            vendedor: pago.vendedor,
            ventaId: prev.ventaId || 0
        };
        ObebeAdminDialog.confirm({
            title: '¿Estás seguro?',
            message: 'Se guardarán los cambios de este abono (' + fmt(pago.monto) + ').',
            confirmText: 'Guardar',
            cancelText: 'Cancelar',
            variant: 'warn',
            cancelDanger: true
        }).then(function (ok) {
            if (!ok) return;
            var ventaPrev = ventaDePago(prev);
            ObebeAdminData.editarAbonoApartado(ap, editado, ventaPrev).then(function (res) {
                if (!res || res.ok === false) {
                    if (err) err.textContent = (res && res.error) || 'No se pudo guardar.';
                    return;
                }
                ObebeApartadosStore.actualizarPago(ap.id, pagoId, editado);
                cerrarAbonoModal();
                if (typeof mount._repintar === 'function') mount._repintar();
                if (typeof mount._onVentasActualizada === 'function') mount._onVentasActualizada(res);
                ObebeAdminDialog.alert({
                    title: 'Abono actualizado',
                    message: 'Quedó en ' + fmt(editado.monto) + ' · ' + editado.fechaRaw + '.',
                    confirmText: 'Listo'
                });
            }).catch(function (e) {
                if (err) err.textContent = e.message || String(e);
            });
        });
    }

    function onSubmitAbono(ev) {
        ev.preventDefault();
        if (!abonoApartadoId) return;
        var ap = ObebeApartadosStore.getById(abonoApartadoId);
        if (!ap) return;
        var err = document.getElementById('adminApartadoAbonoError');
        var monto = ObebeApartadosStore.parseMonto((document.getElementById('adminApartadoAbonoMonto') || {}).value);
        var cuenta = (document.getElementById('adminApartadoAbonoCuenta') || {}).value || '';
        var vendedor = (document.getElementById('adminApartadoAbonoVendedor') || {}).value || '';
        var fechaIso = ((document.getElementById('adminApartadoAbonoFechaPick') || {}).value || '').trim();
        var fechaRaw = isoFechaToRaw(fechaIso) || hoyRaw();
        if (abonoEditPagoId) {
            if (monto <= 0) {
                if (err) err.textContent = 'Indica cuánto te pagaron.';
                return;
            }
            if (EQUIPO.indexOf(cuenta) < 0) {
                if (err) err.textContent = 'Elige quién tiene el dinero (Ugo, Daniel o Fer).';
                return;
            }
            if (EQUIPO.indexOf(vendedor) < 0) {
                if (err) err.textContent = 'Elige vendedor (Ugo, Daniel o Fer).';
                return;
            }
            guardarEdicionAbono(ap, { monto: monto, cuenta: cuenta, vendedor: vendedor, fechaRaw: fechaRaw }, err);
            return;
        }
        if (monto <= 0) {
            if (err) err.textContent = 'Indica cuánto te pagaron.';
            return;
        }
        if (EQUIPO.indexOf(cuenta) < 0) {
            if (err) err.textContent = 'Elige quién tiene el dinero (Ugo, Daniel o Fer).';
            return;
        }
        if (EQUIPO.indexOf(vendedor) < 0) {
            if (err) err.textContent = 'Elige vendedor (Ugo, Daniel o Fer).';
            return;
        }
        var pend = ObebeApartadosStore.saldoPendiente(ap);
        function confirmarYRegistrar() {
            ObebeAdminDialog.confirm({
                title: '¿Estás seguro?',
                message: 'Se registrará un abono de ' + fmt(monto) + ' en Ventas (tipo Apartado).',
                confirmText: 'Registrar en ventas',
                cancelText: 'Cancelar',
                variant: 'warn',
                cancelDanger: true
            }).then(function (ok) {
                if (!ok) return;
                ejecutarAbono(ap, { monto: monto, cuenta: cuenta, vendedor: vendedor, fechaRaw: fechaRaw }, err);
            });
        }
        if (monto > pend + 0.01) {
            ObebeAdminDialog.confirm({
                title: '¿Estás seguro?',
                message: 'El abono (' + fmt(monto) + ') supera lo pendiente (' + fmt(pend) + '). ¿Registrar igual en Ventas?',
                confirmText: 'Sí, registrar',
                cancelText: 'Cancelar',
                variant: 'warn',
                cancelDanger: true
            }).then(function (ok) {
                if (ok) confirmarYRegistrar();
            });
            return;
        }
        confirmarYRegistrar();
    }

    function ejecutarAbono(ap, pago, errEl) {
        ObebeAdminData.registrarAbonoApartado(ap, pago).then(function (res) {
            if (!res.ok) {
                if (errEl) errEl.textContent = res.error || 'Error al registrar venta.';
                return;
            }
            ObebeApartadosStore.agregarPago(ap.id, {
                fechaRaw: pago.fechaRaw,
                monto: pago.monto,
                cuenta: pago.cuenta,
                vendedor: pago.vendedor,
                ventaId: res.ventaId || 0
            });
            cerrarAbonoModal();
            if (typeof mount._repintar === 'function') mount._repintar();
            if (typeof mount._onVentasActualizada === 'function') {
                mount._onVentasActualizada(res);
            }
            var extra = res.soloLocal
                ? ' Guardado localmente; configura Supabase o Apps Script para sincronizar ventas.'
                : ' El abono ya suma en Ventas (tipo Apartado).';
            ObebeAdminDialog.alert({
                title: 'Abono registrado',
                message: fmt(pago.monto) + ' de ' + ap.cliente + '.' + extra,
                confirmText: 'Listo'
            });
        }).catch(function (e) {
            if (errEl) errEl.textContent = e.message || String(e);
        });
    }

    function mount(container, opts) {
        opts = opts || {};
        mount._onVentasActualizada = opts.onVentasActualizada;
        mount._onInventarioActualizado = opts.onInventarioActualizado;
        var vendedorDefault = opts.vendedor || '';
        clientesLista = (opts.clientes || []).slice().sort(function (a, b) {
            return String(a.nombre).localeCompare(String(b.nombre), 'es');
        });
        getFilasInv = function () {
            var raw = opts.getFilas ? opts.getFilas() : (opts.filas || []);
            return Array.isArray(raw) ? raw : [];
        };
        if (!mount._hookEarlyApart) {
            mount._hookEarlyApart = true;
            document.addEventListener('obebe-compras-early-access', function () {
                var root = document.getElementById('adminApartadoInvModal');
                if (root && !root.classList.contains('admin-hidden')) {
                    pintarListaInventarioPicker();
                }
            });
        }
        tipoCliente = clientesLista.length ? 'existente' : 'nuevo';
        clienteSeleccionadoId = '';

        function pintarLista() {
            var list = ObebeApartadosStore.listar(filtroEstado);
            var el = document.getElementById('adminApartadosLista');
            if (!el) return;
            if (!list.length) {
                el.innerHTML = '<p class="admin-muted-text" style="padding:1rem">No hay apartados en esta vista.</p>';
                return;
            }
            el.innerHTML = list.map(htmlTarjetaApartado).join('');
        }

        function pintarFiltros() {
            container.querySelectorAll('[data-ap-filtro]').forEach(function (btn) {
                btn.classList.toggle('active', btn.getAttribute('data-ap-filtro') === filtroEstado);
            });
        }

        mount._repintar = function () {
            pintarLista();
        };

        container.innerHTML =
            '<div class="admin-apartados-layout">' +
            '<div class="admin-panel admin-apartados-panel-nuevo">' +
            '<div class="admin-panel-head"><h3>Nuevo apartado</h3></div>' +
            '<form id="adminApartadoNuevoForm" class="admin-apartados-form">' +
            '<div class="admin-venta-retail-cliente">' +
            '<div class="admin-ap-cliente-fila">' +
            '<div class="admin-ped-genero-btns">' +
            '<button type="button" class="admin-ped-genero-btn admin-ap-tipo-btn" data-tipo="existente">Cliente existente</button>' +
            '<button type="button" class="admin-ped-genero-btn admin-ap-tipo-btn" data-tipo="nuevo">Cliente nuevo</button></div>' +
            '<div id="adminApartadoPanelExistente" class="admin-ap-cliente-pick">' +
            '<select id="adminApartadoClienteSelect" class="admin-venta-pago-select" aria-label="Cliente">' + opcionesClientesExistentes() + '</select></div></div>' +
            '<div id="adminApartadoClienteResumen"></div>' +
            '<div id="adminApartadoPanelNuevo" class="admin-venta-retail-panel admin-hidden">' +
            '<div class="admin-ap-nuevo-fila">' +
            '<div class="admin-field"><label for="adminApartadoNombreNuevo">Nombre</label>' +
            '<input id="adminApartadoNombreNuevo" type="text" placeholder="Nombre completo"></div>' +
            '<div class="admin-field"><label for="adminApartadoTelNuevo">Teléfono <span class="admin-label-opt">(opc.)</span></label>' +
            '<input id="adminApartadoTelNuevo" type="text"></div>' +
            '<div class="admin-field admin-field-select-otro"><label>Red <span class="admin-label-opt">(opc.)</span></label>' +
            (global.ObebeAdminCamposUi ? global.ObebeAdminCamposUi.htmlRedSocialField(
                'adminApartadoRedNuevoSelect', 'adminApartadoRedNuevoOtro', ''
            ) : '') + '</div>' +
            '<div class="admin-field admin-field-grow"><label for="adminApartadoLinkNuevo">Link <span class="admin-label-opt">(opc.)</span></label>' +
            '<input id="adminApartadoLinkNuevo" type="text"></div></div></div></div>' +
            '<div class="admin-apartado-prendas-block">' +
            '<div class="admin-apartado-prendas-head"><h4>Prendas del apartado</h4></div>' +
            '<div class="admin-ap-prendas-toolbar">' +
            '<div class="admin-ap-buscar">' +
            '<label for="adminApartadoBuscar">Agregar artículo</label>' +
            '<input type="search" id="adminApartadoBuscar" class="admin-search" maxlength="60" placeholder="Nombre o #ref" autocomplete="off"></div>' +
            '<div class="admin-field admin-ap-notas"><label for="adminApartadoNotas">Notas</label>' +
            '<input id="adminApartadoNotas" type="text" maxlength="100" placeholder="Entrega estimada, ubicación de piezas…"></div>' +
            '<div class="admin-apartado-total-row">' +
            '<span class="admin-muted-text">Total a pagar</span>' +
            '<strong id="adminApartadoTotalDisplay" class="admin-apartado-total-val">' + fmt(0) + '</strong></div></div>' +
            '<div id="adminApartadoBuscarLista" class="admin-ap-buscar-lista"></div>' +
            '<div id="adminApartadoPrendasRows"></div></div>' +
            '<div class="admin-apartado-anticipo">' +
            '<h4>Anticipo <span class="admin-label-opt">(opcional)</span></h4>' +
            '<div class="admin-ap-anticipo-fila">' +
            '<div class="admin-field"><label for="adminApartadoAnticipoFecha">Fecha</label>' +
            '<input id="adminApartadoAnticipoFecha" type="date" value="' + esc(hoyIsoDate()) + '"></div>' +
            '<div class="admin-field"><label for="adminApartadoAnticipoMonto">Monto</label>' +
            '<input id="adminApartadoAnticipoMonto" type="text" inputmode="decimal" maxlength="5" placeholder="0" autocomplete="off"></div>' +
            selectEquipo('adminApartadoAnticipoCuenta', 'Quién tiene el dinero') +
            selectEquipo('adminApartadoAnticipoVendedor', 'Vendedor') +
            '</div></div>' +
            '<p id="adminApartadoFormError" class="admin-login-error" role="alert"></p>' +
            '<div class="admin-ap-guardar"><button type="submit" class="admin-btn admin-btn-primary">Guardar apartado</button></div></form></div>' +
            '<div class="admin-panel admin-apartados-panel-lista">' +
            '<div class="admin-panel-head admin-panel-head--ventas-reg">' +
            '<h3>Apartados</h3>' +
            '<div class="admin-panel-head-actions admin-apartado-filtros">' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm active" data-ap-filtro="activo">Activos</button>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-ap-filtro="completado">Liquidados</button>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-ap-filtro="cancelado">Cancelados</button>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-ap-filtro="todos">Todos</button></div></div>' +
            '<div id="adminApartadosLista" class="admin-apartados-lista"></div></div></div>';

        var sesionLista = (mount._sesionLista = (mount._sesionLista || 0) + 1);
        pintarLista();
        var syncApartadosP = (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.syncApartados)
            ? ObebeAdminModulosCloud.syncApartados()
            : Promise.resolve();
        syncApartadosP.finally(function () {
            if (mount._sesionLista !== sesionLista) return;
            if (!document.getElementById('adminApartadosLista')) return;
            pintarLista();
        });
        pintarFiltros();
        actualizarPanelClienteApartado(container);
        pintarResumenClienteApartado();
        if (global.ObebeAdminCamposUi) global.ObebeAdminCamposUi.bindSelectOtros(container);
        pintarTotalApartadoForm();

        container.addEventListener('click', function (ev) {
            var tipoBtn = ev.target.closest('.admin-ap-tipo-btn');
            if (tipoBtn) {
                tipoCliente = tipoBtn.getAttribute('data-tipo') || 'existente';
                actualizarPanelClienteApartado(container);
                return;
            }
        });
        var selCli = document.getElementById('adminApartadoClienteSelect');
        if (selCli) {
            selCli.addEventListener('change', function () {
                clienteSeleccionadoId = selCli.value || '';
                pintarResumenClienteApartado();
            });
        }

        bindBuscadorPrendas('adminApartadoBuscar', 'adminApartadoBuscarLista', 'adminApartadoPrendasRows', pintarTotalApartadoForm);

        document.getElementById('adminApartadoPrendasRows').addEventListener('input', function (ev) {
            aplicarLimiteCampo(ev.target);
            pintarTotalApartadoForm();
        });
        document.getElementById('adminApartadoPrendasRows').addEventListener('focusout', function (ev) {
            var cant = ev.target.closest && ev.target.closest('.admin-ap-prenda-cant');
            if (cant && !String(cant.value || '').trim()) {
                cant.value = '1';
                pintarTotalApartadoForm();
            }
        });
        var montoAnt = document.getElementById('adminApartadoAnticipoMonto');
        if (montoAnt) {
            montoAnt.addEventListener('input', function () { aplicarLimiteCampo(montoAnt); });
        }

        document.getElementById('adminApartadoPrendasRows').addEventListener('click', function (ev) {
            var invBtn = ev.target.closest('.admin-ap-prenda-inv');
            if (invBtn) {
                abrirInventarioPicker(invBtn.closest('.admin-apartado-prenda-row'));
                return;
            }
            var btn = ev.target.closest('.admin-ap-prenda-quitar');
            if (!btn) return;
            quitarPrendaRow(btn.closest('.admin-apartado-prenda-row'));
            pintarTotalApartadoForm();
        });

        document.getElementById('adminApartadoNuevoForm').addEventListener('submit', function (ev) {
            ev.preventDefault();
            var err = document.getElementById('adminApartadoFormError');
            if (err) err.textContent = '';
            var metaCli = leerClienteFormulario();
            var rowsEl = document.getElementById('adminApartadoPrendasRows');
            var prendas = leerPrendasDelForm(rowsEl);
            var total = totalPrendasForm(rowsEl);
            if (!metaCli.cliente) {
                if (err) err.textContent = tipoCliente === 'nuevo' ? 'Escribe el nombre del cliente.' : 'Selecciona un cliente.';
                return;
            }
            if (!prendas.length) {
                if (err) err.textContent = 'Agrega al menos un artículo.';
                return;
            }
            if (total <= 0) {
                if (err) err.textContent = 'Indica el precio de cada prenda (el total se calcula solo).';
                return;
            }
            var sinPrecio = prendas.some(function (p) { return !(p.precio > 0); });
            if (sinPrecio) {
                if (err) err.textContent = 'Cada prenda debe tener precio mayor a 0.';
                return;
            }
            var anticipo = ObebeApartadosStore.parseMonto((document.getElementById('adminApartadoAnticipoMonto') || {}).value);
            var cuentaAnt = (document.getElementById('adminApartadoAnticipoCuenta') || {}).value || '';
            var vendAnt = (document.getElementById('adminApartadoAnticipoVendedor') || {}).value || '';
            var fechaAntIso = (document.getElementById('adminApartadoAnticipoFecha') || {}).value || '';
            if (anticipo > 0) {
                if (anticipo > total + 0.01) {
                    if (err) err.textContent = 'El anticipo no puede ser mayor al total.';
                    return;
                }
                if (EQUIPO.indexOf(cuentaAnt) < 0) {
                    if (err) err.textContent = 'Para el anticipo elige quién tiene el dinero.';
                    return;
                }
                if (EQUIPO.indexOf(vendAnt) < 0) {
                    if (err) err.textContent = 'Para el anticipo elige el vendedor.';
                    return;
                }
            }
            var msgGuardar = '¿Guardar este apartado para ' + metaCli.cliente + ' por ' + fmt(total) + '?';
            if (anticipo > 0) msgGuardar += ' Se registrará un anticipo de ' + fmt(anticipo) + ' en Ventas.';
            ObebeAdminDialog.confirm({
                title: '¿Estás seguro?',
                message: msgGuardar,
                confirmText: 'Guardar apartado',
                cancelText: 'Cancelar',
                variant: 'warn',
                cancelDanger: true
            }).then(function (ok) {
                if (!ok) return;
            var stockP = ObebeAdminData.aplicarStockApartado
                ? ObebeAdminData.aplicarStockApartado([], prendas)
                : Promise.resolve({ ok: true, prendas: prendas });
            stockP.then(function (stockRes) {
                if (!stockRes || stockRes.ok === false) {
                    if (err) err.textContent = (stockRes && stockRes.error) || 'No se pudo bajar el stock.';
                    return;
                }
                if (typeof mount._onInventarioActualizado === 'function') mount._onInventarioActualizado();
            var ap = ObebeApartadosStore.crearApartado({
                cliente: metaCli.cliente,
                clienteId: metaCli.clienteId,
                totalAPagar: total,
                prendas: stockRes.prendas || prendas,
                telefono: metaCli.telefono,
                redSocial: metaCli.redSocial,
                link: metaCli.link,
                notas: (document.getElementById('adminApartadoNotas') || {}).value || ''
            });
            function terminarCreacion(extraMsg) {
            document.getElementById('adminApartadoNuevoForm').reset();
            var fechaIn = document.getElementById('adminApartadoAnticipoFecha');
            if (fechaIn) fechaIn.value = hoyIsoDate();
            clienteSeleccionadoId = '';
            document.getElementById('adminApartadoPrendasRows').innerHTML = '';
            var buscarNuevo = document.getElementById('adminApartadoBuscar');
            var listaNuevo = document.getElementById('adminApartadoBuscarLista');
            if (buscarNuevo) buscarNuevo.value = '';
            if (listaNuevo) {
                listaNuevo.innerHTML = '';
                listaNuevo._hits = [];
            }
            if (global.ObebeAdminCamposUi) global.ObebeAdminCamposUi.bindSelectOtros(container);
            pintarTotalApartadoForm();
            actualizarPanelClienteApartado(container);
            pintarResumenClienteApartado();
            filtroEstado = 'activo';
            pintarFiltros();
            pintarLista();
            ObebeAdminDialog.alert({
                title: 'Apartado guardado',
                message: extraMsg || 'Ya puedes registrar más abonos; cada uno sumará en Ventas.',
                confirmText: 'Listo'
            });
            }
            if (!(anticipo > 0) || !ap) {
                terminarCreacion();
                return;
            }
            var pago = {
                monto: anticipo,
                cuenta: cuentaAnt,
                vendedor: vendAnt,
                fechaRaw: isoFechaToRaw(fechaAntIso) || hoyRaw()
            };
            ObebeAdminData.registrarAbonoApartado(ap, pago).then(function (res) {
                if (!res || !res.ok) {
                    terminarCreacion('El apartado se guardó, pero el anticipo no se registró: ' +
                        ((res && res.error) || 'error'));
                    return;
                }
                ObebeApartadosStore.agregarPago(ap.id, {
                    fechaRaw: pago.fechaRaw,
                    monto: pago.monto,
                    cuenta: pago.cuenta,
                    vendedor: pago.vendedor,
                    ventaId: res.ventaId || 0
                });
                if (typeof mount._onVentasActualizada === 'function') mount._onVentasActualizada(res);
                terminarCreacion('Anticipo de ' + fmt(anticipo) + ' registrado en Ventas.');
            }).catch(function (e) {
                terminarCreacion('El apartado se guardó, pero el anticipo falló: ' + (e.message || e));
            });
            }).catch(function (e) {
                if (err) err.textContent = e.message || String(e);
            });
            });
        });

        container.addEventListener('click', function (ev) {
            var fbtn = ev.target.closest('[data-ap-filtro]');
            if (fbtn) {
                filtroEstado = fbtn.getAttribute('data-ap-filtro') || 'activo';
                pintarFiltros();
                pintarLista();
                return;
            }
            var editP = ev.target.closest('[data-ap-editar-pago]');
            if (editP) {
                ev.preventDefault();
                abrirEditarAbono(editP.getAttribute('data-ap-editar-pago'), editP.getAttribute('data-pago-id'));
                return;
            }
            var editAp = ev.target.closest('[data-ap-editar]');
            if (editAp) {
                abrirEditarApartado(editAp.getAttribute('data-ap-editar'));
                return;
            }
            var abono = ev.target.closest('[data-ap-abono]');
            if (abono) {
                abrirAbonoModal(abono.getAttribute('data-ap-abono'), { vendedorDefault: vendedorDefault });
                return;
            }
            var desliq = ev.target.closest('[data-ap-desliquidar]');
            if (desliq) {
                var idDq = desliq.getAttribute('data-ap-desliquidar');
                ObebeAdminDialog.confirm({
                    title: '¿Estás seguro?',
                    message: 'El apartado volverá a estado activo (aunque ya esté pagado).',
                    confirmText: 'Desliquidar',
                    cancelText: 'Cancelar',
                    variant: 'warn',
                    cancelDanger: true
                }).then(function (ok) {
                    if (!ok) return;
                    ObebeApartadosStore.desliquidar(idDq);
                    pintarLista();
                });
                return;
            }
            var del = ev.target.closest('[data-ap-borrar]');
            if (del) {
                var idD = del.getAttribute('data-ap-borrar');
                ObebeAdminDialog.confirm({
                    title: '¿Estás seguro?',
                    message: 'Se elimina de este panel y de la copia en línea. Las ventas de abonos se mantienen.',
                    confirmText: 'Sí, eliminar',
                    cancelText: 'Volver',
                    variant: 'danger',
                    cancelDanger: false
                }).then(function (ok) {
                    if (!ok) return;
                    var apDel = ObebeApartadosStore.getById(idD);
                    var stockP = (apDel && ObebeAdminData.aplicarStockApartado)
                        ? ObebeAdminData.aplicarStockApartado(apDel.prendas || [], [])
                        : Promise.resolve({ ok: true });
                    stockP.then(function (res) {
                        if (!res || res.ok === false) {
                            ObebeAdminDialog.alert({
                                title: 'No se pudo eliminar',
                                message: (res && res.error) || 'No se pudo devolver el stock.',
                                confirmText: 'Listo'
                            });
                            return;
                        }
                        ObebeApartadosStore.removeApartado(idD);
                        if (typeof mount._onInventarioActualizado === 'function') mount._onInventarioActualizado();
                        pintarLista();
                    });
                });
            }
        });
    }

    if (!global.__obebeApartadoInvBodyBound) {
        global.__obebeApartadoInvBodyBound = true;
        document.body.addEventListener('click', function (ev) {
            var pick = ev.target.closest('.admin-ap-inv-pick');
            if (!pick || !inventarioPickRowEl) return;
            if (!ev.target.closest('#adminApartadoInvModal')) return;
            inventarioPickSelected = {
                invId: pick.getAttribute('data-inv-id'),
                filaSheet: pick.getAttribute('data-fila')
            };
            pintarListaInventarioPicker();
        });
    }

    global.ObebeAdminApartados = { mount: mount };
})(window);
