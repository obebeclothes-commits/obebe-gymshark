(function (global) {
    'use strict';

    var COL_FOTO = 9;
    var COL_AUDITORIA_DEFAULT = 25;
    /** Columna AA · texto "Apartado" (o cliente mayoreo legacy). */
    var COL_CLIENTE_MAYOREO = 26;
    var COL_AA_APARTADO = 26;
    /** Columna AB · piezas apartadas (resto sí sale en la web). */
    var COL_AB_APARTADO = 27;
    var ETIQUETA_APARTADO_GENERICO = 'APARTADO';
    var ZONA_COMPRAS = 'compras';
    var filas = [];
    var filtroCompras = '';
    var ordenAuditoria = null;
    var editandoZona = null;
    var snapshotEdicionCompras = null;
    var huboCambiosEnEdicion = false;
    var mountSesion = 0;
    var aviso = '';
    var avisoTimer = null;
    var subiendo = false;
    var syncEstado = { estado: 'idle', msg: '' };
    /* Apartados (AA/AB) elegidos en modo Editar: se aplican solo al pulsar Guardar. */
    var apartadosPendientes = {};

    function colAuditoria() {
        if (global.ObebeInventarioColumnas && ObebeInventarioColumnas.COL_AUDITORIA != null) {
            return ObebeInventarioColumnas.COL_AUDITORIA;
        }
        var idx = idxCols();
        return idx.auditoria != null ? idx.auditoria : COL_AUDITORIA_DEFAULT;
    }

    function esColumnaAuditoria(c) {
        return c === colAuditoria();
    }

    function actualizarBadgeSyncDom() {
        if (typeof document === 'undefined') return;
        var el = document.getElementById('adminComprasSyncBadge');
        if (!el) return;
        var est = syncEstado.estado || 'idle';
        el.setAttribute('data-state', est);
        if (!syncEstado.msg) {
            el.textContent = 'Autoguardado activo';
            el.title = 'Todo cambio en Auditoría o Editar se guarda solo en este navegador y en Supabase.';
            return;
        }
        el.textContent = syncEstado.msg;
        el.title = est === 'error'
            ? 'Clic para reintentar subida a Supabase'
            : 'Estado de sincronización en la nube';
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('obebe-compras-sync-status', function (ev) {
            var d = (ev && ev.detail) || {};
            var hora = '';
            try {
                var dt = new Date(d.ts || Date.now());
                hora = ' ' + String(dt.getHours()).padStart(2, '0') + ':' +
                    String(dt.getMinutes()).padStart(2, '0') + ':' +
                    String(dt.getSeconds()).padStart(2, '0');
            } catch (e) { /* ignore */ }
            syncEstado = {
                estado: d.estado || 'idle',
                msg: d.estado === 'saved' ? ('Guardado en nube ✓' + hora) : (d.msg || '')
            };
            actualizarBadgeSyncDom();
        });
    }

    function setAvisoTemporal(msg, root, ms) {
        aviso = msg || '';
        if (avisoTimer) {
            clearTimeout(avisoTimer);
            avisoTimer = null;
        }
        if (root) pintar(root);
        if (!msg) return;
        avisoTimer = setTimeout(function () {
            aviso = '';
            avisoTimer = null;
            if (root) pintar(root);
        }, ms || 4000);
    }

    function htmlSelectApartadoPiezas(f, qty, maxStock, editActivo) {
        var pend = apartadosPendientes[f.id];
        if (editActivo && pend) qty = parseInt(pend.qty, 10) || 0;
        var cur = qty > 0 ? qty : 0;
        var max = Math.max(0, Math.floor(maxStock || 0), cur);
        var opts = '<option value="">0</option>';
        var i;
        for (i = 1; i <= max; i++) {
            opts += '<option value="' + i + '"' + (cur === i ? ' selected' : '') + '>' + i + '</option>';
        }
        return '<td class="admin-compras-apartado-td">' +
            '<select class="admin-compras-apartado-qty" data-id="' + esc(f.id) + '"' +
            (max < 1 || !editActivo ? ' disabled' : '') +
            ' title="' + (editActivo ? 'Piezas apartadas (máx. ' + max + ')' : 'Pulsa Editar para modificar') + '">' + opts + '</select></td>';
    }

    function esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/"/g, '&quot;');
    }

    function numCelda(v) {
        var t = String(v || '').trim();
        if (!t) return 0;
        t = t.replace(/\$/g, '').replace(/\s/g, '');
        if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
        else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
        else t = t.replace(/,/g, '');
        t = t.replace(/[^\d.-]/g, '');
        var n = parseFloat(t);
        return isNaN(n) ? 0 : n;
    }

    function esVacioONa(val) {
        var s = String(val == null ? '' : val).trim();
        if (!s) return true;
        var u = s.toUpperCase().replace(/\s/g, '');
        return u === 'NA' || u === 'N/A' || u === '—' || s === '-';
    }

    function cfgCotizador() {
        if (global.ObebeCotizadorStore && ObebeCotizadorStore.leer) return ObebeCotizadorStore.leer();
        if (global.ObebeCotizadorFormula && ObebeCotizadorFormula.normalizarConfig) {
            return ObebeCotizadorFormula.normalizarConfig(global.OBEBE_COTIZADOR_DEFAULTS || {});
        }
        return { factorUsd: 1.085, valorDolar: 18.9, envio: 40, margen: 0.3 };
    }

    function cotizarRetailDesdeUsd(usd) {
        if (!(usd > 0)) return 0;
        if (global.ObebeCotizadorFormula && ObebeCotizadorFormula.cotizarUsd) {
            return ObebeCotizadorFormula.cotizarUsd(usd, cfgCotizador(), { conEnvio: true });
        }
        return 0;
    }

    function usdDesdeCeldas(celdas, idx) {
        var colBruto = idx.costoBruto != null ? idx.costoBruto : 11;
        var colNeto = idx.costoNeto != null ? idx.costoNeto : 12;
        var bruto = numCelda(celdas[colBruto]);
        if (bruto > 0) return bruto;
        var neto = numCelda(celdas[colNeto]);
        var colPrecio = idx.precio != null ? idx.precio : 7;
        var retail = numCelda(celdas[colPrecio]);
        if (neto > 0 && (retail <= 0 || neto < retail * 0.2)) return neto;
        return 0;
    }

    function netoMxnDesdeRetail(retail) {
        if (!(retail > 0)) return 0;
        return Math.round(retail / 1.3);
    }

    function celdaNetoPareceUsd(neto, retail) {
        if (!(neto > 0)) return true;
        if (!(retail > 0)) return neto > 0 && neto < 500;
        return neto < retail * 0.25 && neto < 500;
    }

    function esErrorCeldaMargen(val) {
        var u = String(val || '').trim().toUpperCase();
        return u.indexOf('#VALUE') >= 0 || u.indexOf('#REF') >= 0 || u.indexOf('#DIV') >= 0;
    }

    function precioRetailFila(f) {
        var idx = idxCols();
        var col = idx.precio != null ? idx.precio : 7;
        return numCelda(f.celdas && f.celdas[col]);
    }

    function costoNetoMxnFila(f) {
        var idx = idxCols();
        var col = idx.costoNeto != null ? idx.costoNeto : 12;
        return numCelda(f.celdas && f.celdas[col]);
    }

    function margenPctFila(f) {
        var retail = precioRetailFila(f);
        if (retail <= 0) return '';
        var costo = costoNetoMxnFila(f);
        if (costo <= 0) costo = netoMxnDesdeRetail(retail);
        var pct = Math.round(((retail - costo) / costo) * 100);
        return isFinite(pct) ? pct + '%' : '';
    }

    function valorCeldaMostrar(f, colIdx, val) {
        var idx = idxCols();
        var colCosto = idx.costoNeto != null ? idx.costoNeto : 12;
        var colMargen = idx.margen != null ? idx.margen : 14;
        if (colIdx === colMargen) {
            if (esErrorCeldaMargen(val) || esVacioONa(val)) {
                var calc = margenPctFila(f);
                return calc || '30%';
            }
            var sMargen = String(val).trim();
            if (/^\d+([.,]\d+)?$/.test(sMargen)) return Math.round(numCelda(sMargen)) + '%';
            return val;
        }
        if (!esVacioONa(val)) return val;
        if (colIdx === colCosto) {
            var retail = precioRetailFila(f);
            if (!retail) return val;
            var neto = netoMxnDesdeRetail(retail);
            return ObebeAdminData.formatoMoney ? ObebeAdminData.formatoMoney(neto) : String(neto);
        }
        return val;
    }

    function fmtMoney(n) {
        if (!(n > 0)) return '';
        return ObebeAdminData.formatoMoney ? ObebeAdminData.formatoMoney(n) : String(Math.round(n));
    }

    function idxCols() {
        var Ui = global.ObebeAdminCamposUi;
        if (Ui && Ui.idxInventarioAdmin) return Ui.idxInventarioAdmin();
        return ObebeAdminData.idxInventario ? ObebeAdminData.idxInventario() : {
            imagen: 0, nombre: 1, stock: 2, talla: 3, color: 4, tipo: 5, marca: 6, precio: 7, total: 8
        };
    }

    function filasInventarioCatalogo() {
        var st = ObebeAdminData.getEstado ? ObebeAdminData.getEstado() : null;
        return (st && st.filas) || [];
    }

    function todasFilasCatalogo() {
        return filasInventarioCatalogo().concat(filas);
    }

    /* Valor del dólar y envío: los del Cotizador. */
    function netoDesdeUsd(usd) {
        var cfg = cfgCotizador();
        var dolar = Number(cfg && cfg.valorDolar) > 0 ? Number(cfg.valorDolar) : 18.9;
        var envio = Number(cfg && cfg.envio) >= 0 ? Number(cfg.envio) : 40;
        return Math.round(usd * dolar + envio);
    }

    function retailDesdeNeto(neto) {
        return Math.ceil((neto * 1.3) / 10) * 10;
    }

    function recalcular(celdas) {
        var idx = idxCols();
        var colStock = idx.stock != null ? idx.stock : 2;
        var colPrecio = idx.precio != null ? idx.precio : 7;
        var colTotal = idx.total != null ? idx.total : 8;
        var colNeto = idx.costoNeto != null ? idx.costoNeto : 12;
        var colInversion = idx.inversion != null ? idx.inversion : 13;
        var colMargen = idx.margen != null ? idx.margen : 14;

        /* Autollenado solo para artículos nuevos (celdas vacías): neto = USD x dólar + envío;
           retail = neto + 30%. Lo que ya tiene valor no se toca. */
        var usd = usdDesdeCeldas(celdas, idx);
        var netoMxn = numCelda(celdas[colNeto]);
        if (usd > 0 && netoMxn <= 0) {
            netoMxn = netoDesdeUsd(usd);
            celdas[colNeto] = fmtMoney(netoMxn);
        }
        if (usd > 0 && netoMxn > 0 && numCelda(celdas[colPrecio]) <= 0) {
            celdas[colPrecio] = String(retailDesdeNeto(netoMxn));
        }
        var retail = numCelda(celdas[colPrecio]);

        if (usd <= 0) {
            if (retail > 0 && celdaNetoPareceUsd(netoMxn, retail)) {
                netoMxn = netoMxnDesdeRetail(retail);
                celdas[colNeto] = fmtMoney(netoMxn);
            }
        }

        var qty = numCelda(celdas[colStock]);
        if (retail > 0 && qty > 0) {
            celdas[colTotal] = String(Math.round(qty * retail));
        } else if (retail <= 0) {
            celdas[colTotal] = '';
        }
        if (netoMxn > 0 && qty > 0 && celdas.length > colInversion) {
            celdas[colInversion] = String(Math.round(qty * netoMxn));
        } else if (celdas.length > colInversion) {
            celdas[colInversion] = '';
        }
        if (celdas.length > colMargen) {
            if (retail > 0 && netoMxn > 0) {
                celdas[colMargen] = Math.round(((retail - netoMxn) / netoMxn) * 100) + '%';
            } else if (retail > 0) {
                celdas[colMargen] = '30%';
            } else {
                celdas[colMargen] = '';
            }
        }
    }

    /** EarlyStore solo refleja filas con earlyAccess=true (evita “fantasmas” que ocultan el botón). */
    function sincronizarEarlyStoreDesdeFilas() {
        if (!global.ObebeComprasEarlyStore || !ObebeComprasEarlyStore.reemplazarRefs) return;
        var refs = [];
        filas.forEach(function (f) {
            if (!f || !f.earlyAccess || f.enTienda) return;
            if (f.apartadoManual || celdaApartadoMarcada(f)) return;
            var r = refNumeroFila(f);
            if (!isNaN(r) && r > 0) refs.push(r);
        });
        ObebeComprasEarlyStore.reemplazarRefs(refs);
    }

    function prepararFilasParaVista() {
        if (global.ObebeMayoreoPedidosStore && ObebeMayoreoPedidosStore.sincronizarFilasComprasConPedidos) {
            var sync = ObebeMayoreoPedidosStore.sincronizarFilasComprasConPedidos(filas);
            if (sync && sync.dirty && global.ObebeComprasStore) {
                filas = ObebeComprasStore.getAll();
            }
        }
        var dirtyFoto = false;
        filas.forEach(function (f) {
            var idx = idxCols();
            var colFoto = idx.foto != null ? idx.foto : COL_FOTO;
            var antes = String(f.celdas[colFoto] || '').trim();
            asignarFotoColJ(f);
            if (!antes && String(f.celdas[colFoto] || '').trim()) dirtyFoto = true;
            syncFilaCompras(f);
        });
        if (dirtyFoto && global.ObebeComprasStore) {
            ObebeComprasStore.reemplazar(filas, { silencioso: true });
            filas = ObebeComprasStore.getAll();
        }
        sincronizarEarlyStoreDesdeFilas();
    }

    function syncFilaCompras(f) {
        if (!f || !f.celdas) return;
        var Ui = global.ObebeAdminCamposUi;
        var idx = idxCols();
        if (Ui && Ui.normalizarValorColumnaInventario) {
            f.celdas[idx.nombre] = Ui.normalizarValorColumnaInventario(idx.nombre, f.celdas[idx.nombre]);
            f.celdas[idx.talla] = Ui.normalizarValorColumnaInventario(idx.talla, f.celdas[idx.talla]);
            f.celdas[idx.color] = Ui.normalizarValorColumnaInventario(idx.color, f.celdas[idx.color]);
            f.celdas[idx.tipo] = Ui.normalizarValorColumnaInventario(idx.tipo, f.celdas[idx.tipo]);
            f.celdas[idx.marca] = Ui.normalizarValorColumnaInventario(idx.marca, f.celdas[idx.marca]);
        }
        recalcular(f.celdas);
    }

    function siguienteRefCompras() {
        var idx = idxCols();
        var colRef = idx.imagen != null ? idx.imagen : 0;
        var max = 0;
        function scan(arr) {
            (arr || []).forEach(function (f) {
                var r = parseInt(f.celdas && f.celdas[colRef], 10);
                if (isNaN(r) && f.ref) r = parseInt(f.ref, 10);
                if (!isNaN(r) && r > max) max = r;
            });
        }
        scan(filasInventarioCatalogo());
        scan(filas);
        return max + 1;
    }

    function patchHtmlSelectGrid(html, rowId) {
        return String(html || '')
            .replace(/data-row-key/g, 'data-id')
            .replace(/admin-grid-cell-select/g,
                'admin-grid-cell-select admin-inv-cell-select admin-compras-cell-select')
            .replace(/admin-inv-cell-otro/g, 'admin-inv-cell-otro admin-compras-cell-otro');
    }

    function persistirEnVivo() {
        if (global.ObebeComprasStore) {
            ObebeComprasStore.reemplazar(filas);
        }
    }

    function aplicarCambioCompras(root, f, col, valor) {
        if (!f) return;
        var Ui = global.ObebeAdminCamposUi;
        if (!esColumnaAuditoria(col)) {
            if (Ui && Ui.normalizarValorColumnaInventario) {
                valor = Ui.normalizarValorColumnaInventario(col, valor);
            } else if (Ui && Ui.esColumnaCatalogoMayus && Ui.esColumnaCatalogoMayus(col)) {
                valor = String(valor || '').trim().toUpperCase();
            }
        } else {
            valor = String(valor == null ? '' : valor);
        }
        if (!f.celdas) f.celdas = [];
        while (f.celdas.length <= col) f.celdas.push('');
        if (String(f.celdas[col] || '') === String(valor || '')) return;
        f.celdas[col] = valor;
        syncFilaCompras(f);
        var now = Date.now();
        f.actualizadoEn = now;
        f.editadoManualEn = now;
        if (editandoZona === ZONA_COMPRAS) huboCambiosEnEdicion = true;
        persistirEnVivo();
        var idx = idxCols();
        var colTotal = idx.total != null ? idx.total : 8;
        var colBruto = idx.costoBruto != null ? idx.costoBruto : 11;
        var colNeto = idx.costoNeto != null ? idx.costoNeto : 12;
        if (root && (col === idx.stock || col === idx.precio || col === colTotal ||
            col === colBruto || col === colNeto ||
            col === idx.nombre || col === idx.talla || col === idx.color || col === idx.tipo || col === idx.marca)) {
            var td = root.querySelector('[data-compras-total-for="' + f.id + '"] .admin-inv-total');
            if (td) {
                td.textContent = valorCeldaMostrar(f, colTotal, f.celdas[colTotal]) || '';
            }
        }
    }

    function leerValorSelectCompras(selectEl) {
        var Ui = global.ObebeAdminCamposUi;
        if (!selectEl) return '';
        var otroCls = selectEl.getAttribute('data-otro-for');
        var row = selectEl.closest('tr');
        var otro = null;
        if (otroCls && row) otro = row.querySelector('.' + otroCls.split(/\s+/)[0]);
        var col = parseInt(selectEl.getAttribute('data-col'), 10);
        var val = Ui ? Ui.leerSelectOtro(selectEl, otro) : selectEl.value;
        return Ui ? Ui.normalizarValorColumnaInventario(col, val) : String(val || '').trim().toUpperCase();
    }

    function stockFilaCompras(f) {
        var idx = idxCols();
        var colStock = idx.stock != null ? idx.stock : 2;
        return Math.max(0, Math.floor(numCelda(f && f.celdas && f.celdas[colStock])));
    }

    /** Piezas apartadas en AB (0 = ninguna). Flags legacy si/true/x → 1. */
    function cantidadApartadoFila(f) {
        if (!f) return 0;
        var raw = String((f.celdas && f.celdas[COL_AB_APARTADO]) || '').trim().toLowerCase();
        var n = 0;
        if (/^\d+$/.test(raw)) n = parseInt(raw, 10);
        else if (raw === 'si' || raw === 'sí' || raw === 'true' || raw === 'x' || raw === 'apartado') n = 1;
        else if (f.apartadoManual) n = 1;
        else {
            var aa = String((f.celdas && f.celdas[COL_AA_APARTADO]) || '').trim();
            if (aa) n = 1;
        }
        if (isNaN(n) || n < 0) n = 0;
        var stock = stockFilaCompras(f);
        if (stock > 0 && n > stock) n = stock;
        return n;
    }

    function celdaApartadoMarcada(f) {
        return cantidadApartadoFila(f) > 0;
    }

    function setCantidadApartado(f, qty) {
        if (!f) return;
        if (!f.celdas) f.celdas = [];
        var i;
        for (i = f.celdas.length; i < 29; i++) f.celdas.push('');
        var n = parseInt(qty, 10);
        if (isNaN(n) || n < 0) n = 0;
        var stock = stockFilaCompras(f);
        if (stock > 0 && n > stock) n = stock;
        f.apartadoManual = n > 0;
        f.celdas[COL_AB_APARTADO] = n > 0 ? String(n) : '';
        if (n > 0) {
            var aaElegido = String(f.celdas[COL_AA_APARTADO] || '').trim();
            f.celdas[COL_AA_APARTADO] = aaElegido || ETIQUETA_APARTADO_GENERICO;
        } else {
            f.celdas[COL_AA_APARTADO] = etiquetaClienteApartado(f) || '';
        }
    }

    /** AA = quién apartó (cliente mayoreo o APARTADO). Vacío quita el apartado. */
    function setClienteApartado(f, valor) {
        if (!f) return;
        if (!f.celdas) f.celdas = [];
        var i;
        for (i = f.celdas.length; i < 29; i++) f.celdas.push('');
        var v = String(valor || '').trim().toUpperCase();
        if (!v) {
            f.apartadoManual = false;
            f.celdas[COL_AA_APARTADO] = '';
            f.celdas[COL_AB_APARTADO] = '';
            return;
        }
        f.apartadoManual = true;
        f.celdas[COL_AA_APARTADO] = v;
        var actual = parseInt(f.celdas[COL_AB_APARTADO], 10);
        if (isNaN(actual) || actual < 1) f.celdas[COL_AB_APARTADO] = '1';
    }

    /** Clientes de mayoreo para la lista de AA (NATY siempre; el resto sale de los pedidos). */
    function listaClientesMayoreoCompras() {
        var vistos = Object.create(null);
        var out = [];
        function add(nombre) {
            var t = String(nombre || '').trim().toUpperCase();
            if (!t || t === ETIQUETA_APARTADO_GENERICO || t === 'MAYOREO' || vistos[t]) return;
            vistos[t] = true;
            out.push(t);
        }
        add(global.ObebeAdminData && ObebeAdminData.CLIENTE_MAYOREO_DEFAULT || 'NATY');
        try {
            if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.clientesRegistrados) {
                ObebeAdminMayoreoCloud.clientesRegistrados().forEach(function (c) { add(c.nombre); });
            }
        } catch (eReg) { /* ignore */ }
        try {
            if (global.ObebeMayoreoPedidosStore && ObebeMayoreoPedidosStore.getPedidos) {
                ObebeMayoreoPedidosStore.getPedidos().forEach(function (p) {
                    if (!p) return;
                    add(p.clienteNombre || p.clienteKey);
                });
            }
        } catch (e) { /* ignore */ }
        return out;
    }

    function htmlSelectClienteApartado(f, editActivo) {
        var stored = String((f.celdas && f.celdas[COL_AA_APARTADO]) || '').trim();
        var delPedido = etiquetaClienteApartado(f);
        var pend = apartadosPendientes[f.id];
        if (editActivo && pend && !delPedido) stored = String(pend.cliente || '').trim();
        var actual = String(delPedido || stored || '').trim().toUpperCase();
        var clientes = listaClientesMayoreoCompras();
        if (actual && actual !== ETIQUETA_APARTADO_GENERICO && clientes.indexOf(actual) < 0) {
            clientes.push(actual);
        }
        var opts = '<option value="">—</option>';
        clientes.forEach(function (c) {
            opts += '<option value="' + esc(c) + '"' + (actual === c ? ' selected' : '') + '>' + esc(c) + '</option>';
        });
        opts += '<option value="' + ETIQUETA_APARTADO_GENERICO + '"' +
            (actual === ETIQUETA_APARTADO_GENERICO ? ' selected' : '') + '>' + ETIQUETA_APARTADO_GENERICO + '</option>';
        var bloqueado = !!delPedido;
        return '<td class="admin-compras-aa-td">' +
            '<select class="admin-compras-aa-cliente" data-id="' + esc(f.id) + '"' +
            (bloqueado ? ' disabled title="Apartado por un pedido de mayoreo"'
                : (!editActivo ? ' disabled title="Pulsa Editar para modificar"' : ' title="Quién lo apartó"')) +
            '>' + opts + '</select></td>';
    }

    function renderCeldaCompras(f, c, editActivo) {
        if (c === COL_AB_APARTADO) {
            return htmlSelectApartadoPiezas(f, cantidadApartadoFila(f), stockFilaCompras(f), editActivo);
        }
        if (c === COL_AA_APARTADO) {
            return htmlSelectClienteApartado(f, editActivo);
        }
        if (esColumnaAuditoria(c)) {
            var valAud = (f.celdas && f.celdas[c] != null) ? String(f.celdas[c]) : '';
            if (!editActivo) {
                return '<td class="admin-inv-auditoria-td"><span class="admin-inv-readonly admin-compras-auditoria-ro">' +
                    esc(valAud) + '</span></td>';
            }
            return '<td class="admin-inv-auditoria-td">' +
                '<textarea class="admin-inv-cell admin-inv-auditoria admin-compras-auditoria" rows="2" ' +
                'data-id="' + esc(f.id) + '" data-col="' + c + '" ' +
                'aria-label="Comentario auditoría">' + esc(valAud) + '</textarea></td>';
        }
        var Ui = global.ObebeAdminCamposUi;
        var idx = idxCols();
        var val = f.celdas[c] == null ? '' : String(f.celdas[c]);
        var mostrar = valorCeldaMostrar(f, c, val);
        if (Ui && Ui.esColumnaCatalogoMayus && Ui.esColumnaCatalogoMayus(c)) {
            mostrar = Ui.normalizarValorColumnaInventario(c, mostrar);
        }
        if (!editActivo) {
            var claseRo = c === idx.nombre ? ' admin-compras-readonly--nombre' : '';
            return '<td><span class="admin-inv-readonly' + claseRo + '">' + esc(mostrar) + '</span></td>';
        }
        var colTotal = idx.total != null ? idx.total : 8;
        var colMargen = idx.margen != null ? idx.margen : 14;
        var colInversion = idx.inversion != null ? idx.inversion : 13;
        if (c === colTotal || c === colMargen || c === colInversion) {
            return '<td class="admin-inv-total-td" data-compras-total-for="' + esc(f.id) + '">' +
                '<span class="admin-inv-readonly admin-inv-total">' + esc(mostrar) + '</span></td>';
        }
        if (Ui && Ui.htmlCeldaSelectGrid) {
            if (c === idx.talla) {
                return patchHtmlSelectGrid(Ui.htmlCeldaSelectGrid({
                    rowKey: f.id, colIdx: c, lista: Ui.listaTallasCatalogo(), valor: val
                }), f.id);
            }
            if (c === idx.color) {
                return patchHtmlSelectGrid(Ui.htmlCeldaSelectGrid({
                    rowKey: f.id, colIdx: c, lista: Ui.listaColoresCatalogo(todasFilasCatalogo()), valor: val
                }), f.id);
            }
            if (c === idx.tipo) {
                return patchHtmlSelectGrid(Ui.htmlCeldaSelectGrid({
                    rowKey: f.id, colIdx: c, lista: Ui.listaTiposCatalogo(todasFilasCatalogo()), valor: val
                }), f.id);
            }
            if (c === idx.marca) {
                return patchHtmlSelectGrid(Ui.htmlCeldaSelectGrid({
                    rowKey: f.id, colIdx: c, lista: Ui.listaMarcasCatalogo(todasFilasCatalogo()), valor: val
                }), f.id);
            }
            if (c === (idx.segmento != null ? idx.segmento : 19)) {
                var genUi = String(val || '').trim().toUpperCase();
                if (/MUJ/.test(genUi) || genUi === 'F' || genUi === 'WOMEN') genUi = 'MUJER';
                else if (/HOMB/.test(genUi) || genUi === 'M' || genUi === 'MEN') genUi = 'HOMBRE';
                else if (genUi !== 'HOMBRE' && genUi !== 'MUJER') genUi = '';
                return patchHtmlSelectGrid(Ui.htmlCeldaSelectGrid({
                    rowKey: f.id, colIdx: c,
                    lista: [{ v: 'HOMBRE', label: 'HOMBRE' }, { v: 'MUJER', label: 'MUJER' }],
                    valor: genUi
                }), f.id);
            }
        }
        if (Ui && Ui.esColumnaCatalogoMayus && Ui.esColumnaCatalogoMayus(c)) {
            val = Ui.normalizarValorColumnaInventario(c, val);
        }
        var inputVal = esVacioONa(val) ? mostrar : val;
        if (Ui && Ui.esColumnaCatalogoMayus && Ui.esColumnaCatalogoMayus(c)) {
            inputVal = Ui.normalizarValorColumnaInventario(c, inputVal);
        }
        var claseNombre = c === idx.nombre ? ' admin-compras-cell--nombre' : '';
        return '<td><input type="text" class="admin-inv-cell admin-compras-cell' + claseNombre + '" data-id="' + esc(f.id) +
            '" data-col="' + c + '" value="' + esc(inputVal) + '"></td>';
    }

    function columnas() {
        return ObebeAdminData.columnasVistaInventario
            ? ObebeAdminData.columnasVistaInventario()
            : [];
    }

    function columnasComprasGrid() {
        var cols = columnas().slice();
        if (cols.indexOf(COL_AA_APARTADO) < 0) cols.push(COL_AA_APARTADO);
        if (cols.indexOf(COL_AB_APARTADO) < 0) cols.push(COL_AB_APARTADO);
        return cols;
    }

    function encabezados() {
        return ObebeAdminData.combinarEncabezadosInventario
            ? ObebeAdminData.combinarEncabezadosInventario([])
            : [];
    }

    function tituloCol(enc, c) {
        if (c === COL_AB_APARTADO) return 'CANTIDAD';
        if (c === COL_AA_APARTADO) return 'Apartado';
        var titulo = (enc[c] || '').trim();
        if (/^(no\.?\s*)?imagen|^ref$|^#$/i.test(titulo)) titulo = 'Ref';
        if (esColumnaAuditoria(c) && !titulo) titulo = 'COMENTARIO AUDITORIA';
        return titulo;
    }

    function etiquetaOrdenAuditoria() {
        if (ordenAuditoria === 'desc') return ' ↓';
        if (ordenAuditoria === 'asc') return ' ↑';
        return '';
    }

    function ciclarOrdenAuditoria() {
        if (!ordenAuditoria) ordenAuditoria = 'desc';
        else if (ordenAuditoria === 'desc') ordenAuditoria = 'asc';
        else ordenAuditoria = null;
    }

    function ordenarPorAuditoria(list) {
        if (!ordenAuditoria) return list;
        var col = colAuditoria();
        var copia = (list || []).slice();
        copia.sort(function (a, b) {
            var ta = String((a.celdas && a.celdas[col]) || '').trim();
            var tb = String((b.celdas && b.celdas[col]) || '').trim();
            if (!ta && !tb) return 0;
            if (!ta) return 1;
            if (!tb) return -1;
            var cmp = ta.localeCompare(tb, 'es', { sensitivity: 'base', numeric: true });
            return ordenAuditoria === 'desc' ? -cmp : cmp;
        });
        return copia;
    }

    function filaApartadaMayoreo(f) {
        return refApartadaEnPedidoMayoreo(refNumeroFila(f));
    }

    function etiquetaClienteApartado(f) {
        var ref = refNumeroFila(f);
        if (!filaApartadaMayoreo(f)) return '';
        if (global.ObebeMayoreoPedidosStore && ObebeMayoreoPedidosStore.etiquetaClienteApartadoRef) {
            return ObebeMayoreoPedidosStore.etiquetaClienteApartadoRef(ref);
        }
        return 'Mayoreo';
    }

    function claseFilaCompras(f) {
        /* Naranja: apartado mayoreo (pedido early) o apartado manual con piezas en AB. */
        if (filaApartadaMayoreo(f) || celdaApartadoMarcada(f) || f.earlyAccessSuspendidoPorPedido) {
            return ' class="admin-compras-row--apartado-manual"';
        }
        if (f.earlyAccess) return ' class="admin-compras-row--early"';
        return '';
    }

    function normBusqueda(s) {
        var t = String(s == null ? '' : s).toLowerCase();
        try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* ignore */ }
        return t;
    }

    /** Ref, nombre, talla, color, marca, segmento y auditoría: lo que se busca normalmente. */
    function textoPrincipalBusqueda(f) {
        var c = f.celdas || [];
        var idx = idxCols();
        var cols = [
            idx.imagen != null ? idx.imagen : 0,
            idx.nombre != null ? idx.nombre : 1,
            idx.talla != null ? idx.talla : 3,
            idx.color != null ? idx.color : 4,
            idx.marca != null ? idx.marca : 6,
            idx.segmento != null ? idx.segmento : 19,
            colAuditoria()
        ];
        return normBusqueda(cols.map(function (i) { return c[i] || ''; }).join(' '));
    }

    /**
     * Ids de filas que coinciden. Si alguna fila tiene todas las palabras en ref/nombre/talla/
     * color/marca, solo se muestran esas; si ninguna, se busca en todas las columnas.
     */
    function idsVisiblesCompras(list, q) {
        var out = Object.create(null);
        var tokens = normBusqueda(q).trim().split(/\s+/).filter(Boolean);
        if (!tokens.length) {
            list.forEach(function (f) { out[f.id] = true; });
            return out;
        }
        /* Palabras de 1–2 letras (tallas como "m" o "xl") solo cuentan completas. */
        var cortas = tokens.map(function (t) {
            if (t.length > 2) return null;
            return new RegExp('(^|[^a-z0-9])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])');
        });
        function todas(txt) {
            return tokens.every(function (t, i) {
                return cortas[i] ? cortas[i].test(txt) : txt.indexOf(t) >= 0;
            });
        }
        var principales = list.filter(function (f) { return todas(textoPrincipalBusqueda(f)); });
        var elegidas = principales.length ? principales : list.filter(function (f) {
            return todas(normBusqueda((f.celdas || []).join(' ')));
        });
        elegidas.forEach(function (f) { out[f.id] = true; });
        return out;
    }

    /** Filtra la tabla ya pintada sin redibujarla (evita trabas al escribir). */
    function aplicarFiltroComprasEnDom(root) {
        if (!root) return;
        var ids = idsVisiblesCompras(filasActivasEnCompras(), filtroCompras);
        var n = 0;
        root.querySelectorAll('tr[data-compras-id]').forEach(function (tr) {
            var ok = !!ids[tr.getAttribute('data-compras-id')];
            tr.hidden = !ok;
            if (!ok) return;
            n += 1;
            var num = tr.querySelector('td.admin-inv-row');
            if (num) num.textContent = String(n);
        });
        var vacio = root.querySelector('tr.admin-compras-sin-resultados');
        if (vacio) vacio.hidden = n > 0 || !root.querySelector('tr[data-compras-id]');
    }

    function hayPendientesSinEarly() {
        return filasSinEarlyAccess().length > 0;
    }

    /** Hay al menos una fila ya enviada a early access (Naty la ve en Pedidos). */
    function hayEarlyAccessEnCompras() {
        return filasActivasEnCompras().some(function (f) { return !!f.earlyAccess; });
    }

    /** Asegura ref numérica en columna imagen antes de marcar early / publicar. */
    function asegurarRefFilaCompras(f) {
        if (!f || !f.celdas) return 0;
        var r = refNumeroFila(f);
        if (!isNaN(r) && r > 0) return r;
        var idx = idxCols();
        var col = idx.imagen != null ? idx.imagen : 0;
        var next = siguienteRefCompras();
        f.celdas[col] = String(next);
        return next;
    }

    function hayComprasPendientesEarly() {
        return filasSinEarlyAccess().length > 0;
    }

    function focoBusquedaActivo(root) {
        var a = document.activeElement;
        if (!a || !root || !root.contains(a)) return null;
        if (a.id === 'adminComprasBuscar') {
            return { id: a.id, start: a.selectionStart, end: a.selectionEnd };
        }
        return null;
    }

    function restaurarFocoBusqueda(root, info) {
        if (!info || !root) return;
        var el = root.querySelector('#' + info.id);
        if (!el) return;
        el.focus();
        try {
            if (info.start != null) el.setSelectionRange(info.start, info.end);
        } catch (e) { /* ignore */ }
    }

    function refApartadaEnPedidoMayoreo(ref) {
        if (!ref) return false;
        if (global.ObebeMayoreoPedidosStore && ObebeMayoreoPedidosStore.refApartadaEnMayoreo) {
            return ObebeMayoreoPedidosStore.refApartadaEnMayoreo(ref);
        }
        return false;
    }

    function esFilaTabla1Nuevas(f) {
        if (!f || f.earlyAccess || f.enTienda) return false;
        if (f.earlyAccessSuspendidoPorPedido || f.mayoreoPublicarPendiente) return false;
        var ref = refNumeroFila(f);
        if (refApartadaEnPedidoMayoreo(ref)) return false;
        return true;
    }

    function esFilaTabla2Early(f) {
        if (!f.earlyAccess || f.enTienda || f.mayoreoPublicarPendiente) return false;
        var ref = refNumeroFila(f);
        if (refApartadaEnPedidoMayoreo(ref)) return false;
        return true;
    }

    /** Elegidos por cliente mayoreo (early → pedido / columna AA). No se suben a inventario. */
    function filaReservadaMayoreo(f) {
        if (!f || f.enTienda) return false;
        if (f.mayoreoPublicarPendiente || f.earlyAccessSuspendidoPorPedido) return true;
        if (filaApartadaMayoreo(f) || etiquetaClienteApartado(f)) return true;
        return false;
    }

    /**
     * Candidatas a inventario: solo filas ya en early access.
     * Las marcadas en AB (Apartado) también suben; no salen en la web.
     * Se excluyen las reservadas por pedido mayoreo (aún en flujo Naty).
     */
    /** Apartada por un pedido de un cliente mayoreo (AA = NATY, etc.). */
    function filaApartadaPorClienteMayoreo(f) {
        if (!f || f.enTienda) return false;
        return !!(f.earlyAccessSuspendidoPorPedido || filaApartadaMayoreo(f) || etiquetaClienteApartado(f));
    }

    function filaApartadoManualCompras(f) {
        if (!f || f.enTienda) return false;
        var aa = String((f.celdas && f.celdas[COL_AA_APARTADO]) || '').trim();
        return !!(f.apartadoManual || cantidadApartadoFila(f) > 0 || aa);
    }

    function filtrarCandidatasSubirInventario(lista) {
        return (lista || []).filter(function (f) {
            if (!f || f.enTienda) return false;
            /* Apartadas (APARTADO, NATY u otro cliente) también suben, con AA y AB. */
            if (filaApartadaPorClienteMayoreo(f) || filaApartadoManualCompras(f)) return true;
            return !!f.earlyAccess;
        });
    }

    function filasActivasEnCompras() {
        return filas.filter(function (f) { return !f.enTienda; });
    }

    function filasYaEnTienda() {
        return filas.filter(function (f) { return f.enTienda; });
    }

    function htmlBuscadorCompras() {
        var ph = 'Buscar en compras…';
        return '<input type="text" class="admin-search admin-compras-zone-search" id="adminComprasBuscar" ' +
            'placeholder="' + esc(ph) + '" value="' + esc(filtroCompras) + '" aria-label="' + esc(ph) + '" autocomplete="off">';
    }

    function refNumeroFila(f) {
        var idx = idxCols();
        return parseInt(f.celdas && f.celdas[idx.imagen != null ? idx.imagen : 0], 10);
    }

    function segmentoCarpetaCompras(f) {
        var ref = refNumeroFila(f);
        if (global.ObebeAdminData && ObebeAdminData.segmentoEtiquetadaRef) {
            return ObebeAdminData.segmentoEtiquetadaRef(ref, f);
        }
        if (global.ObebeAdminData && ObebeAdminData.refEsEtiquetadaMujer && ObebeAdminData.refEsEtiquetadaMujer(ref)) {
            return 'mujer';
        }
        var idx = idxCols();
        var col = idx.segmento != null ? idx.segmento : 19;
        var raw = String((f.celdas && f.celdas[col]) || '').trim();
        if (/mujer/i.test(raw)) return 'mujer';
        return 'hombre';
    }

    function asignarFotoColJ(f) {
        if (!f || !f.celdas || (!f.earlyAccess && !f.enTienda)) return;
        var idx = idxCols();
        var colFoto = idx.foto != null ? idx.foto : COL_FOTO;
        var colRef = idx.imagen != null ? idx.imagen : 0;
        var ref = parseInt(f.celdas[colRef], 10);
        if (isNaN(ref) || ref <= 0) return;
        var seg = segmentoCarpetaCompras(f);
        var colGen = idx.segmento != null ? idx.segmento : 19;
        if (seg === 'mujer') f.celdas[colGen] = 'MUJER';
        var actual = String(f.celdas[colFoto] || '').trim();
        if (/etiquetadas/i.test(actual)) {
            f.celdas[colFoto] = '';
        }
    }

    function filaComprasParaFotos(f) {
        var idx = idxCols();
        var ref = refNumeroFila(f);
        var segRaw = segmentoCarpetaCompras(f);
        return {
            ref: ref,
            nombre: String((f.celdas && f.celdas[idx.nombre != null ? idx.nombre : 4]) || '').trim(),
            marca: String((f.celdas && f.celdas[idx.marca != null ? idx.marca : 8]) || '').trim(),
            segmento: segRaw === 'mujer' ? 'Mujer' : 'Hombre',
            celdas: f.celdas,
            soloComprasEarly: true
        };
    }

    function candidatosFotoCompras(f) {
        var out = [];
        if (global.ObebeAdminData && ObebeAdminData.urlsFotosTiendaObebe) {
            var pack = ObebeAdminData.urlsFotosTiendaObebe(filaComprasParaFotos(f));
            out = (pack.candidatos1 || []).concat(pack.candidatos2 || []);
        }
        var ruta = String((f.celdas && f.celdas[COL_FOTO]) || '').trim();
        if (ruta && ruta !== 'NA' && ruta !== '-' && !/etiquetadas/i.test(ruta)) {
            if (/^https?:/i.test(ruta)) out.push(ruta);
            else if (/^(hombre|mujer)\//i.test(ruta)) out.push('../' + ruta.split('?')[0]);
            else if (ruta.indexOf('compras/') !== 0) out.push('../' + ruta);
        }
        return out.filter(function (u, i, a) { return u && a.indexOf(u) === i; });
    }

    function srcFoto(f) {
        var cands = candidatosFotoCompras(f);
        return cands[0] || '';
    }

    function htmlFoto(f) {
        var cands = candidatosFotoCompras(f);
        if (!cands.length) return '<span class="admin-mayoreo-thumb-empty admin-inv-thumb"></span>';
        return '<img src="' + esc(cands[0]) + '" alt="" class="admin-inv-thumb" loading="lazy" ' +
            'data-candidate-step="0" data-candidates="' + esc(cands.join('|')) + '" ' +
            'onerror="typeof adminMayoreoImgFallback===\'function\'&&adminMayoreoImgFallback(this)">';
    }

    function textoConteoCompras(lista) {
        lista = lista || filasActivasEnCompras();
        var n = lista.length;
        var pzas = 0;
        var apart = 0;
        var aud = 0;
        var cAud = colAuditoria();
        lista.forEach(function (f) {
            pzas += numCelda(f.celdas && f.celdas[2]);
            if (filaApartadaMayoreo(f)) apart += 1;
            if (String((f.celdas && f.celdas[cAud]) || '').trim()) aud += 1;
        });
        var extra = apart ? ' · ' + apart + ' apartado(s) mayoreo' : '';
        if (aud) extra += ' · ' + aud + ' con auditoría';
        return n + ' en Compras · ' + pzas + ' pzas' + extra;
    }

    function actualizarConteoDom(root) {
        if (!root) return;
        var el = root.querySelector('.admin-inv-stock-count');
        if (el) el.textContent = textoConteoCompras(filasActivasEnCompras());
    }

    function celdaExcel(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function exportarExcelCompras(list) {
        prepararFilasParaVista();
        var cols = columnasComprasGrid();
        var enc = encabezados();
        list = list || filasActivasEnCompras();
        if (!list.length) {
            aviso = 'No hay filas en esta tabla para exportar.';
            return false;
        }
        var th = cols.map(function (c) {
            return '<th>' + celdaExcel(tituloCol(enc, c)) + '</th>';
        }).join('');
        var body = list.map(function (f) {
            var tds = cols.map(function (c) {
                var raw = f.celdas && f.celdas[c] != null ? f.celdas[c] : '';
                var val = valorCeldaMostrar(f, c, raw);
                if (c === COL_FOTO) val = srcFoto(f) || val;
                if (c === COL_CLIENTE_MAYOREO) val = etiquetaClienteApartado(f) || String(raw || '').trim();
                return '<td>' + celdaExcel(val) + '</td>';
            }).join('');
            return '<tr>' + tds + '</tr>';
        }).join('');
        var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
            'xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">' +
            '<head><meta charset="UTF-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook>' +
            '<x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Compras</x:Name>' +
            '<x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>' +
            '</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->' +
            '</head><body><table border="1"><thead><tr>' + th + '</tr></thead><tbody>' +
            body + '</tbody></table></body></html>';
        var blob = new Blob(['\ufeff', html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        var d = new Date();
        var stamp = d.getFullYear() +
            String(d.getMonth() + 1).padStart(2, '0') +
            String(d.getDate()).padStart(2, '0') + '-' +
            String(d.getHours()).padStart(2, '0') +
            String(d.getMinutes()).padStart(2, '0');
        a.href = url;
        a.download = 'compras-obebe-' + stamp + '.xls';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
        aviso = 'Excel exportado: ' + list.length + ' fila(s).';
        return true;
    }

    function renderToolbar() {
        var editLabel = editandoZona === ZONA_COMPRAS ? 'Editando compras' : 'Pedidos en camino';
        var syncTxt = syncEstado.msg || 'Autoguardado activo';
        var syncSt = syncEstado.estado || 'idle';
        return '<div class="admin-inv-toolbar admin-compras-top-toolbar">' +
            '<span class="admin-inv-modo' + (editandoZona ? ' admin-inv-modo-edit' : '') + '">' + esc(editLabel) + '</span>' +
            '<span class="admin-compras-sync-badge" id="adminComprasSyncBadge" data-state="' + esc(syncSt) + '" ' +
            'title="Todo cambio en Auditoría o Editar se guarda automáticamente en este equipo y en Supabase">' +
            esc(syncTxt) + '</span>' +
            '</div>' +
            (aviso ? '<p class="admin-banner">' + esc(aviso) + '</p>' : '');
    }

    function botonComprasEarlyAccess() {
        return '<button type="button" class="admin-btn admin-btn-warn admin-btn-compact admin-compras-early">Subir a early access</button>';
    }

    function botonExportarCompras() {
        return '<button type="button" class="admin-btn admin-btn-ghost admin-btn-compact admin-compras-excel">Exportar Excel</button>';
    }

    function botonSubirInventario() {
        return '<button type="button" class="admin-btn admin-btn-upload admin-btn-compact admin-compras-subir-inv">Subir a inventario</button>';
    }

    function botonQuitarEarlyAccess() {
        return '<button type="button" class="admin-btn admin-btn-danger admin-btn-compact admin-compras-quitar-early">Quitar early access</button>';
    }

    function botonPendiente() {
        return '<button type="button" class="admin-btn admin-btn-warn admin-btn-compact admin-compras-pendiente" ' +
            'title="Aparta todas las piezas de lo que tenga NO en Auditoría">Pendiente</button>';
    }

    function renderComprasToolbar() {
        var on = editandoZona === ZONA_COMPRAS;
        var tieneEarly = hayEarlyAccessEnCompras();
        var tienePendientes = hayComprasPendientesEarly();
        /* Pendientes → Subir; si ya hay early y no quedan pendientes → Quitar (mismo lugar). */
        var btnEarlyCtrl = tienePendientes
            ? botonComprasEarlyAccess()
            : (tieneEarly ? botonQuitarEarlyAccess() : '');
        var hayParaInventario = tieneEarly ||
            filtrarCandidatasSubirInventario(filasActivasEnCompras()).length > 0;
        var btnSubir = hayParaInventario ? botonSubirInventario() : '';
        if (on) {
            return '<div class="admin-compras-zone-toolbar admin-compras-zone-toolbar--edit">' +
                '<div class="admin-compras-zone-toolbar-grp admin-compras-zone-toolbar-grp--izq">' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-compact admin-compras-add-row">+ Fila</button>' +
                botonPendiente() +
                btnEarlyCtrl +
                '<button type="button" class="admin-btn admin-btn-danger admin-btn-compact admin-compras-borrar">Eliminar</button>' +
                '</div>' +
                '<div class="admin-compras-zone-toolbar-grp admin-compras-zone-toolbar-grp--der">' +
                btnSubir + botonExportarCompras() +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-compact" id="adminComprasCancelar">Cancelar</button>' +
                '<button type="button" class="admin-btn admin-btn-primary admin-btn-compact" id="adminComprasGuardar">Guardar</button>' +
                '</div></div>';
        }
        return '<div class="admin-compras-zone-toolbar admin-compras-zone-toolbar--vista">' +
            '<div class="admin-compras-zone-toolbar-grp admin-compras-zone-toolbar-grp--izq">' +
            '<button type="button" class="admin-btn admin-btn-primary admin-btn-compact" id="adminComprasEditar">Editar</button>' +
            botonPendiente() +
            btnEarlyCtrl +
            '</div>' +
            '<div class="admin-compras-zone-toolbar-grp admin-compras-zone-toolbar-grp--der">' +
            btnSubir + botonExportarCompras() +
            '</div></div>';
    }

    function renderGridTabla(list, opts) {
        opts = opts || {};
        var editActivo = editandoZona === ZONA_COMPRAS;
        var cols = columnasComprasGrid();
        var enc = encabezados();
        var thLetters = '';
        var thSheet = '';
        cols.forEach(function (c) {
            var letra = c === COL_AA_APARTADO ? 'AA'
                : (c === COL_AB_APARTADO ? 'AB' : ObebeAdminData.colLetter(c));
            var esAud = esColumnaAuditoria(c);
            var clsExtra = esAud ? ' admin-inv-col-auditoria admin-inv-th-sortable' : '';
            var sortLbl = esAud ? etiquetaOrdenAuditoria() : '';
            var sortAttr = esAud
                ? ' data-compras-sort-aud="1" role="button" tabindex="0" title="Ordenar por Comentario auditoría (con nota primero)"'
                : '';
            thLetters += '<th class="admin-inv-th-letter' + clsExtra + '"' + sortAttr + '>' + esc(letra) + esc(sortLbl) + '</th>';
            thSheet += '<th class="admin-inv-th-title' + clsExtra + '"' + sortAttr + '>' + esc(tituloCol(enc, c)) + esc(sortLbl) + '</th>';
        });
        var sel = editActivo ? '<th class="admin-inv-sel"></th>' : '';
        var head = '<tr class="admin-inv-head-letters">' + sel + '<th class="admin-inv-row">#</th>' + thLetters + '</tr>' +
            '<tr class="admin-inv-head-sheet">' + sel + '<th class="admin-inv-row"></th>' + thSheet + '</tr>';
        var vacio = opts.emptyMsg || 'Sin filas.';
        var visibles = opts.visibles || null;
        var nVisible = 0;
        var body = (list || []).map(function (f) {
            var ok = !visibles || !!visibles[f.id];
            if (ok) nVisible += 1;
            var check = editActivo
                ? '<td class="admin-inv-sel"><input type="checkbox" class="admin-compras-sel" data-id="' + esc(f.id) + '"></td>'
                : '';
            var tds = cols.map(function (c) {
                if (c === COL_FOTO) {
                    return '<td class="admin-inv-thumb-cell">' + htmlFoto(f) + '</td>';
                }
                return renderCeldaCompras(f, c, editActivo);
            }).join('');
            return '<tr data-compras-id="' + esc(f.id) + '"' + claseFilaCompras(f) + (ok ? '' : ' hidden') + '>' +
                check + '<td class="admin-inv-row">' + (ok ? nVisible : '') + '</td>' + tds + '</tr>';
        }).join('');
        if (!body) {
            body = '<tr><td colspan="' + (cols.length + 2) + '">' + esc(vacio) + '</td></tr>';
        } else {
            body += '<tr class="admin-compras-sin-resultados"' + (nVisible ? ' hidden' : '') + '><td colspan="' +
                (cols.length + 2) + '">Sin resultados para esa búsqueda.</td></tr>';
        }
        var titulo = '<div class="admin-compras-section-head">' +
            '<p class="admin-muted-text admin-inv-stock-count">' + esc(textoConteoCompras(filasActivasEnCompras())) + '</p>' +
            '<div class="admin-compras-section-search">' + htmlBuscadorCompras() + '</div>' +
            renderComprasToolbar() + '</div>';
        return '<section class="admin-compras-section" id="adminComprasMain">' + titulo +
            '<div class="admin-inv-scroll' + (editActivo ? ' admin-inv-scroll--edit' : '') + '">' +
            '<table class="admin-table admin-inv-grid"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div></section>';
    }

    function renderAllGrids() {
        var list = ordenarPorAuditoria(filasActivasEnCompras());
        return '<div class="admin-compras-grids">' + renderGridTabla(list, {
            visibles: idsVisiblesCompras(list, filtroCompras),
            emptyMsg: 'No hay compras pendientes. Corre el script de detección o usa + Fila en Editar.'
        }) + '</div>';
    }

    function pintar(root) {
        var foco = focoBusquedaActivo(root);
        prepararFilasParaVista();
        root.innerHTML = '<div class="admin-inv-wrap admin-compras-wrap">' + renderToolbar() + renderAllGrids() + '</div>';
        bind(root);
        restaurarFocoBusqueda(root, foco);
    }

    function filaPorId(id) {
        return filas.find(function (f) { return f.id === id; }) || null;
    }

    function persistir() {
        if (global.ObebeComprasStore) ObebeComprasStore.reemplazar(filas);
        filas = ObebeComprasStore.getAll();
    }

    function bind(root) {
        var buscar = root.querySelector('#adminComprasBuscar');
        if (buscar) {
            var timerBuscar = null;
            buscar.addEventListener('input', function () {
                if (timerBuscar) clearTimeout(timerBuscar);
                timerBuscar = setTimeout(function () {
                    timerBuscar = null;
                    filtroCompras = buscar.value || '';
                    aplicarFiltroComprasEnDom(root);
                }, 150);
            });
        }
        root.querySelectorAll('.admin-compras-pendiente').forEach(function (btn) {
            btn.addEventListener('click', function () { aplicarPendientes(root); });
        });
        root.querySelectorAll('.admin-compras-excel').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var list = filasActivasEnCompras();
                var n = list.length;
                if (!n || !global.ObebeAdminDialog) {
                    if (!n) {
                        aviso = 'No hay filas en Compras para exportar.';
                        pintar(root);
                    }
                    return;
                }
                ObebeAdminDialog.confirm({
                    title: '¿Exportar Excel?',
                    message: 'Se descargará un Excel con todas las compras activas (' + n + ' fila(s)).',
                    confirmText: 'Sí, exportar',
                    cancelText: 'Cancelar',
                    confirmSuccess: true
                }).then(function (ok) {
                    if (!ok) return;
                    exportarExcelCompras(list);
                    pintar(root);
                    setTimeout(function () {
                        if (aviso.indexOf('Excel exportado') === 0) {
                            aviso = '';
                            pintar(root);
                        }
                    }, 5000);
                });
            });
        });
        root.querySelectorAll('.admin-compras-early').forEach(function (btn) {
            btn.addEventListener('click', function () { earlyAccessNaty(root); });
        });
        root.querySelectorAll('.admin-compras-quitar-early').forEach(function (btn) {
            btn.addEventListener('click', function () { quitarEarlyAccessNaty(root); });
        });
        root.querySelectorAll('.admin-compras-subir-inv').forEach(function (btn) {
            btn.addEventListener('click', function () {
                subirComprasAInventario(root);
            });
        });
        var badgeSync = root.querySelector('#adminComprasSyncBadge');
        if (badgeSync) {
            badgeSync.addEventListener('click', function () {
                if (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.pushComprasAhora) {
                    ObebeAdminModulosCloud.pushComprasAhora();
                }
            });
        }
        root.querySelectorAll('[data-compras-sort-aud]').forEach(function (th) {
            th.addEventListener('click', function () {
                ciclarOrdenAuditoria();
                pintar(root);
            });
            th.addEventListener('keydown', function (ev) {
                if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    ciclarOrdenAuditoria();
                    pintar(root);
                }
            });
        });
        var edit = root.querySelector('#adminComprasEditar');
        if (edit) edit.addEventListener('click', function () {
            /* Copia para poder deshacer (eliminar / + Fila / cambios) con Cancelar. */
            try {
                snapshotEdicionCompras = JSON.parse(JSON.stringify(ObebeComprasStore.getAll()));
            } catch (eSnap) {
                snapshotEdicionCompras = null;
            }
            huboCambiosEnEdicion = false;
            apartadosPendientes = {};
            editandoZona = ZONA_COMPRAS;
            pintar(root);
        });
        function ejecutarCancelarEdicion() {
            apartadosPendientes = {};
            editandoZona = null;
            huboCambiosEnEdicion = false;
            if (snapshotEdicionCompras && global.ObebeComprasStore) {
                ObebeComprasStore.reemplazar(snapshotEdicionCompras);
            }
            snapshotEdicionCompras = null;
            filas = ObebeComprasStore.getAll();
            if (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.flushPushCompras) {
                ObebeAdminModulosCloud.flushPushCompras();
            }
            pintar(root);
        }
        function cancelarEdicion() {
            if (huboCambiosEnEdicion && snapshotEdicionCompras && global.ObebeAdminDialog) {
                ObebeAdminDialog.confirm({
                    title: '¿Descartar cambios de esta edición?',
                    message: 'Tus cambios ya estaban autoguardados. Si pulsas Descartar se restaurará cómo estaba antes de pulsar Editar.',
                    confirmText: 'Descartar cambios',
                    cancelText: 'Seguir editando',
                    variant: 'danger'
                }).then(function (ok) {
                    if (ok) ejecutarCancelarEdicion();
                });
                return;
            }
            apartadosPendientes = {};
            editandoZona = null;
            huboCambiosEnEdicion = false;
            snapshotEdicionCompras = null;
            pintar(root);
        }
        var canc = root.querySelector('#adminComprasCancelar');
        if (canc) canc.addEventListener('click', cancelarEdicion);
        function guardarEdicion() {
            var now = Date.now();
            Object.keys(apartadosPendientes).forEach(function (id) {
                var f = filaPorId(id);
                var pend = apartadosPendientes[id];
                if (!f || !pend || etiquetaClienteApartado(f)) return;
                var qty = parseInt(pend.qty, 10) || 0;
                if (qty > 0) {
                    setClienteApartado(f, pend.cliente || ETIQUETA_APARTADO_GENERICO);
                    setCantidadApartado(f, qty);
                } else {
                    setCantidadApartado(f, 0);
                }
                f.actualizadoEn = now;
                f.editadoManualEn = now;
            });
            apartadosPendientes = {};
            filas.forEach(function (f) {
                syncFilaCompras(f);
            });
            persistir();
            sincronizarEarlyStoreDesdeFilas();
            snapshotEdicionCompras = null;
            huboCambiosEnEdicion = false;
            editandoZona = null;
            republicarEarlySiHay();
            pintar(root);
        }
        var guard = root.querySelector('#adminComprasGuardar');
        if (guard) guard.addEventListener('click', guardarEdicion);
        root.querySelectorAll('.admin-compras-add-row').forEach(function (addRow) {
            addRow.addEventListener('click', function () {
                var idx = idxCols();
                var vacia = [];
                var i;
                for (i = 0; i < 29; i++) vacia.push('');
                vacia[idx.imagen != null ? idx.imagen : 0] = String(siguienteRefCompras());
                vacia[idx.stock != null ? idx.stock : 2] = '1';
                var now = Date.now();
                var nueva = {
                    id: 'com-man-' + now + '-' + Math.random().toString(36).slice(2, 6),
                    celdas: vacia,
                    actualizadoEn: now,
                    editadoManualEn: now
                };
                filas.push(nueva);
                huboCambiosEnEdicion = true;
                persistir();
                pintar(root);
            });
        });
        root.querySelectorAll('.admin-compras-borrar').forEach(function (borrar) {
            borrar.addEventListener('click', function () {
                var section = root.querySelector('#adminComprasMain');
                var scope = section || root;
                var ids = {};
                scope.querySelectorAll('.admin-compras-sel:checked').forEach(function (cb) {
                    var tr = cb.closest('tr');
                    if (tr && tr.hidden) return;
                    ids[cb.getAttribute('data-id')] = true;
                });
                var listaIds = Object.keys(ids);
                var n = listaIds.length;
                if (!n) return;
                ObebeAdminDialog.confirm({
                    title: '¿Quitar de compras?',
                    message: 'Se quitan ' + n + ' artículo(s) de Compras. El inventario no cambia.',
                    confirmText: 'Quitar',
                    cancelText: 'Cancelar',
                    variant: 'danger'
                }).then(function (ok) {
                    if (!ok) return;
                    if (global.ObebeComprasStore && ObebeComprasStore.marcarEliminadas) {
                        ObebeComprasStore.marcarEliminadas(listaIds);
                    }
                    filas = filas.filter(function (f) { return !ids[f.id]; });
                    huboCambiosEnEdicion = true;
                    persistir();
                    pintar(root);
                });
            });
        });
        bindCeldas(root);
    }

    function auditoriaEsNo(f) {
        var t = String((f.celdas && f.celdas[colAuditoria()]) || '').trim().toUpperCase();
        t = t.normalize ? t.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : t;
        return /^NO(\s|$|[^A-Z0-9])/.test(t);
    }

    function aplicarPendientes(root) {
        var objetivo = filasActivasEnCompras().filter(function (f) {
            return auditoriaEsNo(f) && !filaApartadaMayoreo(f) && stockFilaCompras(f) > 0;
        });
        if (!objetivo.length) {
            setAvisoTemporal('No hay artículos con NO en Auditoría para apartar.', root, 4000);
            return;
        }
        var piezas = objetivo.reduce(function (a, f) { return a + stockFilaCompras(f); }, 0);
        ObebeAdminDialog.confirm({
            title: 'Apartar pendientes',
            message: 'Se apartan ' + objetivo.length + ' artículo(s) con NO en Auditoría (' + piezas +
                ' pieza(s) en total) como APARTADO.',
            confirmText: 'Apartar',
            cancelText: 'Cancelar'
        }).then(function (ok) {
            if (!ok) return;
            var now = Date.now();
            objetivo.forEach(function (f) {
                var i;
                for (i = f.celdas.length; i < 29; i++) f.celdas.push('');
                f.apartadoManual = true;
                f.celdas[COL_AA_APARTADO] = ETIQUETA_APARTADO_GENERICO;
                f.celdas[COL_AB_APARTADO] = String(stockFilaCompras(f));
                f.actualizadoEn = now;
                f.editadoManualEn = now;
            });
            persistirEnVivo();
            if (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.flushPushCompras) {
                ObebeAdminModulosCloud.flushPushCompras();
            }
            sincronizarEarlyStoreDesdeFilas();
            republicarEarlySiHay();
            setAvisoTemporal('Apartados: ' + objetivo.length + ' artículo(s), ' + piezas + ' pieza(s).', root, 5000);
        });
    }

    /** Vuelve a publicar early access (las filas apartadas salen de la lista). */
    function republicarEarlySiHay() {
        if (!hayEarlyAccessEnCompras()) return;
        if (global.ObebeAdminMayoreoCloud && global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.flushPushCompras) {
            ObebeAdminModulosCloud.flushPushCompras().catch(function () { return null; }).then(function () {
                if (ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty) ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty();
            });
        } else if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty) {
            ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty();
        }
    }

    function bindCeldas(root) {
        if (editandoZona && global.ObebeAdminCamposUi) {
            ObebeAdminCamposUi.bindSelectOtros(root);
        }
        root.querySelectorAll('.admin-compras-auditoria').forEach(function (ta) {
            if (ta._comprasAudBound) return;
            ta._comprasAudBound = true;
            function guardarAud() {
                var f = filaPorId(ta.getAttribute('data-id'));
                var col = parseInt(ta.getAttribute('data-col'), 10);
                if (!f || isNaN(col)) return;
                aplicarCambioCompras(root, f, col, ta.value);
                actualizarConteoDom(root);
            }
            ta.addEventListener('input', guardarAud);
            ta.addEventListener('change', guardarAud);
            ta.addEventListener('blur', function () {
                guardarAud();
                if (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.flushPushCompras) {
                    ObebeAdminModulosCloud.flushPushCompras();
                }
            });
        });
        function marcarApartadoPendiente(id, fromQty) {
            var tr = root.querySelector('tr[data-compras-id="' + id + '"]');
            if (!tr) return;
            var q = tr.querySelector('.admin-compras-apartado-qty');
            var cl = tr.querySelector('.admin-compras-aa-cliente');
            if (!q || !cl) return;
            if (fromQty) {
                if (parseInt(q.value, 10) > 0 && !cl.value) cl.value = ETIQUETA_APARTADO_GENERICO;
                if (!(parseInt(q.value, 10) > 0)) cl.value = '';
            } else if (cl.value && !(parseInt(q.value, 10) > 0)) {
                q.value = '1';
            } else if (!cl.value) {
                q.value = '';
            }
            apartadosPendientes[id] = { qty: q.value, cliente: cl.value };
            huboCambiosEnEdicion = true;
        }
        root.querySelectorAll('.admin-compras-apartado-qty').forEach(function (inp) {
            if (inp._comprasApartadoBound) return;
            inp._comprasApartadoBound = true;
            inp.addEventListener('change', function () {
                if (editandoZona !== ZONA_COMPRAS) return;
                marcarApartadoPendiente(inp.getAttribute('data-id'), true);
            });
        });
        root.querySelectorAll('.admin-compras-aa-cliente').forEach(function (sel) {
            if (sel._comprasAaBound) return;
            sel._comprasAaBound = true;
            sel.addEventListener('change', function () {
                if (editandoZona !== ZONA_COMPRAS) return;
                marcarApartadoPendiente(sel.getAttribute('data-id'), false);
            });
        });
        root.querySelectorAll('.admin-compras-cell').forEach(function (input) {
            if (input._comprasBound || input.classList.contains('admin-compras-auditoria')) return;
            input._comprasBound = true;
            var timerCell = null;
            input.addEventListener('input', function () {
                if (timerCell) clearTimeout(timerCell);
                timerCell = setTimeout(function () {
                    timerCell = null;
                    var f = filaPorId(input.getAttribute('data-id'));
                    var col = parseInt(input.getAttribute('data-col'), 10);
                    if (!f || isNaN(col)) return;
                    aplicarCambioCompras(root, f, col, input.value);
                }, 200);
            });
            input.addEventListener('change', function () {
                if (timerCell) { clearTimeout(timerCell); timerCell = null; }
                var f = filaPorId(input.getAttribute('data-id'));
                var col = parseInt(input.getAttribute('data-col'), 10);
                if (!f || isNaN(col)) return;
                aplicarCambioCompras(root, f, col, input.value);
            });
        });
        root.querySelectorAll('.admin-compras-cell-select').forEach(function (sel) {
            if (sel._comprasBound) return;
            sel._comprasBound = true;
            sel.addEventListener('change', function () {
                if (global.ObebeAdminCamposUi) {
                    ObebeAdminCamposUi.toggleOtroInput(sel);
                    if (sel.value === ObebeAdminCamposUi.OTRO) ObebeAdminCamposUi.enfocarInputOtro(sel);
                }
                var f = filaPorId(sel.getAttribute('data-id'));
                var col = parseInt(sel.getAttribute('data-col'), 10);
                if (!f || isNaN(col)) return;
                aplicarCambioCompras(root, f, col, leerValorSelectCompras(sel));
            });
        });
        root.querySelectorAll('.admin-compras-cell-otro').forEach(function (inp) {
            if (inp._comprasBound) return;
            inp._comprasBound = true;
            function syncOtro() {
                var row = inp.closest('tr');
                var col = parseInt(inp.getAttribute('data-col'), 10);
                var sel = row ? row.querySelector('.admin-compras-cell-select[data-col="' + col + '"]') : null;
                var f = filaPorId(inp.getAttribute('data-id'));
                if (!f || !sel) return;
                aplicarCambioCompras(root, f, col, leerValorSelectCompras(sel));
            }
            inp.addEventListener('input', syncOtro);
            inp.addEventListener('change', syncOtro);
        });
    }

    function celdasParaInventario(fila) {
        var celdas = (fila.celdas || []).slice();
        var i;
        for (i = celdas.length; i < 29; i++) celdas.push('');
        var foto = String(celdas[9] || '');
        if (foto.indexOf('compras/') === 0) celdas[9] = '';
        var qtyApart = cantidadApartadoFila(fila);
        var etqMayoreo = etiquetaClienteApartado(fila);
        var aaCompras = String(celdas[COL_AA_APARTADO] || '').trim();
        if (etqMayoreo) {
            /* Apartada por cliente mayoreo: sube al stock con AA = cliente, AB = piezas. */
            celdas[COL_AA_APARTADO] = etqMayoreo;
            if (qtyApart < 1) qtyApart = 1;
        } else if (aaCompras) {
            /* APARTADO manual u otro cliente marcado en Compras: se conserva tal cual. */
            celdas[COL_AA_APARTADO] = aaCompras.toUpperCase();
            if (qtyApart < 1) qtyApart = 1;
        }
        if (qtyApart > 0) {
            celdas[COL_AA_APARTADO] = String(celdas[COL_AA_APARTADO] || '').trim() || ETIQUETA_APARTADO_GENERICO;
            celdas[COL_AB_APARTADO] = String(qtyApart);
            var idxCarr = idxCols();
            if (idxCarr.carrusel != null) celdas[idxCarr.carrusel] = '';
        } else {
            celdas[COL_AB_APARTADO] = '';
            if (String(celdas[COL_AA_APARTADO] || '').trim().toLowerCase() === 'apartado') {
                celdas[COL_AA_APARTADO] = '';
            }
        }
        return celdas;
    }

    function celdasParaInventarioEarly(fila) {
        var celdas = (fila.celdas || []).slice();
        var i;
        for (i = celdas.length; i < 29; i++) celdas.push('');
        var idx = idxCols();
        if (idx.carrusel != null && celdas[idx.carrusel] != null) celdas[idx.carrusel] = '';
        if (idx.ofertaSemanal != null && celdas[idx.ofertaSemanal] != null) {
            celdas[idx.ofertaSemanal] = '';
        }
        return celdas;
    }

    function enviarAlInventario(payload) {
        return ObebeAdminBackend.callAdminApi('importInventarioAppend', { filas: payload }).catch(function (err) {
            if (!/desconocida/i.test(String(err && err.message || ''))) throw err;
            return payload.reduce(function (cadena, fila) {
                return cadena.then(function () {
                    return ObebeAdminBackend.callAdminApi('appendRow', { celdas: fila.celdas }).then(function (res) {
                        if (!res || res.ok === false) {
                            throw new Error((res && res.error) || 'No se pudo subir al inventario');
                        }
                    });
                });
            }, Promise.resolve());
        }).then(function (res) {
            if (res && res.ok === false) {
                throw new Error(res.error || 'No se pudo subir al inventario');
            }
        });
    }

    function filasSinEarlyAccess() {
        return filasActivasEnCompras().filter(function (f) {
            /* Las apartadas por un pedido de mayoreo ya pasaron por early access: no son nuevas. */
            return !f.earlyAccess && !f.earlyAccessSuspendidoPorPedido && !filaApartadaMayoreo(f);
        });
    }

    function refsDesdeLista(list) {
        var col = idxCols().imagen != null ? idxCols().imagen : 0;
        var out = [];
        (list || []).forEach(function (f) {
            var r = parseInt(f.celdas && f.celdas[col], 10);
            if (!isNaN(r) && r > 0) out.push(r);
        });
        return out;
    }

    function filasComprasMarcadasSubidas() {
        var sub = filas.filter(function (f) { return f.enTienda || f.earlyAccess; });
        return sub.length ? sub : filas.slice();
    }

    function idsInventarioPorRefsCompras(refs, filasInv) {
        if (global.ObebeAdminData && ObebeAdminData.idsBorrarInventarioPorRefs) {
            return ObebeAdminData.idsBorrarInventarioPorRefs(refs, filasInv);
        }
        return [];
    }

    function ejecutarBorradoInventarioCompras(root, ids, refs) {
        var refsSet = {};
        (refs || []).forEach(function (r) { refsSet[String(r)] = true; });
        subiendo = true;
        aviso = 'Borrando del inventario…';
        pintar(root);
        return ObebeAdminBackend.callAdminApi('deleteRows', { filas: ids }).then(function (res) {
            if (res && res.ok === false) {
                throw new Error(res.error || 'No se pudo borrar del inventario');
            }
            filas.forEach(function (f) {
                var col = idxCols().imagen != null ? idxCols().imagen : 0;
                var r = parseInt(f.celdas && f.celdas[col], 10);
                if (!isNaN(r) && refsSet[String(r)]) {
                    f.earlyAccess = false;
                    f.earlyAccessEn = null;
                    f.enTienda = false;
                    f.enTiendaEn = null;
                }
            });
            if (global.ObebeComprasEarlyStore) {
                ObebeComprasEarlyStore.quitarRefs(refs);
            }
            persistir();
            aviso = 'Se quitaron ' + ids.length + ' fila(s) del inventario. Solo siguen en Compras.';
            document.dispatchEvent(new CustomEvent('obebe-compras-a-inventario'));
        }).catch(function (err) {
            aviso = (err && err.message) || 'No se pudo quitar del inventario.';
        }).then(function () {
            subiendo = false;
            pintar(root);
        });
    }

    function inventarioFilasParaBuscar() {
        var st = global.ObebeAdminData && ObebeAdminData.getEstado ? ObebeAdminData.getEstado() : null;
        return (st && st.filas) || [];
    }

    function resolverFilasInventarioParaBorrado() {
        var inv = inventarioFilasParaBuscar();
        if (inv.length) return Promise.resolve(inv);
        if (global.ObebeAdminData && ObebeAdminData.cargarInventario) {
            return ObebeAdminData.cargarInventario(true).then(function (pack) {
                return (pack && pack.filas) || [];
            });
        }
        return Promise.resolve([]);
    }

    /** Ya no se ofrece borrar inventario al abrir Compras (causaba pérdida accidental). */
    function ofrecerLimpiarInventarioDuplicado() {
        return Promise.resolve();
    }

    var KEY_QUITAR_VERDE_TODO = 'obebe_compras_quitar_verde_todo_20261201a';
    var KEY_QUITAR_VENDIDAS_NATY = 'obebe_compras_quitar_vendidas_naty_20261127i';
    /** 0 = quitar fila completa; N = restar N piezas de la cantidad. */
    var VENDIDAS_NATY_REFS = {
        '629': 0, '622': 0, '568': 0, '562': 0, '571': 0,
        '552': 1, '609': 1, '566': 0, '606': 2, '608': 1,
        '581': 0, '611': 0, '598': 1, '553': 0, '549': 1,
        '564': 0, '569': 0, '567': 0, '576': 0, '623': 0,
        '625': 0, '624': 0, '626': 0, '582': 0, '551': 1
    };

    function earlyAccessBloqueado() {
        try { return !!localStorage.getItem(KEY_QUITAR_VERDE_TODO); } catch (e) { return false; }
    }

    function hayEarlyAccessLocal() {
        if (filas.some(function (f) { return f && (f.earlyAccess || f.earlyAccessEn); })) return true;
        if (global.ObebeComprasEarlyStore && ObebeComprasEarlyStore.leerTodos) {
            try {
                var map = ObebeComprasEarlyStore.leerTodos() || {};
                if (Object.keys(map).length) return true;
            } catch (e) { /* ignore */ }
        }
        return false;
    }

    /** Quita flags verdes de filas + EarlyStore (sin one-shot). */
    function stripEarlyAccessLocal(opts) {
        opts = opts || {};
        var n = 0;
        var refs = [];
        filas.forEach(function (f) {
            if (!f) return;
            if (f.earlyAccess || f.earlyAccessEn) n += 1;
            f.earlyAccess = false;
            f.earlyAccessEn = null;
            var r = refNumeroFila(f);
            if (!isNaN(r) && r > 0) refs.push(r);
        });
        if (global.ObebeComprasEarlyStore) {
            if (ObebeComprasEarlyStore.reemplazarRefs) ObebeComprasEarlyStore.reemplazarRefs([]);
            else if (refs.length) ObebeComprasEarlyStore.quitarRefs(refs);
        }
        if (opts.persistir !== false && n > 0) persistir();
        return n;
    }

    /**
     * One-shot histórico: limpia verdes inconsistentes una sola vez.
     * Si la clave ya existe, NO vuelve a quitar early access (para no borrar
     * un early access recién activado al remontar Compras).
     */
    function desmarcarTodoVerdeEarlyAccess(root) {
        var yaHecho = false;
        try { yaHecho = !!localStorage.getItem(KEY_QUITAR_VERDE_TODO); } catch (e0) { /* ignore */ }
        if (yaHecho) {
            return Promise.resolve({ ok: true, omitido: true, n: 0 });
        }
        var clearTs = Date.now();
        var n = stripEarlyAccessLocal({ persistir: true });
        if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.marcarEarlyClearLocal) {
            ObebeAdminMayoreoCloud.marcarEarlyClearLocal(clearTs);
        } else {
            try { localStorage.setItem('obebe_compras_early_clear_ts', String(clearTs)); } catch (eClear) { /* */ }
        }
        try { localStorage.setItem(KEY_QUITAR_VERDE_TODO, String(clearTs)); } catch (e1) { /* */ }
        try { localStorage.setItem('obebe_compras_reparo_verdes_undo_20261127c', 'replaced'); } catch (e2) { /* */ }
        aviso = '';
        if (n && root) pintar(root);
        var pushEarly = (global.ObebeAdminMayoreoCloud &&
            ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty)
            ? ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty({ forzarVacio: true })
            : Promise.resolve({ ok: true });
        return pushEarly.then(function () {
            return { ok: true, n: n };
        }).catch(function () {
            return { ok: true, n: n };
        });
    }

    /** Quita de Compras refs ya vendidas a Naty (o resta piezas parciales). */
    function quitarVendidasNatyDeCompras(root) {
        try {
            if (localStorage.getItem(KEY_QUITAR_VENDIDAS_NATY)) {
                return Promise.resolve({ ok: true, omitido: true });
            }
        } catch (e0) { /* ignore */ }
        var idx = idxCols();
        var colStock = idx.stock != null ? idx.stock : 2;
        var quitadas = 0;
        var restadas = 0;
        var pzas = 0;
        var refsTocadas = [];
        var nuevas = [];
        filas.forEach(function (f) {
            if (!f || f.enTienda) {
                nuevas.push(f);
                return;
            }
            var r = refNumeroFila(f);
            var key = String(r);
            if (isNaN(r) || !Object.prototype.hasOwnProperty.call(VENDIDAS_NATY_REFS, key)) {
                nuevas.push(f);
                return;
            }
            var quitar = VENDIDAS_NATY_REFS[key];
            var stock = Math.max(0, Math.floor(numCelda(f.celdas && f.celdas[colStock])));
            refsTocadas.push(r);
            if (!quitar || quitar <= 0 || quitar >= stock) {
                quitadas += 1;
                pzas += stock > 0 ? stock : 1;
                return;
            }
            var queda = stock - quitar;
            f.celdas[colStock] = String(queda);
            var abN = cantidadApartadoFila(f);
            if (abN > queda) setCantidadApartado(f, queda);
            recalcular(f.celdas);
            f.earlyAccess = false;
            f.earlyAccessEn = null;
            f.actualizadoEn = Date.now();
            nuevas.push(f);
            restadas += 1;
            pzas += quitar;
        });
        filas = nuevas;
        try { localStorage.setItem(KEY_QUITAR_VENDIDAS_NATY, String(Date.now())); } catch (e1) { /* */ }
        if (!quitadas && !restadas) {
            return Promise.resolve({ ok: true, quitadas: 0, restadas: 0, pzas: 0 });
        }
        if (global.ObebeComprasEarlyStore && refsTocadas.length) {
            ObebeComprasEarlyStore.quitarRefs(refsTocadas);
        }
        persistir();
        var partes = [];
        if (quitadas) partes.push('se quitaron ' + quitadas + ' ref(s)');
        if (restadas) partes.push('se restaron piezas en ' + restadas + ' ref(s)');
        aviso = partes.length
            ? (partes.join('; ') + ' (ventas Naty, ' + pzas + ' pza(s)).')
            : '';
        if (root) pintar(root);
        return Promise.resolve({ ok: true, quitadas: quitadas, restadas: restadas, pzas: pzas });
    }

    function quitarDelInventario(root, listaFilas) {
        if (subiendo || !filas.length || !global.ObebeAdminBackend || !global.ObebeAdminDialog) return;
        listaFilas = listaFilas && listaFilas.length ? listaFilas : filas;
        var refs = refsDesdeLista(listaFilas);
        if (!refs.length) {
            aviso = 'No hay refs en Compras.';
            pintar(root);
            return;
        }
        resolverFilasInventarioParaBorrado().then(function (filasInv) {
            var ids = idsInventarioPorRefsCompras(refs, filasInv);
            if (!ids.length) {
                return;
            }
            ObebeAdminDialog.confirm({
                title: '¿Quitar del inventario?',
                message: 'Se borran ' + ids.length + ' fila(s) del inventario. Siguen solo en Compras.',
                confirmText: 'Borrar del inventario',
                cancelText: 'Cancelar',
                variant: 'danger'
            }).then(function (ok) {
                if (!ok) return;
                ejecutarBorradoInventarioCompras(root, ids, refs);
            });
        });
    }

    var KEY_REFS_PUBLICADAS = 'obebe_compras_refs_publicadas_v1';
    var KEY_VACIAR_COMPRAS_SUBIDAS = 'obebe_compras_vaciar_ya_subidas_20261201e';

    function leerRefsPublicadas() {
        try {
            var raw = localStorage.getItem(KEY_REFS_PUBLICADAS);
            var o = raw ? JSON.parse(raw) : {};
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function marcarRefsPublicadas(refs) {
        var map = leerRefsPublicadas();
        var t = Date.now();
        (refs || []).forEach(function (r) {
            var n = parseInt(r, 10);
            if (!isNaN(n) && n > 0) map[String(n)] = t;
        });
        try { localStorage.setItem(KEY_REFS_PUBLICADAS, JSON.stringify(map)); } catch (e) { /* */ }
        return map;
    }

    function refYaPublicada(ref) {
        var n = parseInt(ref, 10);
        if (isNaN(n) || n < 1) return false;
        return !!leerRefsPublicadas()[String(n)];
    }

    function marcarComprasPublicadasEnTienda(subset) {
        var ids = {};
        (subset || []).forEach(function (f) { ids[f.id] = true; });
        var refs = [];
        var n = 0;
        filas = filas.filter(function (f) {
            if (!ids[f.id]) return true;
            n += 1;
            var idx = idxCols();
            var col = idx.imagen != null ? idx.imagen : 0;
            var r = parseInt(f.celdas && f.celdas[col], 10);
            if (!isNaN(r) && r > 0) refs.push(r);
            return false;
        });
        if (refs.length) marcarRefsPublicadas(refs);
        if (global.ObebeComprasEarlyStore && refs.length) {
            ObebeComprasEarlyStore.quitarRefs(refs);
        }
        persistir();
        /* Quita de early access de NATY lo ya subido (también si no queda ningún early). */
        if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty) {
            ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty({ forzarVacio: true })
                .catch(function () { /* el push normal de compras lo reintenta */ });
        }
        editandoZona = null;
        document.dispatchEvent(new CustomEvent('obebe-compras-a-inventario'));
        return n;
    }

    var KEY_VACIAR_COMPRAS_20261211 = 'obebe_compras_vaciar_total_20261211';

    var KEY_SANEAR_EARLY_NUBE = 'obebe_early_nube_sanear_20261211';

    /** Al abrir Compras: si aquí ya no hay early access, vacía el que quedó viejo en la lista de NATY. */
    /**
     * Los vaciados de una sola vez (dic 2026) se marcaban por navegador: en un equipo nuevo
     * volvían a vaciar Compras y subían la lista vacía a la nube. Ahora solo se marcan como hechos.
     */
    function marcarVaciadosUnaVezHechos() {
        try {
            var t = String(Date.now());
            if (!localStorage.getItem(KEY_VACIAR_COMPRAS_20261211)) {
                localStorage.setItem(KEY_VACIAR_COMPRAS_20261211, t);
            }
            if (!localStorage.getItem(KEY_VACIAR_COMPRAS_SUBIDAS)) {
                localStorage.setItem(KEY_VACIAR_COMPRAS_SUBIDAS, t);
            }
            if (!localStorage.getItem(KEY_QUITAR_VERDE_TODO)) {
                localStorage.setItem(KEY_QUITAR_VERDE_TODO, t);
            }
            if (!localStorage.getItem(KEY_QUITAR_VENDIDAS_NATY)) {
                localStorage.setItem(KEY_QUITAR_VENDIDAS_NATY, t);
            }
        } catch (e) { /* ignore */ }
    }

    function sanearEarlyNubeUnaVez() {
        if (hayEarlyAccessEnCompras()) return;
        if (!global.ObebeAdminMayoreoCloud || !ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty) return;
        /* Sin forzar: solo publica el vaciado si la nube todavía conserva early viejo. */
        ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty().catch(function () { /* se reintenta al abrir Compras */ });
    }

    function quitarEarlyAccessNaty(root) {
        if (subiendo || !global.ObebeAdminDialog) return;
        var activas = filas.filter(function (f) { return f.earlyAccess && !f.enTienda; });
        if (!activas.length) {
            aviso = 'No hay filas con early access.';
            pintar(root);
            return;
        }
        var n = activas.length;
        ObebeAdminDialog.confirm({
            title: '¿Quitar early access?',
            message: 'Los clientes de mayoreo dejarán de ver ' + n + ' artículo(s) en Pedidos (filtro Early access).',
            confirmText: 'Sí, quitar early access',
            cancelText: 'Cancelar',
            cancelDanger: true,
            confirmSuccess: true
        }).then(function (ok) {
            if (!ok) return;
            var refs = global.ObebeComprasEarlyStore
                ? ObebeComprasEarlyStore.refsDesdeFilas(activas)
                : [];
            var ids = {};
            activas.forEach(function (f) { ids[f.id] = true; });
            filas.forEach(function (f) {
                if (ids[f.id]) {
                    f.earlyAccess = false;
                    f.earlyAccessEn = null;
                    f.actualizadoEn = Date.now();
                    f.editadoManualEn = f.actualizadoEn;
                }
            });
            if (global.ObebeComprasEarlyStore && refs.length) {
                ObebeComprasEarlyStore.quitarRefs(refs);
            }
            sincronizarEarlyStoreDesdeFilas();
            persistir();
            setAvisoTemporal('Early access quitado en ' + n + ' artículo(s).', root, 5000);
            var pushQuitar = (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.pushComprasAhora)
                ? ObebeAdminModulosCloud.pushComprasAhora()
                : Promise.resolve({ ok: true });
            pushQuitar.catch(function () { return null; }).then(function () {
                if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty) {
                    return ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty({ forzarVacio: true });
                }
                return { ok: true };
            }).catch(function () { /* ignore */ })
                .then(function () {
                    document.dispatchEvent(new CustomEvent('obebe-compras-early-access'));
                });
        });
    }

    function earlyAccessNaty(root) {
        if (subiendo || !filas.length || !global.ObebeAdminDialog || !global.ObebeAdminBackend) return;
        var pendientes = filasSinEarlyAccess();
        if (!pendientes.length) {
            aviso = 'Todos los artículos de Compras ya tienen early access.';
            pintar(root);
            return;
        }
        var n = pendientes.length;
        ObebeAdminDialog.confirm({
            title: '¿Subir a early access?',
            message: 'Los clientes de mayoreo verán ' + n + ' artículo' + (n === 1 ? '' : 's') + ' en early access.',
            confirmText: 'Sí, activar early access',
            cancelText: 'Cancelar',
            variant: 'ok',
            cancelDanger: true,
            confirmSuccess: true
        }).then(function (ok) {
            if (!ok) return;
            aviso = '';
            try { localStorage.removeItem('obebe_compras_early_clear_ts'); } catch (eC) { /* */ }
            var t = Date.now();
            var ids = {};
            var refs = [];
            pendientes.forEach(function (f) { ids[f.id] = true; });
            filas.forEach(function (f) {
                if (!ids[f.id]) return;
                var refN = asegurarRefFilaCompras(f);
                if (refN > 0) refs.push(refN);
                f.earlyAccess = true;
                f.earlyAccessEn = t;
                f.actualizadoEn = t;
                f.editadoManualEn = t;
                f.earlyAccessSuspendidoPorPedido = false;
                f.mayoreoPublicarPendiente = false;
                asignarFotoColJ(f);
            });
            if (global.ObebeComprasEarlyStore && refs.length) {
                ObebeComprasEarlyStore.marcarRefs(refs);
            }
            sincronizarEarlyStoreDesdeFilas();
            persistir();
            setAvisoTemporal(
                'Los clientes de mayoreo verán ' + n + ' artículo' + (n === 1 ? '' : 's') + ' en early access.',
                root,
                5000
            );
            subiendo = false;
            /* Primero sube Compras y luego publica la lista early; si no, la otra pestaña o un
               sync en paralelo podía publicar la lista vieja (vacía). */
            var pushCompras = (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.pushComprasAhora)
                ? ObebeAdminModulosCloud.pushComprasAhora()
                : Promise.resolve({ ok: true });
            pushCompras.catch(function () { return null; }).then(function () {
                if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty) {
                    return ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty();
                }
                return { ok: true };
            }).then(function (res) {
                if (res && res.ok === false && !res.offline) {
                    setAvisoTemporal('No se pudo publicar early access: ' + (res.error || 'error de red') +
                        '. Se reintenta al abrir Compras.', root, 8000);
                }
                document.dispatchEvent(new CustomEvent('obebe-compras-early-access'));
            }).catch(function () { /* local ya marcado */ });
        });
    }

    function subirComprasAInventario(root) {
        if (subiendo || !global.ObebeAdminDialog || !global.ObebeAdminBackend) return;
        var candidatas = filtrarCandidatasSubirInventario(filasActivasEnCompras());
        if (!candidatas.length) {
            aviso = 'Primero sube a early access. Luego podrás subir a inventario.';
            pintar(root);
            return;
        }
        var n = candidatas.length;
        var nApart = candidatas.filter(function (f) {
            return celdaApartadoMarcada(f) || filaApartadaPorClienteMayoreo(f);
        }).length;
        var msg = 'Se publican ' + n + ' artículo(s) en inventario y salen de Compras.';
        if (nApart) {
            msg += ' ' + nApart + ' apartado(s) suben con quién los apartó (AA) y la cantidad (AB). El stock se descuenta al confirmar la venta.';
        }
        ObebeAdminDialog.pedirFecha({
            title: '¿Subir a inventario?',
            message: msg,
            label: '¿En qué fecha llegó? (columna K)',
            confirmText: 'Sí, subir',
            cancelText: 'Cancelar'
        }).then(function (fechaLlegada) {
            if (!fechaLlegada) return;
            subiendo = true;
            aviso = '';
            var colFechaK = (global.ObebeAdminData && ObebeAdminData.idxInventario &&
                ObebeAdminData.idxInventario().fechaStock != null)
                ? ObebeAdminData.idxInventario().fechaStock : 10;
            var payload = candidatas.map(function (f) {
                var celdas = celdasParaInventario(f);
                celdas[colFechaK] = fechaLlegada;
                return { celdas: celdas };
            });
            pintar(root);
            enviarAlInventario(payload).then(function () {
                var nPub = marcarComprasPublicadasEnTienda(candidatas);
                var recarga = (global.ObebeAdminData && ObebeAdminData.cargarInventario)
                    ? ObebeAdminData.cargarInventario(true)
                    : Promise.resolve();
                return recarga.then(function () {
                    if (global.ObebeAdminData && ObebeAdminData.liberarApartadosMayoreoAhora) {
                        return ObebeAdminData.liberarApartadosMayoreoAhora();
                    }
                    return null;
                }).then(function () {
                    subiendo = false;
                    setAvisoTemporal(
                        'Se vació Compras (' + nPub + ' artículo(s) ya subidos a inventario).',
                        root,
                        4000
                    );
                });
            }).catch(function (err) {
                subiendo = false;
                aviso = (err && err.message) || 'No se pudo subir al inventario.';
                pintar(root);
            });
        });
    }

    function mapaRefsInventarioActual() {
        var map = Object.create(null);
        var st = global.ObebeAdminData && ObebeAdminData.getEstado ? ObebeAdminData.getEstado() : null;
        var inv = (st && st.filas) || [];
        var col = 0;
        if (global.ObebeAdminData && ObebeAdminData.idxInventario) {
            var idx = ObebeAdminData.idxInventario();
            col = idx.imagen != null ? idx.imagen : 0;
        }
        inv.forEach(function (f) {
            var r = parseInt(f && f.ref, 10);
            if (isNaN(r) || r < 1) {
                r = parseInt(f && f.celdas && f.celdas[col], 10);
            }
            if (!isNaN(r) && r > 0) map[String(r)] = true;
        });
        return map;
    }

    function aplicarDetectadas() {
        if (global.ObebeComprasStore) {
            ObebeComprasStore.absorberDetectadas();
            filas = ObebeComprasStore.getAll();
        } else {
            filas = [];
        }
        if (!filas.length && global.OBEBE_COMPRAS_DETECTADAS && global.OBEBE_COMPRAS_DETECTADAS.length) {
            filas = (global.OBEBE_COMPRAS_DETECTADAS || []).filter(function (row) {
                var c = row.celdas || row;
                var r = parseInt(c[0], 10);
                return isNaN(r) || r < 1 || !refYaPublicada(r);
            });
        }
        /* Una ref marcada como publicada solo se quita de Compras si de verdad está en el
           inventario; si no, es un artículo vuelto a capturar y debe conservarse. */
        var enInventario = mapaRefsInventarioActual();
        filas = filas.filter(function (f) {
            var r = refNumeroFila(f);
            if (isNaN(r) || r < 1 || !refYaPublicada(r)) return true;
            return !enInventario[String(r)];
        });
    }

    /* Una vez: quita de Compras las filas viejas que reaparecieron (no están en compras-detectadas.js
       ni son filas agregadas a mano desde el 22/12/2026). Deja marca de borrado para que no vuelvan. */
    var KEY_LIMPIEZA_VIEJAS = 'obebe_compras_limpieza_viejas_20261224';
    var DESDE_FILAS_MANUALES = new Date(2026, 11, 22).getTime();

    function limpiarFilasViejasUnaVez() {
        try {
            if (localStorage.getItem(KEY_LIMPIEZA_VIEJAS)) return false;
        } catch (e0) { return false; }
        var det = global.OBEBE_COMPRAS_DETECTADAS || [];
        if (!det.length || !filas.length) return false;
        var validas = Object.create(null);
        det.forEach(function (row) { if (row && row.id) validas[row.id] = true; });
        var viejas = filas.filter(function (f) {
            if (!f || !f.id || validas[f.id] || f.enTienda) return false;
            var m = /^com-man-(\d+)/.exec(f.id);
            if (m && Number(m[1]) >= DESDE_FILAS_MANUALES) return false;
            return true;
        });
        try { localStorage.setItem(KEY_LIMPIEZA_VIEJAS, String(Date.now())); } catch (e1) { /* ignore */ }
        if (!viejas.length || viejas.length > 80) return false;
        var ids = viejas.map(function (f) { return f.id; });
        var quitar = Object.create(null);
        ids.forEach(function (id) { quitar[id] = true; });
        if (global.ObebeComprasStore && ObebeComprasStore.marcarEliminadas) {
            ObebeComprasStore.marcarEliminadas(ids);
        }
        filas = filas.filter(function (f) { return !quitar[f.id]; });
        persistirEnVivo();
        if (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.flushPushCompras) {
            ObebeAdminModulosCloud.flushPushCompras();
        }
        return true;
    }

    function refsParaRecuperarCompras() {
        var refs = [];
        var map = global.ObebeComprasEarlyStore ? ObebeComprasEarlyStore.leerTodos() : {};
        refs = Object.keys(map || {});
        if (refs.length) return refs;
        var det = global.OBEBE_COMPRAS_DETECTADAS || [];
        var col = idxCols().imagen != null ? idxCols().imagen : 0;
        det.forEach(function (row) {
            var c = row.celdas || row;
            var r = parseInt(c[col], 10);
            if (!isNaN(r) && r > 0) refs.push(String(r));
        });
        return refs.filter(function (v, i, a) { return a.indexOf(v) === i; });
    }

    function recuperarComprasDesdeInventario() {
        try {
            if (localStorage.getItem(KEY_VACIAR_COMPRAS_SUBIDAS)) {
                return Promise.resolve(false);
            }
        } catch (eRec) { /* ignore */ }
        if (filas.length) return Promise.resolve(false);
        var refsBuscar = refsParaRecuperarCompras().filter(function (r) { return !refYaPublicada(r); });
        if (!refsBuscar.length) return Promise.resolve(false);

        function construirDesdeFilasInv(stFilas) {
            if (!stFilas || !stFilas.length) return false;
            var colRef = idxCols().imagen != null ? idxCols().imagen : 0;
            var byRef = {};
            stFilas.forEach(function (f) {
                var r = f.ref || parseInt(f.celdas && f.celdas[colRef], 10);
                if (!isNaN(r) && r > 0) byRef[String(r)] = f;
            });
            var nuevas = [];
            refsBuscar.forEach(function (refStr) {
                var inv = byRef[refStr];
                if (!inv) return;
                var celdas = (inv.celdas || []).slice();
                var i;
                for (i = celdas.length; i < 29; i++) celdas.push('');
                nuevas.push({
                    celdas: celdas,
                    enTienda: true,
                    enTiendaEn: Date.now(),
                    earlyAccess: false
                });
            });
            if (!nuevas.length) return false;
            if (global.ObebeComprasStore) {
                filas = ObebeComprasStore.reemplazar(nuevas);
            } else {
                filas = nuevas;
            }
            if (global.ObebeComprasEarlyStore) {
                ObebeComprasEarlyStore.quitarRefs(refsBuscar);
            }
            aviso = 'Se recuperaron ' + nuevas.length + ' artículo(s) en Compras (ya en inventario/tienda).';
            return true;
        }

        var st = global.ObebeAdminData && ObebeAdminData.getEstado ? ObebeAdminData.getEstado() : null;
        if (st && st.filas && st.filas.length) {
            return Promise.resolve(construirDesdeFilasInv(st.filas));
        }
        if (global.ObebeAdminData && ObebeAdminData.cargarInventario) {
            return ObebeAdminData.cargarInventario(false).then(function (inv) {
                return construirDesdeFilasInv(inv && inv.filas);
            });
        }
        return Promise.resolve(false);
    }

    function traerDetectadas() {
        if (global.OBEBE_COMPRAS_DETECTADAS && global.OBEBE_COMPRAS_DETECTADAS.length) {
            return Promise.resolve();
        }
        return fetch('compras-detectadas.js?v=20261222', { cache: 'no-store' })
            .then(function (r) { return r.text(); })
            .then(function (text) {
                var i = text.indexOf('[');
                var j = text.lastIndexOf(']');
                if (i < 0 || j < i) return;
                global.OBEBE_COMPRAS_DETECTADAS = JSON.parse(text.slice(i, j + 1));
            })
            .catch(function () { /* se queda con lo que ya cargó el script */ });
    }

    function usuarioEditandoCeldaEnDom(root) {
        if (!root || typeof document === 'undefined') return false;
        var a = document.activeElement;
        if (!a || !root.contains(a)) return false;
        return a.classList && (
            a.classList.contains('admin-compras-auditoria') ||
            a.classList.contains('admin-compras-cell') ||
            a.classList.contains('admin-compras-cell-select') ||
            a.classList.contains('admin-compras-cell-otro')
        );
    }

    function mount(container) {
        var sesion = ++mountSesion;
        marcarVaciadosUnaVezHechos();

        /* Si ya había filas locales guardadas, se pueden mostrar al instante SIN absorber semillas nuevas
           ni tocar timestamps, mientras baja primero la verdad de Supabase. */
        var localesPrevias = global.ObebeComprasStore ? ObebeComprasStore.getAll() : [];
        if (localesPrevias && localesPrevias.length) {
            filas = localesPrevias;
            try {
                pintar(container);
            } catch (e0) { /* ignore */ }
        } else if (container) {
            container.innerHTML = '<div class="admin-loading">Sincronizando compras con la nube…</div>';
        }

        var syncP = (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.syncCompras)
            ? ObebeAdminModulosCloud.syncCompras().catch(function () { return false; })
            : Promise.resolve(false);

        Promise.all([traerDetectadas(), syncP]).then(function () {
            if (sesion !== mountSesion || !container) return;
            try {
                marcarVaciadosUnaVezHechos();
                /* Si el usuario ya empezó a escribir mientras terminaba la red, fusionar en memoria sin pisar su cursor. */
                if (usuarioEditandoCeldaEnDom(container)) {
                    if (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.fusionarCompras && global.ObebeComprasStore) {
                        var borradasMap = ObebeComprasStore.leerBorradasLocal ? ObebeComprasStore.leerBorradasLocal() : {};
                        filas = ObebeAdminModulosCloud.fusionarCompras(filas, ObebeComprasStore.getAll(), borradasMap);
                    }
                    return;
                }
                aplicarDetectadas();
                limpiarFilasViejasUnaVez();
                sanearEarlyNubeUnaVez();
                if (hayEarlyAccessEnCompras()) republicarEarlySiHay();
                return recuperarComprasDesdeInventario().then(function () {
                    if (sesion !== mountSesion || !container) return;
                    if (!usuarioEditandoCeldaEnDom(container)) {
                        pintar(container);
                    }
                });
            } catch (err) {
                container.innerHTML = '<p class="admin-banner">No se pudo mostrar Compras. ' +
                    esc(err && err.message) + '</p>';
            }
        });
    }

    global.ObebeAdminCompras = {
        mount: mount,
        earlyAccessBloqueado: earlyAccessBloqueado,
        KEY_QUITAR_VERDE_TODO: KEY_QUITAR_VERDE_TODO
    };
})(window);
