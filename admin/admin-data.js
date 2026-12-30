(function (global) {
    'use strict';

    var SPREADSHEET_ID = '195xshQr985FH1FI4xzBhQrvrBEayAE5_manTNrfH-ko';
    var HOJA_INVENTARIO = 'INVENTARIO';
    var HOJA_VENTAS = 'VENTAS';
    var HOJA_MAYOREO = 'MAYOREO';
    /** Clientes que se gestionan en hoja MAYOREO (no en ranking Clientes retail). Siguen en VENTAS. */
    var CLIENTES_SOLO_MAYOREO = ['naty'];
    var CLIENTE_MAYOREO_DEFAULT = 'NATY';
    /** gid de cada pestaña (htmlview del libro). /export?gid=… ignora filtros ocultos en Sheets. */
    var GID_POR_HOJA = {
        INVENTARIO: 0,
        VENTAS: 915963655,
        MAYOREO: 1380760612
    };
    var MAYOREO_FILA_INICIO = 1;
    var MAYOREO_FILA_MAX = 95;
    var FILA_INICIO = 2;
    var FILA_ENCABEZADOS = 1;
    var INVENTARIO_NUM_COLS = 29;

    var IDX = {
        imagen: 0,
        nombre: 1,
        stock: 2,
        talla: 3,
        color: 4,
        tipo: 5,
        marca: 6,
        precio: 7,
        fechaStock: 10,
        precioMayoreo: 15,
        mayoreo: 17,
        precioMayoreo50: 21,
        segmento: 19,
        ubicacion: 27
    };

    /** Hoja VENTAS: datos en columnas B–N (A suele quedar vacía). Índices 0-based en CSV. */
    var VENTAS_COL_B = 1;
    var VENTAS_COL_N = 13;
    var VENTAS_ETIQUETAS = {
        1: 'B · Fecha',
        2: 'C · Artículo',
        3: 'D · Tipo',
        4: 'E · Precio',
        5: 'F · Talla',
        6: 'G · Color',
        7: 'H · Cat.',
        8: 'I · Cliente',
        9: 'J · Vendedor',
        10: 'K · Cuenta',
        11: 'L · Red social',
        12: 'M · Link',
        13: 'N · Teléfono'
    };

    var IDX_V = {
        fecha: VENTAS_COL_B,
        nombre: 2,
        tipo: 3,
        precio: 4,
        talla: 5,
        color: 6,
        segmento: 7,
        cliente: 8,
        vendedor: 9,
        cuenta: 10,
        redSocial: 11,
        link: 12,
        telefono: VENTAS_COL_N
    };

    var MESES_FECHA = {
        ene: 0, enero: 0, feb: 1, febrero: 1, mar: 2, marzo: 2, abr: 3, abril: 3,
        may: 4, mayo: 4, jun: 5, junio: 5, jul: 6, julio: 6, ago: 7, agosto: 7,
        sep: 8, sept: 8, septiembre: 8, oct: 9, octubre: 9, nov: 10, noviembre: 10,
        dic: 11, diciembre: 11
    };

    var IDX_M = {
        nombre: 1,
        cantidad: 2,
        talla: 3,
        color: 4,
        tipo: 5,
        marca: 6,
        precioRetail: 7,
        precioMayoreo: 8,
        costoNeto: 9
    };

    var CACHE_INV_KEY = 'obebe_admin_inv_cache_v1';
    var CACHE_VENTAS_KEY = 'obebe_admin_ventas_cache_v1';
    var CACHE_GASTOS_KEY = 'obebe_gastos_cache_v1';
    var GASTOS_LOCAL_KEY = 'obebe_gastos_operativos_v1';
    var LIMPIEZA_VENTAS_NEG_KEY = 'obebe_ventas_neg_migrado_v1';
    /** Ventas/stock hechos sin Apps Script; se fusionan al refrescar desde Sheets */
    var PENDING_SYNC_KEY = 'obebe_admin_pending_sync_v1';
    var HISTORICO_BD_KEY = 'obebe_historico_inventario_v1';
    var AGOTADOS_TS_KEY = 'obebe_agotados_ts_v1';
    var RESTOCK_MANUAL_KEY = 'obebe_restock_manual_refs_v1';
    var KEY_CLIENTES_OVERRIDE = 'obebe_clientes_override_v1';
    var MEMORY_VENTAS_TTL_MS = 5 * 60 * 1000;
    var STORAGE_VENTAS_TTL_MS = 20 * 60 * 1000;
    /** Memoria: evita re-fetch al cambiar de módulo */
    var MEMORY_INV_TTL_MS = 5 * 60 * 1000;
    /** localStorage: abre el panel al instante y refresca en segundo plano */
    var STORAGE_INV_TTL_MS = 20 * 60 * 1000;

    var estado = {
        filas: [],
        ventas: [],
        gastos: [],
        lineasMayoreo: [],
        encabezadosFila2: [],
        cargadoEn: null,
        ventasCargadoEn: null,
        gastosCargadoEn: null,
        mayoreoCargadoEn: null,
        error: null,
        errorVentas: null,
        errorMayoreo: null,
        sheetUrl: 'https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit',
        inventarioSyncEnCurso: false,
        ventasSyncEnCurso: false,
        avisoSupabase: ''
    };

    function guardarCacheInventarioLocal() {
        if (!estado.filas.length) return;
        try {
            localStorage.setItem(CACHE_INV_KEY, JSON.stringify({
                t: Date.now(),
                encabezadosFila2: estado.encabezadosFila2,
                filas: estado.filas
            }));
        } catch (e) {
            console.warn('[admin-data] cache inventario', e);
        }
    }

    function leerCacheInventarioLocal() {
        try {
            var raw = localStorage.getItem(CACHE_INV_KEY);
            if (!raw) return null;
            var o = JSON.parse(raw);
            if (!o || !o.t || !Array.isArray(o.filas) || !o.filas.length) return null;
            if (Date.now() - o.t > STORAGE_INV_TTL_MS) return null;
            return o;
        } catch (e) {
            return null;
        }
    }

    function aplicarFilasInventarioEnEstado(filas, encabezados, ts) {
        estado.filas = filas || [];
        estado.encabezadosFila2 = encabezados || [];
        estado.cargadoEn = ts || Date.now();
        programarUnificarMarcaGymShark(estado.filas);
    }

    function paqueteInventarioDesdeEstado() {
        sincronizarHistoricoInventario(estado.filas);
        return {
            filas: estado.filas,
            resumen: calcularResumen(estado.filas),
            encabezadosFila2: estado.encabezadosFila2
        };
    }

    function leerAgotadosTs() {
        try {
            var raw = localStorage.getItem(AGOTADOS_TS_KEY);
            var o = raw ? JSON.parse(raw) : {};
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function guardarAgotadosTs(map) {
        try {
            localStorage.setItem(AGOTADOS_TS_KEY, JSON.stringify(map || {}));
        } catch (e) { /* ignore */ }
    }

    function registrarAgotadoFila(filaSheet) {
        if (!filaSheet) return;
        var map = leerAgotadosTs();
        map[String(filaSheet)] = Date.now();
        guardarAgotadosTs(map);
    }

    function quitarAgotadoFila(filaSheet) {
        if (!filaSheet) return;
        var map = leerAgotadosTs();
        delete map[String(filaSheet)];
        guardarAgotadosTs(map);
    }

    function leerRestockManualRefs() {
        try {
            var raw = localStorage.getItem(RESTOCK_MANUAL_KEY);
            var o = raw ? JSON.parse(raw) : {};
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function marcarRestockManualRef(ref) {
        ref = parseInt(ref, 10);
        if (!ref || isNaN(ref)) return;
        var m = leerRestockManualRefs();
        m[String(ref)] = Date.now();
        try {
            localStorage.setItem(RESTOCK_MANUAL_KEY, JSON.stringify(m));
        } catch (e2) { /* ignore */ }
    }

    function refConRestockManualPermitido(ref) {
        ref = parseInt(ref, 10);
        if (!ref || isNaN(ref)) return false;
        return !!leerRestockManualRefs()[String(ref)];
    }

    function refApartadaPedidoMayoreoSiHay(ref) {
        ref = parseInt(ref, 10);
        if (!ref || isNaN(ref)) return false;
        return !!mapaRefsSiHayMayoreoActivos()[String(ref)];
    }

    function timestampAgotadoFila(filaSheet) {
        var map = leerAgotadosTs();
        return map[String(filaSheet)] || 0;
    }

    function notificarCambioStockInventario(filaSheet, stock) {
        stock = parseInt(stock, 10);
        if (isNaN(stock)) return;
        if (stock === 0) registrarAgotadoFila(filaSheet);
        else quitarAgotadoFila(filaSheet);
    }

    function claveHistoricoFila(f) {
        f = f || {};
        return [
            f.filaSheet || 0,
            f.ref || 0,
            norm(f.nombre),
            norm(f.talla),
            norm(f.color),
            norm(f.marca)
        ].join('|');
    }

    function leerHistoricoBd() {
        try {
            var raw = localStorage.getItem(HISTORICO_BD_KEY);
            var arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (e) {
            return [];
        }
    }

    function guardarHistoricoBd(arr) {
        try {
            localStorage.setItem(HISTORICO_BD_KEY, JSON.stringify(arr || []));
        } catch (e) {
            console.warn('[admin-data] historico bd', e);
        }
    }

    function copiarMetaHistorico(f, entry) {
        entry.ref = f.ref || 0;
        entry.nombre = f.nombre || '';
        entry.talla = f.talla || '';
        entry.color = f.color || '';
        entry.tipo = f.tipo || '';
        entry.marca = f.marca || '';
        entry.precio = f.precio || 0;
        entry.segmento = f.segmento || '';
        entry.filaSheet = f.filaSheet || entry.filaSheet || 0;
        entry.celdas = (f.celdas || []).slice();
        entry.actualizadoEn = Date.now();
    }

    function sincronizarHistoricoInventario(filas) {
        var bd = leerHistoricoBd();
        var byClave = {};
        bd.forEach(function (e) {
            if (e && e.clave) byClave[e.clave] = e;
        });
        (filas || []).forEach(function (f) {
            if (!f || !String(f.nombre || '').trim()) return;
            var k = claveHistoricoFila(f);
            var stock = f.stock || 0;
            if (!byClave[k]) {
                byClave[k] = {
                    clave: k,
                    cantidadRegistro: Math.max(0, stock),
                    creadoEn: Date.now(),
                    actualizadoEn: Date.now()
                };
                copiarMetaHistorico(f, byClave[k]);
            } else {
                var e = byClave[k];
                copiarMetaHistorico(f, e);
                if (stock > (e.cantidadRegistro || 0)) {
                    e.cantidadRegistro = stock;
                }
            }
        });
        var out = Object.keys(byClave).map(function (key) { return byClave[key]; });
        guardarHistoricoBd(out);
        return out;
    }

    /** Quita entradas del histórico local (no crea ventas ni movimientos). */
    function purgarHistoricoPorFilas(filas) {
        var quitar = Object.create(null);
        (filas || []).forEach(function (f) {
            if (!f) return;
            quitar[claveHistoricoFila(f)] = true;
        });
        var keys = Object.keys(quitar);
        if (!keys.length) return { ok: true, purgadas: 0 };
        var bd = leerHistoricoBd().filter(function (e) {
            return !(e && e.clave && quitar[e.clave]);
        });
        guardarHistoricoBd(bd);
        return { ok: true, purgadas: keys.length };
    }

    function stockLivePorClave(filas) {
        var map = {};
        (filas || []).forEach(function (f) {
            map[claveHistoricoFila(f)] = f.stock || 0;
        });
        return map;
    }

    /**
     * Piezas que de verdad pasaron por la fila: el pico visto o el stock más las ventas.
     * El alta vieja guardaba 1 aunque la cantidad fuera 0; ese 1 no es una pieza.
     */
    function piezasHistoricasEntry(entry, stockLive, vendidas) {
        var pico = parseInt(entry && entry.cantidadRegistro, 10) || 0;
        if (pico < 0) pico = 0;
        var stock = Math.max(0, parseInt(stockLive, 10) || 0);
        var nVentas = Math.max(0, parseInt(vendidas, 10) || 0);
        if (pico === 1 && stock === 0 && nVentas === 0) pico = 0;
        return Math.max(pico, stock + nVentas);
    }

    function entradaHistoricoVigente(entry, filas) {
        if (!entry || !entry.clave) return false;
        var viva = (filas || []).some(function (f) {
            return claveHistoricoFila(f) === entry.clave;
        });
        if (viva) return true;
        if (!entry.filaSheet) return true;
        var reusada = (filas || []).some(function (f) {
            return f.filaSheet === entry.filaSheet && claveHistoricoFila(f) !== entry.clave;
        });
        return !reusada;
    }

    function vendidasPorClaveHistorico(filas, ventas) {
        var porRef = {};
        var porNombre = {};
        var porNombreSolo = {};
        (filas || []).forEach(function (f) {
            var k = claveHistoricoFila(f);
            var ref = parseInt(f.ref, 10) || 0;
            if (ref > 0) {
                if (!porRef[ref]) porRef[ref] = [];
                porRef[ref].push(k);
            }
            var nk = [norm(f.nombre), norm(f.talla), norm(f.color)].join('|');
            if (!porNombre[nk]) porNombre[nk] = [];
            porNombre[nk].push(k);
            var solo = norm(f.nombre);
            if (solo) {
                if (!porNombreSolo[solo]) porNombreSolo[solo] = [];
                porNombreSolo[solo].push(k);
            }
        });
        function unica(lista) {
            if (!lista || !lista.length) return '';
            var primera = lista[0];
            for (var i = 1; i < lista.length; i++) {
                if (lista[i] !== primera) return '';
            }
            return primera;
        }
        var map = {};
        (ventas || []).forEach(function (v) {
            if (!esLineaVentaRetail(v)) return;
            var ref = parseInt(v.ref, 10) || parseRefMetaDesdeLink(v.link || '');
            var k = '';
            if (ref > 0) k = unica(porRef[ref]);
            if (!k) {
                k = unica(porNombre[[norm(v.nombre), norm(v.talla), norm(v.color)].join('|')]);
            }
            if (!k && norm(v.nombre)) k = unica(porNombreSolo[norm(v.nombre)]);
            if (!k) return;
            map[k] = (map[k] || 0) + 1;
        });
        return map;
    }

    function listarHistoricoInventario(filasLive, ventas) {
        filasLive = filasLive || estado.filas;
        var bd = sincronizarHistoricoInventario(filasLive);
        var stockMap = stockLivePorClave(filasLive);
        var vendidas = vendidasPorClaveHistorico(filasLive, ventas || estado.ventas || []);
        return bd.filter(function (e) {
            return entradaHistoricoVigente(e, filasLive);
        }).map(function (e) {
            var live = stockMap[e.clave];
            var stockLive = live == null ? 0 : live;
            var nVentas = vendidas[e.clave] || 0;
            return {
                entry: e,
                stockLive: stockLive,
                cantidadVista: piezasHistoricasEntry(e, stockLive, nVentas),
                vendidas: nVentas,
                agotado: stockLive === 0
            };
        }).filter(function (row) {
            return (row.cantidadVista || 0) > 0 || (row.stockLive || 0) > 0;
        }).sort(function (a, b) {
            return String(a.entry.nombre).localeCompare(String(b.entry.nombre), 'es');
        });
    }

    function filtrarHistoricoBd(items, query) {
        query = norm(query);
        if (!query) return items;
        return (items || []).filter(function (row) {
            var e = row.entry || {};
            var blob = [
                e.nombre, e.tipo, e.talla, e.color, e.marca, e.segmento, String(e.ref)
            ].join(' ').toLowerCase();
            return blob.indexOf(query) >= 0;
        });
    }

    /**
     * Costo neto de UNA pieza, en pesos.
     * Si la celda trae un costo en pesos, se usa ese.
     * Si está vacía o es un dólar (mismo criterio que compras), el costo es el 60 % del retail:
     * margen de 40 %, para no sumar 0 ni tratar el dólar como peso.
     */
    function costoNetoUnitarioMxn(celdas, precioUnitario) {
        var idx = idxInventario();
        var iNeto = idx.costoNeto != null ? idx.costoNeto : 12;
        var iPrecio = idx.precio != null ? idx.precio : 7;
        var neto = parseNum((celdas || [])[iNeto]);
        var retail = parseNum((celdas || [])[iPrecio]);
        if (!(retail > 0)) retail = Number(precioUnitario) || 0;
        var enDolares = neto > 0 && retail > 0 && neto < retail * 0.25 && neto < 500;
        if (neto > 0 && !enDolares) return neto;
        if (retail > 0) return Math.round(retail * 0.6);
        return 0;
    }

    function costoNetoDesdeCeldas(celdas, precioUnitario) {
        return costoNetoUnitarioMxn(celdas, precioUnitario);
    }

    function costoNetoHistoricoEntry(entry, filasLive) {
        var e = entry || {};
        var live = (filasLive || []).find(function (f) {
            if (e.filaSheet && f.filaSheet === e.filaSheet) return true;
            return claveHistoricoFila(f) === e.clave;
        });
        if (live && live.celdas) {
            var c = costoNetoDesdeCeldas(live.celdas, live.precio || e.precio);
            if (c > 0) return c;
        }
        return costoNetoDesdeCeldas(e.celdas, e.precio);
    }

    function totalVentasRetailHistorico(ventas) {
        var t = 0;
        (ventas || []).forEach(function (v) {
            if (esLineaVentaRetail(v)) t += Number(v.precio) || 0;
        });
        return Math.round(t * 100) / 100;
    }

    function calcularDashboardHistoricoInventario(filasLive, ventas) {
        var list = listarHistoricoInventario(filasLive, ventas);
        var hist = {
            valorRetail: 0,
            prendas: 0,
            invertido: 0,
            costoPiezasVendidasEst: 0
        };
        list.forEach(function (row) {
            var e = row.entry || {};
            var qty = row.cantidadVista || piezasHistoricasEntry(e, row.stockLive, row.vendidas);
            var precio = Number(e.precio) || 0;
            var costo = costoNetoHistoricoEntry(e, filasLive);
            if (!(costo > 0) && precio > 0) costo = Math.round(precio * 0.6);
            hist.valorRetail += precio * qty;
            hist.prendas += qty;
            hist.invertido += costo * qty;
            var vendidasEst = Math.max(0, qty - (row.stockLive || 0));
            hist.costoPiezasVendidasEst += costo * vendidasEst;
        });
        hist.valorRetail = Math.round(hist.valorRetail * 100) / 100;
        hist.invertido = Math.round(hist.invertido * 100) / 100;
        hist.costoPiezasVendidasEst = Math.round(hist.costoPiezasVendidasEst * 100) / 100;

        var totalVendido = totalVentasRetailHistorico(ventas);
        var gananciaHistorica = Math.round((totalVendido - hist.costoPiezasVendidasEst) * 100) / 100;

        var actual = {
            valorRetail: 0,
            prendas: 0,
            invertido: 0,
            gananciaPotencial: 0
        };
        (filasLive || []).forEach(function (f) {
            var s = f.stock || 0;
            if (s <= 0) return;
            var precio = Number(f.precio) || 0;
            var costo = costoNetoDesdeCeldas(f.celdas, precio);
            actual.valorRetail += precio * s;
            actual.invertido += costo * s;
        });
        actual.prendas = calcularResumen(filasLive || []).unidades;
        actual.valorRetail = Math.round(actual.valorRetail * 100) / 100;
        actual.invertido = Math.round(actual.invertido * 100) / 100;
        actual.gananciaPotencial = Math.round((actual.valorRetail - actual.invertido) * 100) / 100;

        return {
            historico: hist,
            totalVendidoRetail: totalVendido,
            gananciaHistorica: gananciaHistorica,
            actual: actual
        };
    }

    /** Datos listos sin red (para pintar UI de inmediato). */
    function snapshotInventarioCacheLocal() {
        if (estado.filas.length && estado.cargadoEn) {
            return paqueteInventarioDesdeEstado();
        }
        var c = leerCacheInventarioLocal();
        if (!c) return null;
        aplicarFilasInventarioEnEstado(c.filas, c.encabezadosFila2, c.t);
        return paqueteInventarioDesdeEstado();
    }

    function refrescarInventarioEnFondo() {
        if (usarSupabase() && supabaseListo()) {
            if (estado.inventarioSyncEnCurso) return;
            estado.inventarioSyncEnCurso = true;
            cargarInventarioDesdeSupabase().catch(function (err) {
                console.warn('[admin-data] sync inventario supabase', err.message || err);
            }).finally(function () {
                estado.inventarioSyncEnCurso = false;
            });
            return;
        }
        if (escrituraLocalHabilitada()) return;
        if (estado.inventarioSyncEnCurso) return;
        estado.inventarioSyncEnCurso = true;
        fetchTextoHoja(HOJA_INVENTARIO).then(function (texto) {
            estado.encabezadosFila2 = leerEncabezadosInventario(texto);
            estado.filas = parsearFilasInventario(texto);
            aplicarOverridesStockEnFilas(estado.filas, leerPendienteSync().stockByRow);
            estado.cargadoEn = Date.now();
            programarUnificarMarcaGymShark(estado.filas);
            guardarCacheInventarioLocal();
        }).catch(function (err) {
            console.warn('[admin-data] sync inventario fondo', err.message || err);
        }).finally(function () {
            estado.inventarioSyncEnCurso = false;
        });
    }

    function parseCSV(texto) {
        var filas = [];
        var fila = [];
        var celda = '';
        var enComillas = false;
        for (var i = 0; i < texto.length; i++) {
            var c = texto[i];
            var sig = texto[i + 1];
            if (c === '"') {
                if (enComillas && sig === '"') { celda += '"'; i++; }
                else enComillas = !enComillas;
            } else if (c === ',' && !enComillas) {
                fila.push(celda); celda = '';
            } else if ((c === '\n' || c === '\r') && !enComillas) {
                if (c === '\r' && sig === '\n') i++;
                fila.push(celda); celda = '';
                if (fila.length > 1 || (fila[0] && fila[0].trim())) filas.push(fila);
                fila = [];
            } else {
                celda += c;
            }
        }
        if (celda.length || fila.length) {
            fila.push(celda);
            if (fila.length > 1 || (fila[0] && fila[0].trim())) filas.push(fila);
        }
        return filas;
    }

    function parseNum(val) {
        var t = String(val || '').trim();
        if (!t) return 0;
        t = t.replace(/\$/g, '').replace(/\s/g, '');
        // Miles con punto (ej. $1.300 → 1300), como en el Sheet
        if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) {
            t = t.replace(/\./g, '').replace(',', '.');
        } else if (/^\d+,\d{1,2}$/.test(t)) {
            t = t.replace(',', '.');
        } else {
            t = t.replace(/,/g, '');
        }
        t = t.replace(/[^\d.-]/g, '');
        var n = parseFloat(t);
        return isNaN(n) ? 0 : n;
    }

    function parseStock(val) {
        var n = parseInt(String(val || '').trim(), 10);
        return isNaN(n) ? 0 : Math.max(0, n);
    }

    function parseMayoreoFlag(val) {
        var t = String(val || '').trim().toLowerCase();
        return t === 'si' || t === 'sí' || t === 'yes' || t === '1' || t === 'true' || t === 'x';
    }

    var FACTOR_PRECIO_OFERTA_SEMANAL = 0.75;

    function normTextoOfertaSemanal(s) {
        return String(s || '').trim().toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/í/g, 'i');
    }

    function parsePctOfertaSemanalCelda(valor) {
        var t = String(valor || '').trim();
        if (!/%/.test(t)) return 0;
        var n = parseFloat(t.replace(/%/g, '').replace(',', '.').trim());
        if (isNaN(n) || n <= 0 || n >= 100) return 0;
        return Math.round(n * 100) / 100;
    }

    function parsePrecioOfertaSemanalCelda(valor, precioRetail) {
        var pct = parsePctOfertaSemanalCelda(valor);
        var retail = Number(precioRetail) || 0;
        if (pct > 0 && retail > 0) {
            return Math.round(retail * (1 - pct / 100) * 100) / 100;
        }
        if (/%/.test(String(valor || ''))) return 0;
        var precio = parseNum(valor);
        if (precio > 0) return precio;
        return 0;
    }

    function celdaIndicaOfertaSemanal(valor) {
        if (parsePctOfertaSemanalCelda(valor) > 0) return true;
        if (parsePrecioOfertaSemanalCelda(valor) > 0) return true;
        var clave = normTextoOfertaSemanal(valor);
        if (!clave) return false;
        if (clave === 'oferta semanal' || clave.indexOf('oferta semanal') >= 0) return true;
        return clave === 'si' || clave === 'yes' || clave === '1' || clave === 'true' || clave === 'x';
    }

    function precioOfertaSemanalFila(f) {
        if (!f) return 0;
        var retail = f.precio || 0;
        var sheet = f.precioOfertaSemanal != null ? parseNum(f.precioOfertaSemanal) : 0;
        if (sheet > 0) return Math.round(sheet * 100) / 100;
        if (f.celdas) {
            var idx = idxInventario();
            var col = idx.ofertaSemanal != null ? idx.ofertaSemanal : 24;
            var fromCell = parsePrecioOfertaSemanalCelda(f.celdas[col], retail);
            if (fromCell > 0) return fromCell;
        }
        if (f.ofertaSemanal && retail > 0) {
            return Math.round(retail * FACTOR_PRECIO_OFERTA_SEMANAL * 100) / 100;
        }
        return 0;
    }

    function esOfertaSemanalFila(f) {
        var retail = f && f.precio ? f.precio : 0;
        var oferta = precioOfertaSemanalFila(f);
        return oferta > 0 && (retail <= 0 || retail > oferta);
    }

    function precioVentaRetailFila(f) {
        if (!f) return 0;
        var retail = f.precio || 0;
        var oferta = precioOfertaSemanalFila(f);
        if (oferta > 0 && (retail <= 0 || retail > oferta)) return oferta;
        return retail;
    }

    function idFilaInventario(r) {
        return [
            String(r.ref || 0),
            norm(r.nombre),
            norm(r.talla),
            norm(r.color),
            norm(r.marca)
        ].join('::');
    }

    function esProductoMayoreo50(fila) {
        return !!(fila && Number(fila.precioMayoreo50) > 0);
    }

    /**
     * Precio que se cobra en el pedido según piezas del carrito:
     * 0 a 20 piezas → Mayoreo +20 · más de 20 → Mayoreo +50 · sin mayoreo → 10% off desde 20 piezas.
     */
    function precioPedidoMayoreo(fila, unidadesTotales) {
        var retail = Number(fila && fila.precio) || 0;
        var m20 = Number(fila && fila.precioMayoreo) || 0;
        var m50 = Number(fila && fila.precioMayoreo50) || 0;
        var tiene20 = !!(fila && fila.mayoreo && m20 > 0);
        var tiene50 = m50 > 0;
        var u = Math.max(0, unidadesTotales || 0);
        var tier = 'retail';
        var precioCliente = retail;
        var nota = '';

        if (u > 20 && tiene50) {
            tier = '50';
            precioCliente = m50;
            nota = 'Mayoreo +50';
        } else if (tiene20) {
            tier = '20';
            precioCliente = m20;
            nota = 'Mayoreo +20';
        } else if (tiene50) {
            tier = '50';
            precioCliente = m50;
            nota = 'Mayoreo +50';
        } else if (u >= 20) {
            tier = '10off';
            precioCliente = Math.round(retail * 0.9);
            nota = '10% off';
        } else {
            nota = '10% off desde 20 pzas.';
        }
        return {
            retail: retail,
            precioCliente: precioCliente,
            tier: tier,
            nota: nota,
            ahorro: Math.max(0, retail - precioCliente)
        };
    }

    /** Precio que se muestra en el catálogo de Pedidos (el 10% off solo se aplica en el carrito). */
    function precioVistaCatalogoMayoreo(fila, unidadesTotales) {
        var pr = precioPedidoMayoreo(fila, unidadesTotales);
        var retail = pr.retail;
        var m20 = Number(fila && fila.precioMayoreo) || 0;
        var m50 = Number(fila && fila.precioMayoreo50) || 0;
        if (pr.tier === 'retail' && retail > 0 && !(m20 > 0) && !(m50 > 0)) {
            pr.precioCliente = Math.round(retail * 0.9);
            pr.nota = '10% off (desde 20 pzas.)';
            pr.ahorro = retail - pr.precioCliente;
        }
        return pr;
    }

    function etiquetaTierPedido(unidades) {
        var u = Math.max(0, unidades || 0);
        if (u > 20) return 'Tarifa Mayoreo +50 activa (' + u + ' pzas.)';
        return 'Tarifa Mayoreo +20 (' + u + ' pzas.) · +50 con más de 20 · 10% off sin mayoreo desde 20';
    }

    function parseRef(val) {
        var n = parseInt(String(val || '').trim(), 10);
        return isNaN(n) || n <= 0 ? 0 : n;
    }

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function fechaAISO(y, m, d) {
        return y + '-' + pad2(m + 1) + '-' + pad2(d);
    }

    function normalizarMesTexto(mes) {
        var clave = String(mes || '').trim().toLowerCase().replace(/\./g, '');
        return MESES_FECHA[clave];
    }

    function parseFechaVenta(valor) {
        var texto = String(valor || '').trim();
        if (!texto) return '';

        var iso = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (iso) return fechaAISO(parseInt(iso[1], 10), parseInt(iso[2], 10) - 1, parseInt(iso[3], 10));

        var serialMatch = texto.replace(/\s/g, '').match(/^(\d{4,6})(\.\d+)?$/);
        if (serialMatch) {
            var serial = parseFloat(serialMatch[1] + (serialMatch[2] || ''));
            if (serial >= 40000 && serial <= 65000) {
                var utc = Date.UTC(1899, 11, 30) + Math.round(serial * 86400000);
                var d = new Date(utc);
                return fechaAISO(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
            }
        }

        var dmy = texto.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
        if (dmy) {
            var dia = parseInt(dmy[1], 10);
            var mes = parseInt(dmy[2], 10) - 1;
            var anio = parseInt(dmy[3], 10);
            if (anio < 100) anio += 2000;
            return fechaAISO(anio, mes, dia);
        }

        var dmyTexto = texto.match(/^(\d{1,2})[-\/\s]([a-zA-Z]{3,})[-\/\s](\d{2,4})$/i);
        if (dmyTexto) {
            var mesT = normalizarMesTexto(dmyTexto[2]);
            if (mesT !== undefined) {
                var anioT = parseInt(dmyTexto[3], 10);
                if (anioT < 100) anioT += 2000;
                return fechaAISO(anioT, mesT, parseInt(dmyTexto[1], 10));
            }
        }

        var parsed = Date.parse(texto);
        if (!isNaN(parsed)) {
            var dt = new Date(parsed);
            return fechaAISO(dt.getFullYear(), dt.getMonth(), dt.getDate());
        }
        return '';
    }

    function normSegmento(val) {
        var clave = String(val || '').trim().toUpperCase();
        if (clave === 'MUJER' || clave === 'WOMEN' || clave === 'F') return 'Mujer';
        if (clave === 'HOMBRE' || clave === 'MEN' || clave === 'M') return 'Hombre';
        if (!clave) return '';
        return clave.charAt(0) + clave.slice(1).toLowerCase();
    }

    function inferirSegmento(fila, idxInv) {
        idxInv = idxInv || idxInventario();
        var segCol = idxInv.segmento != null ? idxInv.segmento : IDX.segmento;
        var ubiCol = idxInv.ubicacion != null ? idxInv.ubicacion : IDX.ubicacion;
        var seg = (fila[segCol] || '').trim();
        if (seg) return normSegmento(seg);
        var u = (fila[ubiCol] || '').trim().toLowerCase();
        if (u.indexOf('mujer') >= 0) return 'Mujer';
        if (u.indexOf('hombre') >= 0) return 'Hombre';
        return 'Hombre';
    }

    function norm(s) {
        return String(s || '').trim().toLowerCase();
    }

    function contarArticulosUnicos(filas, soloConStock) {
        var refs = {};
        var sinRef = {};
        filas.forEach(function (r) {
            if (soloConStock && (r.stock || 0) <= 0) return;
            if (r.ref > 0) refs[r.ref] = true;
            else {
                var k = norm(r.nombre);
                if (k) sinRef[k] = true;
            }
        });
        return Object.keys(refs).length + Object.keys(sinRef).length;
    }

    function urlExportCsv(gid) {
        return 'https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID +
            '/export?format=csv&gid=' + gid + '&_=' + Date.now();
    }

    function urlCsvGviz(hoja) {
        return 'https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID +
            '/gviz/tq?tqx=out:csv&sheet=' + encodeURIComponent(hoja) + '&_=' + Date.now();
    }

    function validarCsvHoja(texto, claveHoja) {
        if (!texto || texto.length < 20) return false;
        var low = texto.slice(0, 800).toLowerCase();
        if (low.indexOf('<!doctype') >= 0 || low.indexOf('<html') >= 0) return false;
        var up = texto.slice(0, 6000).toUpperCase();
        if (claveHoja === 'VENTAS') {
            return up.indexOf('ARTICULO') >= 0 || up.indexOf('ARTÍCULO') >= 0;
        }
        if (claveHoja === 'INVENTARIO') {
            return up.indexOf('NOMBRE') >= 0 || up.indexOf('STOCK') >= 0;
        }
        if (claveHoja === 'MAYOREO') {
            return up.indexOf('NOMBRE') >= 0 && up.indexOf('CANTIDAD') >= 0;
        }
        return true;
    }

    function esClienteSoloMayoreo(nombre) {
        var n = norm(nombre);
        return CLIENTES_SOLO_MAYOREO.indexOf(n) >= 0;
    }

    function resolverIndicesMayoreo(grid) {
        var idx = {
            cliente: -1,
            nombre: IDX_M.nombre,
            cantidad: IDX_M.cantidad,
            talla: IDX_M.talla,
            color: IDX_M.color,
            tipo: IDX_M.tipo,
            marca: IDX_M.marca,
            precioRetail: IDX_M.precioRetail,
            precioMayoreo: IDX_M.precioMayoreo,
            costoNeto: IDX_M.costoNeto
        };
        var hdr = grid[0] || [];
        for (var c = 0; c < hdr.length; c++) {
            var t = String(hdr[c] || '').trim().toUpperCase();
            if (t === 'CLIENTE') idx.cliente = c;
            else if (t === 'NOMBRE') idx.nombre = c;
            else if (t.indexOf('CANTIDAD') >= 0) idx.cantidad = c;
            else if (t === 'TALLA') idx.talla = c;
            else if (t === 'COLOR') idx.color = c;
            else if (t === 'TIPO') idx.tipo = c;
            else if (t === 'MARCA') idx.marca = c;
            else if (t.indexOf('RETAIL') >= 0) idx.precioRetail = c;
            else if (t.indexOf('MAYOREO') >= 0) idx.precioMayoreo = c;
            else if (t.indexOf('COSTO') >= 0) idx.costoNeto = c;
        }
        return idx;
    }

    function parseCantidadMayoreo(val) {
        var n = parseInt(String(val || '').trim(), 10);
        return isNaN(n) || n <= 0 ? 1 : n;
    }

    function parsearFilasMayoreo(csvTexto) {
        var grid = parseCSV(csvTexto);
        var idx = resolverIndicesMayoreo(grid);
        var out = [];
        for (var i = MAYOREO_FILA_INICIO; i < grid.length; i++) {
            var filaSheet = i + 1;
            if (filaSheet > MAYOREO_FILA_MAX) break;
            var f = grid[i];
            var nombre = String(celda(f, idx.nombre) || '').trim();
            if (!nombre) continue;
            if (nombre.toUpperCase() === 'NOMBRE') continue;
            var cliente = idx.cliente >= 0
                ? String(celda(f, idx.cliente) || '').trim()
                : '';
            if (!cliente) cliente = CLIENTE_MAYOREO_DEFAULT;
            var cantidad = parseCantidadMayoreo(celda(f, idx.cantidad));
            var precioMayoreo = parseNum(celda(f, idx.precioMayoreo));
            var costoNeto = parseNum(celda(f, idx.costoNeto));
            var precioRetail = parseNum(celda(f, idx.precioRetail));
            out.push({
                cliente: cliente,
                nombre: nombre,
                cantidad: cantidad,
                talla: String(celda(f, idx.talla) || '').trim(),
                color: String(celda(f, idx.color) || '').trim(),
                tipo: String(celda(f, idx.tipo) || '').trim(),
                marca: String(celda(f, idx.marca) || '').trim(),
                precioRetail: precioRetail,
                precioMayoreo: precioMayoreo,
                costoNeto: costoNeto,
                utilidadLinea: precioRetail - precioMayoreo,
                filaSheet: filaSheet
            });
        }
        return out;
    }

    function calcularClientesMayoreo(lineas) {
        var map = {};
        (lineas || []).forEach(function (r) {
            var key = norm(r.cliente) || 'naty';
            if (!map[key]) {
                map[key] = {
                    id: key,
                    nombre: r.cliente || CLIENTE_MAYOREO_DEFAULT,
                    articulos: 0,
                    totalCobrado: 0,
                    sumaRetail: 0,
                    utilidad: 0
                };
            }
            var c = map[key];
            c.articulos += r.cantidad;
            c.totalCobrado += r.precioMayoreo;
            c.sumaRetail += r.precioRetail;
            c.utilidad = c.sumaRetail - c.totalCobrado;
        });
        var lista = Object.keys(map).map(function (k) { return map[k]; });
        lista.sort(function (a, b) { return b.totalCobrado - a.totalCobrado; });
        return lista;
    }

    function calcularResumenMayoreo(clientes, lineas) {
        var res = {
            clientes: clientes.length,
            articulos: 0,
            totalCobrado: 0,
            utilidad: 0,
            lineas: lineas.length
        };
        clientes.forEach(function (c) {
            res.articulos += c.articulos;
            res.totalCobrado += c.totalCobrado;
            res.utilidad += c.utilidad;
        });
        return res;
    }

    function filtrarLineasMayoreo(lineas, query) {
        query = norm(query);
        if (!query) return lineas || [];
        return (lineas || []).filter(function (r) {
            var blob = [
                r.cliente, r.nombre, r.talla, r.color, r.tipo, r.marca
            ].join(' ').toLowerCase();
            return blob.indexOf(query) >= 0;
        });
    }

    function claveClienteMayoreo(nombre) {
        return norm(nombre) || 'naty';
    }

    function filtrarLineasPorClienteMayoreo(lineas, clienteKey) {
        var k = claveClienteMayoreo(clienteKey);
        return (lineas || []).filter(function (r) {
            return claveClienteMayoreo(r.cliente) === k;
        });
    }

    var VERSION_IMAGENES_ADMIN = '20261218fotos';

    var MARCAS_CANON = {
        'GYMSHARK': 'GYMSHARK',
        'GYM SHARK': 'GYMSHARK',
        'YOUNGLA': 'YoungLA',
        'YOUNG LA': 'YoungLA',
        'UNIQLO': 'Uniqlo',
        'ON CLOUD': 'On Cloud'
    };

    function normalizarMarca(valor) {
        var clave = String(valor || '').trim().toUpperCase().replace(/\s+/g, ' ');
        if (MARCAS_CANON[clave]) return MARCAS_CANON[clave];
        var t = String(valor || '').trim();
        if (!t) return '';
        return t.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    }

    /** GYM SHARK, Gym Shark, GYMSHARK → GYMSHARK. Otra marca devuelve vacío. */
    function unificarMarcaGymSharkCelda(valor) {
        var compacto = String(valor || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (compacto === 'GYMSHARK') return 'GYMSHARK';
        return '';
    }

    var COLOR_CLAVE_ADMIN = {
        negro: 'negro', black: 'negro',
        blanco: 'blanco', white: 'blanco',
        gris: 'gris', grey: 'gris', gray: 'gris',
        verde: 'verde', green: 'verde',
        azul: 'azul', blue: 'azul',
        rojo: 'rojo', red: 'rojo',
        rosa: 'rosa', pink: 'rosa',
        beige: 'beige',
        marron: 'marron', marrón: 'marron', brown: 'marron', cafe: 'marron', café: 'marron'
    };

    function normColorClaveAdmin(val) {
        var k = norm(val).replace(/\s/g, '');
        return COLOR_CLAVE_ADMIN[k] || k;
    }

    function normTallaAdmin(val) {
        return norm(val).replace(/\s/g, '').toUpperCase();
    }

    function claveMatchInventarioMayoreo(r) {
        return [
            norm(r.nombre),
            normTallaAdmin(r.talla),
            normColorClaveAdmin(r.color),
            norm(r.marca)
        ].join('|');
    }

    function normalizarRutaImagenAdmin(val) {
        var t = String(val || '').trim();
        if (!t) return '';
        if (/^https?:\/\//i.test(t)) return t;
        t = t.replace(/^\.\.\//, '').replace(/^\/+/, '');
        if (t.indexOf('hombre/') === 0 || t.indexOf('mujer/') === 0) {
            return '../' + t.split('?')[0] + '?v=' + VERSION_IMAGENES_ADMIN;
        }
        if (t.indexOf('compras/') === 0) {
            return '../' + t.split('?')[0] + '?v=' + VERSION_IMAGENES_ADMIN;
        }
        if (/\.(webp|jpe?g|png|avif)(\?|$)/i.test(t)) {
            return '../' + t.split('?')[0] + '?v=' + VERSION_IMAGENES_ADMIN;
        }
        return '';
    }

    function construirMapaImagenesInventario(filas) {
        var map = {};
        (filas || []).forEach(function (f) {
            var hit = {
                ref: f.ref,
                segmento: f.segmento,
                fotoUrl: f.fotoUrl || '',
                marca: f.marca || ''
            };
            if (!hit.ref && !hit.fotoUrl) return;
            var key = claveMatchInventarioMayoreo(f);
            if (!map[key]) map[key] = hit;
        });
        return map;
    }

    function parseRefYSegmentoDesdeRutaImagen(url) {
        if (!url) return null;
        var path = String(url).replace(/^\.\.\//, '').split('?')[0];
        var m2 = path.match(/^(hombre|mujer)\/(\d+)\.1\.[a-z0-9]+$/i);
        if (m2) return { seg: m2[1].toLowerCase(), refFile: m2[2], esSegunda: true };
        var m = path.match(/^(hombre|mujer)\/(\d+(?:\.\d+)?)\.[a-z0-9]+$/i);
        if (m) return { seg: m[1].toLowerCase(), refFile: m[2], esSegunda: false };
        return null;
    }

    function candidatosSegundaFotoDesdeUrl(url) {
        if (!url) return [];
        var parsed = parseRefYSegmentoDesdeRutaImagen(url);
        if (!parsed) return [];
        if (parsed.esSegunda) {
            var norm = normalizarRutaImagenAdmin(url);
            return norm ? [norm] : [];
        }
        var v = '?v=' + VERSION_IMAGENES_ADMIN;
        var base = '../' + parsed.seg + '/' + parsed.refFile;
        return ['.webp', '.jpg', '.jpeg', '.png', '.avif'].map(function (suf) {
            return base + '.1' + suf + v;
        });
    }

    function resolverMetaFotosTiendaFila(fila) {
        var refFile = refArchivoImagenDesdeFila(fila);
        var ref = fila.ref || parseRef(fila.celdas && fila.celdas[0]);
        var seg = fila.segmento === 'Mujer' ? 'mujer' : 'hombre';
        if (refEsEtiquetadaMujer(ref)) seg = 'mujer';
        else if (ref > 0) {
            var segFix = segmentoEtiquetadaRef(ref, fila);
            if (segFix === 'mujer') seg = 'mujer';
        }
        var iFoto = idxInventario().foto != null ? idxInventario().foto : 9;
        var celdaFoto = fila.celdas && fila.celdas[iFoto];
        var normFoto = normalizarRutaImagenAdmin(celdaFoto || fila.fotoUrl || '');
        var invUrl = urlImagenFilaInventario(fila);
        if (invUrl && /etiquetadas/i.test(invUrl)) invUrl = '';
        var parsed = parseRefYSegmentoDesdeRutaImagen(normFoto || invUrl);
        if (parsed) {
            if (!refFile) refFile = parsed.refFile;
            seg = parsed.seg;
        }
        return {
            refFile: refFile,
            seg: seg,
            ext: extensionImagenRef({ marca: fila.marca, nombre: fila.nombre }),
            invUrl: invUrl,
            normFoto: normFoto
        };
    }

    function armarCandidatosFotosTienda(meta, incluirInvUrl) {
        var vacio = { foto1: '', foto2: '', candidatos1: [], candidatos2: [] };
        if (!meta) return vacio;
        var v = '?v=' + VERSION_IMAGENES_ADMIN;
        var refFile = meta.refFile;
        var seg = meta.seg;
        var ext = meta.ext;
        var base = refFile ? ('../' + seg + '/' + refFile) : '';
        var candidatos1 = [];
        var sufijos1 = ['.' + ext, '.webp', '.avif', '.jpg', '.jpeg'];
        function pushFotoEnCarpeta(carpeta) {
            if (!refFile) return;
            var b = '../' + carpeta + '/' + refFile;
            sufijos1.forEach(function (suf) {
                candidatos1.push(b + suf + v);
            });
        }
        if (base) {
            pushFotoEnCarpeta(seg);
            pushFotoEnCarpeta(seg === 'mujer' ? 'hombre' : 'mujer');
        }
        if (incluirInvUrl && meta.invUrl) candidatos1.push(meta.invUrl);
        if (meta.normFoto) candidatos1.push(meta.normFoto);
        candidatos1 = candidatos1.filter(function (u, i, a) { return u && a.indexOf(u) === i; });

        var candidatos2 = [];
        var sufijos = ['.' + ext, '.webp', '.jpg', '.jpeg', '.png', '.avif'];
        function pushSegundaEnCarpeta(carpeta) {
            if (!refFile) return;
            var b = '../' + carpeta + '/' + refFile;
            sufijos.forEach(function (suf) {
                candidatos2.push(b + '.1' + suf + v);
            });
        }
        pushSegundaEnCarpeta(seg);
        pushSegundaEnCarpeta(seg === 'mujer' ? 'hombre' : 'mujer');
        candidatos2 = candidatos2
            .concat(candidatosSegundaFotoDesdeUrl(meta.invUrl || meta.normFoto))
            .filter(function (u, i, a) { return u && a.indexOf(u) === i; });

        return {
            foto1: candidatos1[0] || '',
            foto2: candidatos2[0] || '',
            candidatos1: candidatos1,
            candidatos2: candidatos2
        };
    }

    function candidatosImagenInventarioAdmin(fila) {
        if (!fila) return [];
        var pack = urlsFotosTiendaObebe(fila);
        var cands = (pack.candidatos1 || []).slice();
        var iFoto = idxInventario().foto != null ? idxInventario().foto : 9;
        var celda = fila.celdas && fila.celdas[iFoto];
        var norm = normalizarRutaImagenAdmin(celda || fila.fotoUrl || '');
        if (norm) cands.unshift(norm);
        if (esMarcaUniqlo(fila.marca, fila.nombre)) {
            cands = cands.sort(function (a, b) {
                function rank(u) {
                    if (/\.webp(\?|$)/i.test(u)) return 0;
                    if (/\.avif(\?|$)/i.test(u)) return 1;
                    if (/\.jpe?g(\?|$)/i.test(u)) return 2;
                    return 3;
                }
                return rank(a) - rank(b);
            });
        }
        return cands.filter(function (u, i, a) { return u && a.indexOf(u) === i; });
    }

    function refArchivoImagenDesdeFila(fila) {
        var celdas = (fila && fila.celdas) || [];
        var idxInv = idxInventario();
        var iImg = idxInv.imagen != null ? idxInv.imagen : IDX.imagen;
        var raw = String(celdas[iImg] != null ? celdas[iImg] : '').trim();
        if (/^\d+(\.\d+)?$/.test(raw)) return raw;
        if (fila && fila.ref > 0) return String(fila.ref);
        var iFoto = idxInv.foto != null ? idxInv.foto : 9;
        var parsed = parseRefYSegmentoDesdeRutaImagen(
            normalizarRutaImagenAdmin(celdas[iFoto] != null ? celdas[iFoto] : (fila && fila.fotoUrl) || ''));
        if (parsed) return parsed.refFile;
        return '';
    }

    function esMarcaUniqlo(marca, nombre) {
        if (norm(normalizarMarca(marca)) === 'uniqlo') return true;
        return norm(nombre || '').indexOf('uniqlo') >= 0;
    }

    function extensionImagenRef(hit) {
        if (esMarcaUniqlo(hit.marca, hit.nombre)) return 'webp';
        return 'webp';
    }

    function urlImagenFilaInventario(fila) {
        var celdas = (fila && fila.celdas) || [];
        var iFoto = idxInventario().foto != null ? idxInventario().foto : 9;
        var url = normalizarRutaImagenAdmin(celdas[iFoto] || fila.fotoUrl || '');
        if (fila.soloComprasEarly && url && /etiquetadas/i.test(url)) url = '';
        var refFile = refArchivoImagenDesdeFila(fila);
        var refUrl = '';
        if (refFile) {
            var seg = fila.segmento;
            if (!seg && celdas[IDX.segmento]) seg = normSegmento(celdas[IDX.segmento]);
            if (!seg && fila.ubicacion) {
                var u = String(fila.ubicacion).toLowerCase();
                if (u.indexOf('mujer') >= 0) seg = 'Mujer';
                else seg = 'Hombre';
            }
            var marca = fila.marca || celdas[IDX.marca] || '';
            var nombre = fila.nombre || celdas[IDX.nombre] || '';
            var hit = {
                ref: fila.ref || parseRef(refFile),
                refFile: refFile,
                segmento: seg || 'Hombre',
                marca: marca,
                nombre: nombre,
                fotoUrl: ''
            };
            refUrl = urlImagenDesdeHit(hit);
        }
        if (refUrl && (esMarcaUniqlo(fila.marca || celdas[IDX.marca], fila.nombre) || !url || /^https?:\/\//i.test(url))) {
            return refUrl;
        }
        if (url) return url;
        return refUrl;
    }

    function urlImagenDesdeHit(hit) {
        if (!hit) return '';
        if (hit.fotoUrl) return hit.fotoUrl;
        var refName = hit.refFile || (hit.ref ? String(hit.ref) : '');
        if (!refName) return '';
        var carpeta = hit.segmento === 'Mujer' ? 'mujer' : 'hombre';
        var ext = extensionImagenRef(hit);
        return '../' + carpeta + '/' + refName + '.' + ext + '?v=' + VERSION_IMAGENES_ADMIN;
    }

    var REFS_ETIQUETADAS_MUJER = {
        580: 1, 581: 1, 582: 1, 583: 1, 584: 1, 585: 1, 586: 1, 587: 1, 588: 1,
        592: 1, 593: 1, 594: 1, 613: 1, 614: 1, 615: 1, 616: 1, 617: 1, 618: 1, 619: 1
    };

    function refEsEtiquetadaMujer(ref) {
        var n = parseInt(ref, 10);
        return !isNaN(n) && !!REFS_ETIQUETADAS_MUJER[n];
    }

    function segmentoEtiquetadaRef(ref, fila) {
        if (refEsEtiquetadaMujer(ref)) return 'mujer';
        if (fila) {
            var idx = idxInventario();
            var col = idx.segmento != null ? idx.segmento : 19;
            var celdas = fila.celdas || fila;
            var raw = String((celdas[col] != null ? celdas[col] : '') || fila.segmento || '').trim();
            if (/mujer/i.test(raw)) return 'mujer';
        }
        return 'hombre';
    }

    /** Early access / Compras: etiquetadas en carpeta compras (aún no en tienda). */
    function urlsFotosComprasEtiquetadas(fila) {
        if (!fila) return { foto1: '', foto2: '', candidatos1: [], candidatos2: [] };
        var v = '?v=' + VERSION_IMAGENES_ADMIN;
        var ref = fila.ref || parseRef(fila.celdas && fila.celdas[0]);
        var seg = segmentoEtiquetadaRef(ref, fila);
        var otro = seg === 'mujer' ? 'hombre' : 'mujer';
        var candidatos1 = [];
        var iFoto = idxInventario().foto != null ? idxInventario().foto : 9;
        var celdaFoto = fila.celdas && fila.celdas[iFoto];
        var norm = normalizarRutaImagenAdmin(celdaFoto || fila.fotoUrl || '');
        if (norm) candidatos1.push(norm);
        if (ref > 0) {
            candidatos1.push('../compras/etiquetadas/' + seg + '/' + ref + '.jpg' + v);
            candidatos1.push('../compras/etiquetadas/' + otro + '/' + ref + '.jpg' + v);
        }
        candidatos1 = candidatos1.filter(function (u, i, a) { return u && a.indexOf(u) === i; });
        var candidatos2 = [];
        if (ref > 0) {
            candidatos2.push('../compras/etiquetadas/' + seg + '/' + ref + '.1.jpg' + v);
            candidatos2.push('../compras/etiquetadas/' + otro + '/' + ref + '.1.jpg' + v);
        }
        candidatos2 = candidatos2.filter(function (u, i, a) { return u && a.indexOf(u) === i; });
        return {
            foto1: candidatos1[0] || '',
            foto2: candidatos2[0] || '',
            candidatos1: candidatos1,
            candidatos2: candidatos2
        };
    }

  /** Fotos sin info en carpetas hombre/ y mujer (las que subes a la tienda). */
    function urlsFotosTiendaDesdeRefFila(fila) {
        if (!fila) return { foto1: '', foto2: '', candidatos1: [], candidatos2: [] };
        return armarCandidatosFotosTienda(resolverMetaFotosTiendaFila(fila), false);
    }

    /** Fotos publicadas en obebe.store: principal y segunda (.1), como en el catálogo. */
    function urlsFotosTiendaObebe(fila) {
        if (!fila) return { foto1: '', foto2: '', candidatos1: [], candidatos2: [] };
        if (fila.soloComprasEarly) {
            return urlsFotosTiendaDesdeRefFila(fila);
        }
        var iFoto = idxInventario().foto != null ? idxInventario().foto : 9;
        var celdaFoto = fila.celdas && fila.celdas[iFoto];
        if ((celdaFoto && /etiquetadas/i.test(String(celdaFoto))) ||
            (fila.fotoUrl && /etiquetadas/i.test(String(fila.fotoUrl)))) {
            return urlsFotosTiendaDesdeRefFila(fila);
        }
        return armarCandidatosFotosTienda(resolverMetaFotosTiendaFila(fila), true);
    }

    function candidatosUrlImagenAdmin(url) {
        if (!url) return [];
        var q = '';
        var path = url;
        var qi = url.indexOf('?');
        if (qi >= 0) {
            q = url.slice(qi);
            path = url.slice(0, qi);
        }
        var base = path.replace(/\.(png|jpe?g|webp|avif|gif)$/i, '');
        return [path + q, base + '.avif' + q, base + '.webp' + q, base + '.jpeg' + q, base + '.jpg' + q]
            .filter(function (v, i, a) { return v && a.indexOf(v) === i; });
    }

    if (typeof global.adminMayoreoImgFallback !== 'function') {
        global.adminMayoreoImgFallback = function (img) {
            if (!img) return;
            var src = img.src || '';
            var list = img.dataset.candidates ? img.dataset.candidates.split('|') : [];
            if (!list.length && src) list = candidatosUrlImagenAdmin(src);
            var step = parseInt(img.dataset.candidateStep || '0', 10) + 1;
            if (step < list.length) {
                img.dataset.candidateStep = String(step);
                img.src = list[step];
                return;
            }
            /* El CDN cachea los 404 hasta 1 mes: si la foto se subió después, reintentar una vez sin caché. */
            if (list.length && !img.dataset.sinCacheIntentado) {
                var nc = 'nc=' + Date.now();
                var listaSinCache = list.map(function (u) {
                    return u + (u.indexOf('?') >= 0 ? '&' : '?') + nc;
                });
                img.dataset.sinCacheIntentado = '1';
                img.dataset.candidates = listaSinCache.join('|');
                img.dataset.candidateStep = '0';
                img.src = listaSinCache[0];
                return;
            }
            var fb1 = img.dataset.fb1;
            var fb2 = img.dataset.fb2;
            if (fb1 && src.indexOf(fb1) < 0) {
                img.src = fb1;
                img.dataset.fb1 = '';
                return;
            }
            if (fb2 && src.indexOf(fb2) < 0) {
                img.src = fb2;
                img.dataset.fb2 = '';
                return;
            }
            if (img.classList && img.classList.contains('admin-ped-fotos-img')) {
                var fig = img.closest ? img.closest('.admin-ped-fotos-fig') : null;
                if (fig && fig.parentNode) fig.parentNode.removeChild(fig);
                else if (img.parentNode) img.parentNode.removeChild(img);
                return;
            }
            img.style.opacity = '0.35';
        };
    }

    function puntuarMatchMayoreoInventario(linea, f) {
        if (norm(linea.nombre) !== norm(f.nombre)) return -1;
        var score = 10;
        if (normTallaAdmin(linea.talla) === normTallaAdmin(f.talla)) score += 6;
        else if (linea.talla && f.talla) score -= 2;
        if (normColorClaveAdmin(linea.color) === normColorClaveAdmin(f.color)) score += 4;
        if (norm(linea.marca) === norm(f.marca)) score += 2;
        if (norm(linea.tipo) === norm(f.tipo)) score += 1;
        return score;
    }

    function resolverImagenMayoreo(linea, mapa, filasInventario) {
        var hit = mapa[claveMatchInventarioMayoreo(linea)];
        if (!hit && filasInventario && filasInventario.length) {
            var mejor = null;
            var mejorScore = -1;
            for (var i = 0; i < filasInventario.length; i++) {
                var f = filasInventario[i];
                var sc = puntuarMatchMayoreoInventario(linea, f);
                if (sc > mejorScore) {
                    mejorScore = sc;
                    mejor = {
                        ref: f.ref,
                        segmento: f.segmento,
                        fotoUrl: f.fotoUrl || '',
                        marca: f.marca || ''
                    };
                }
            }
            if (mejorScore >= 10) hit = mejor;
        }
        return urlImagenDesdeHit(hit);
    }

    function enriquecerLineasMayoreoImagenes(lineas, filasInventario) {
        var mapa = construirMapaImagenesInventario(filasInventario);
        return (lineas || []).map(function (r) {
            var copia = {};
            Object.keys(r).forEach(function (k) { copia[k] = r[k]; });
            copia.imagenUrl = resolverImagenMayoreo(r, mapa, filasInventario);
            return copia;
        });
    }

    function cargarSoloMayoreo(forzar) {
        return Promise.all([
            cargarMayoreo(!!forzar),
            cargarInventario(!!forzar)
        ]).then(function (parts) {
            var m = parts[0];
            var inv = parts[1];
            return {
                filas: inv.filas,
                resumen: inv.resumen,
                encabezadosFila2: inv.encabezadosFila2 || [],
                ventas: [],
                resumenVentas: calcularResumenVentas([]),
                errorVentas: null,
                clientes: [],
                lineasMayoreo: m.lineasMayoreo,
                clientesMayoreo: m.clientesMayoreo,
                resumenMayoreo: m.resumenMayoreo,
                errorMayoreo: m.error || null
            };
        });
    }

    /** Descarga hoja completa vía /export (ignora filtros ocultos en Sheets). */
    function fetchTextoHoja(nombreHoja, intento) {
        var clave = String(nombreHoja || '').trim().toUpperCase();
        var gid = GID_POR_HOJA[clave];
        var n = intento || 0;
        if (gid === undefined) {
            return fetchConTimeout(urlCsvGviz(nombreHoja), 25000).then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.text();
            });
        }
        return fetchConTimeout(urlExportCsv(gid), 25000).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.text();
        }).then(function (texto) {
            if (!validarCsvHoja(texto, clave)) {
                throw new Error('respuesta no es CSV del Sheet');
            }
            return texto;
        }).catch(function (err) {
            if (n < 2) {
                console.warn('[admin-data] reintento export', clave, n + 1, err.message || err);
                return fetchTextoHoja(nombreHoja, n + 1);
            }
            throw new Error(clave + ': ' + (err.message || err));
        });
    }

    function resolverIndicesVentas(grid) {
        var idx = {
            fecha: IDX_V.fecha,
            nombre: IDX_V.nombre,
            tipo: IDX_V.tipo,
            precio: IDX_V.precio,
            talla: IDX_V.talla,
            color: IDX_V.color,
            segmento: IDX_V.segmento,
            cliente: IDX_V.cliente,
            vendedor: IDX_V.vendedor,
            cuenta: IDX_V.cuenta,
            redSocial: IDX_V.redSocial,
            link: IDX_V.link,
            telefono: IDX_V.telefono
        };
        var hdr = grid[FILA_ENCABEZADOS] || [];
        for (var c = 0; c < hdr.length; c++) {
            var t = String(hdr[c] || '').trim().toUpperCase();
            if (t === 'FECHA') idx.fecha = c;
            else if (t === 'ARTICULO' || t === 'ARTÍCULO' || t === 'NOMBRE') idx.nombre = c;
            else if (t === 'TIPO') idx.tipo = c;
            else if (t === 'PRECIO') idx.precio = c;
            else if (t === 'TALLA') idx.talla = c;
            else if (t === 'COLOR') idx.color = c;
            else if (t.indexOf('HOMBRE') >= 0 && t.indexOf('MUJER') >= 0) idx.segmento = c;
            else if (t === 'CLIENTE' || t.indexOf('CLIENTE') >= 0) idx.cliente = c;
            else if (t.indexOf('VEND') >= 0) idx.vendedor = c;
            else if (t.indexOf('CUENTA') >= 0) idx.cuenta = c;
            else if (t.indexOf('RED') >= 0 && t.indexOf('SOCIAL') >= 0) idx.redSocial = c;
            else if (t === 'LINK' || t.indexOf('LINK') >= 0 || t.indexOf('PERFIL') >= 0) idx.link = c;
            else if (t.indexOf('TEL') >= 0 || t.indexOf('WHATS') >= 0 || t.indexOf('CEL') >= 0 ||
                t.indexOf('NÚMERO') >= 0 || t.indexOf('NUMERO') >= 0) idx.telefono = c;
        }
        return idx;
    }

    function guardarCacheVentasLocal() {
        if (!estado.ventas.length) return;
        try {
            localStorage.setItem(CACHE_VENTAS_KEY, JSON.stringify({
                t: Date.now(),
                ventas: estado.ventas
            }));
        } catch (e) {
            console.warn('[admin-data] cache ventas', e);
        }
    }

    function leerCacheVentasLocal() {
        try {
            var raw = localStorage.getItem(CACHE_VENTAS_KEY);
            if (!raw) return null;
            var o = JSON.parse(raw);
            if (!o || !o.t || !Array.isArray(o.ventas)) return null;
            if (Date.now() - o.t > STORAGE_VENTAS_TTL_MS) return null;
            return o;
        } catch (e) {
            return null;
        }
    }

    function paqueteVentasDesdeEstado() {
        return {
            ventas: estado.ventas,
            resumenVentas: calcularResumenVentas(estado.ventas),
            clientes: calcularPerfilesClientes(estado.ventas)
        };
    }

    function snapshotVentasCacheLocal() {
        if (estado.ventas.length && estado.ventasCargadoEn) {
            return paqueteVentasDesdeEstado();
        }
        var c = leerCacheVentasLocal();
        if (!c) return null;
        estado.ventas = c.ventas;
        estado.ventasCargadoEn = c.t;
        return paqueteVentasDesdeEstado();
    }

    function refrescarVentasEnFondo() {
        if (escrituraLocalHabilitada()) return;
        if (usarSupabase() && supabaseListo()) {
            if (estado.ventasSyncEnCurso) return;
            estado.ventasSyncEnCurso = true;
            cargarVentasDesdeSupabase().catch(function (err) {
                console.warn('[admin-data] sync ventas supabase', err.message || err);
            }).finally(function () {
                estado.ventasSyncEnCurso = false;
            });
            return;
        }
        if (estado.ventasSyncEnCurso) return;
        estado.ventasSyncEnCurso = true;
        var pend = leerPendienteSync();
        fetchTextoHoja(HOJA_VENTAS).then(function (texto) {
            estado.ventas = fusionarVentasConPendientes(parsearFilasVentas(texto), pend.ventasLocales);
            estado.ventasCargadoEn = Date.now();
            guardarCacheVentasLocal();
        }).catch(function (err) {
            console.warn('[admin-data] sync ventas fondo', err.message || err);
        }).finally(function () {
            estado.ventasSyncEnCurso = false;
        });
    }

    function normTelefono(val) {
        return String(val || '').replace(/\D/g, '');
    }

    function claveCliente(nombre) {
        var n = norm(nombre);
        return n ? 'nom:' + n : '';
    }

    function elegirRedPrincipal(conteo) {
        var mejor = '';
        var max = 0;
        Object.keys(conteo || {}).forEach(function (k) {
            if (conteo[k] > max) {
                max = conteo[k];
                mejor = k;
            }
        });
        return mejor || 'Sin dato';
    }

    function elegirTipoPrincipal(conteo) {
        return elegirRedPrincipal(conteo);
    }

    function leerOverridesClientes() {
        try {
            var raw = localStorage.getItem(KEY_CLIENTES_OVERRIDE);
            var o = raw ? JSON.parse(raw) : {};
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function guardarOverridesClientes(obj) {
        try {
            localStorage.setItem(KEY_CLIENTES_OVERRIDE, JSON.stringify(obj || {}));
        } catch (e) { /* ignore */ }
    }

    function aplicarOverridesClientes(lista) {
        var ov = leerOverridesClientes();
        return (lista || []).map(function (c) {
            var patch = ov[c.id];
            if (!patch) return c;
            var out = Object.assign({}, c);
            if (patch.telefono != null) out.telefono = patch.telefono;
            if (patch.link != null) out.link = patch.link;
            if (patch.redPrincipal != null) out.redPrincipal = patch.redPrincipal;
            return out;
        });
    }

    function actualizarContactoCliente(clienteId, campos) {
        clienteId = String(clienteId || '').trim();
        campos = campos || {};
        if (!clienteId) return Promise.resolve({ ok: false, error: 'Cliente inválido.' });

        var perfil = calcularPerfilesClientes(estado.ventas).find(function (c) { return c.id === clienteId; });
        if (!perfil) return Promise.resolve({ ok: false, error: 'Cliente no encontrado.' });
        var nombreAnterior = perfil.nombre;
        var nuevoNombre = String(campos.nombre != null ? campos.nombre : nombreAnterior).trim();
        if (!nuevoNombre) return Promise.resolve({ ok: false, error: 'Indica el nombre del cliente.' });

        var patch = {
            telefono: String(campos.telefono || '').trim(),
            link: String(campos.link || '').trim(),
            redPrincipal: String(campos.redPrincipal || campos.redSocial || '').trim()
        };
        var ov = leerOverridesClientes();
        var nuevoId = claveCliente(nuevoNombre);
        if (nuevoId && nuevoId !== clienteId) {
            delete ov[clienteId];
            ov[nuevoId] = patch;
        } else {
            ov[clienteId] = patch;
        }
        guardarOverridesClientes(ov);

        var nnOld = norm(nombreAnterior);
        var tel = patch.telefono;
        var link = patch.link;
        var red = patch.redPrincipal;
        var idsActualizar = [];
        estado.ventas.forEach(function (v) {
            if (norm(v.cliente) !== nnOld) return;
            v.cliente = nuevoNombre;
            v.telefono = tel;
            v.link = link;
            v.redSocial = red;
            if (parseInt(v.filaSheet, 10) > 0) idsActualizar.push(v.filaSheet);
        });
        estado.ventasCargadoEn = Date.now();
        guardarCacheVentasLocal();

        if (!edicionVentasHabilitada() || !idsActualizar.length) {
            return Promise.resolve({ ok: true, actualizadas: idsActualizar.length, soloLocal: !edicionVentasHabilitada() });
        }
        var uniq = {};
        idsActualizar.forEach(function (id) { uniq[id] = true; });
        var ids = Object.keys(uniq);
        var i = 0;
        function next() {
            if (i >= ids.length) return Promise.resolve({ ok: true, actualizadas: ids.length });
            var id = parseInt(ids[i++], 10);
            var v = estado.ventas.find(function (x) { return x.filaSheet === id; });
            if (!v) return next();
            return actualizarVentaLinea(id, ventaCamposDesdeObj(v)).then(next);
        }
        return next();
    }

    function calcularPerfilesClientes(ventas) {
        var map = {};
        (ventas || []).forEach(function (v) {
            if (!esLineaVentaRetail(v)) return;
            var nombre = String(v.cliente || '').trim();
            if (!nombre) return;
            if (esClienteSoloMayoreo(nombre)) return;
            var key = claveCliente(nombre);
            if (!key) return;
            if (!map[key]) {
                map[key] = {
                    id: key,
                    nombre: nombre,
                    telefono: '',
                    link: '',
                    redSocial: {},
                    tipos: {},
                    vendedores: {},
                    cuentas: {},
                    articulos: 0,
                    gasto: 0,
                    ultimaCompraIso: '',
                    ultimaCompraRaw: ''
                };
            }
            var c = map[key];
            var red = String(v.redSocial || '').trim() || 'Sin dato';
            c.redSocial[red] = (c.redSocial[red] || 0) + 1;
            var tipo = String(v.tipo || '').trim() || 'Sin tipo';
            c.tipos[tipo] = (c.tipos[tipo] || 0) + 1;
            var vend = String(v.vendedor || '').trim() || 'Sin vendedor';
            c.vendedores[vend] = (c.vendedores[vend] || 0) + 1;
            var cta = String(v.cuenta || '').trim() || 'Sin cuenta';
            c.cuentas[cta] = (c.cuentas[cta] || 0) + 1;
            c.articulos += 1;
            c.gasto += v.precio || 0;
            if (v.fechaIso && (!c.ultimaCompraIso || v.fechaIso >= c.ultimaCompraIso)) {
                if (!c.ultimaCompraIso || v.fechaIso >= c.ultimaCompraIso) {
                    c.ultimaCompraIso = v.fechaIso;
                    c.ultimaCompraRaw = v.fechaRaw || '';
                    if (v.telefono) c.telefono = String(v.telefono).trim();
                    if (v.link) c.link = String(v.link).trim();
                }
            } else {
                if (v.telefono && !c.telefono) c.telefono = String(v.telefono).trim();
                if (v.link && !c.link) c.link = String(v.link).trim();
            }
        });
        var lista = Object.keys(map).map(function (k) {
            var c = map[k];
            return {
                id: c.id,
                nombre: c.nombre,
                telefono: c.telefono,
                link: c.link,
                redPrincipal: elegirRedPrincipal(c.redSocial),
                tipoPrincipal: elegirTipoPrincipal(c.tipos),
                vendedorPrincipal: elegirRedPrincipal(c.vendedores),
                cuentaPrincipal: elegirRedPrincipal(c.cuentas),
                redSocial: c.redSocial,
                tipos: c.tipos,
                articulos: c.articulos,
                gasto: c.gasto,
                ultimaCompraIso: c.ultimaCompraIso,
                ultimaCompraRaw: c.ultimaCompraRaw
            };
        });
        lista.sort(function (a, b) {
            if (b.gasto !== a.gasto) return b.gasto - a.gasto;
            return b.articulos - a.articulos;
        });
        lista.forEach(function (c, i) { c.ranking = i + 1; });
        return aplicarOverridesClientes(lista);
    }

    function filtrarClientes(clientes, query) {
        query = norm(query);
        if (!query) return clientes || [];
        return (clientes || []).filter(function (c) {
            var blob = [
                c.nombre, c.telefono, c.link, c.redPrincipal, c.tipoPrincipal,
                c.vendedorPrincipal, c.cuentaPrincipal, String(c.ranking)
            ].join(' ').toLowerCase();
            return blob.indexOf(query) >= 0;
        });
    }

    function fetchConTimeout(url, ms) {
        ms = ms || 20000;
        var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = setTimeout(function () {
            if (ctrl) ctrl.abort();
        }, ms);
        return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
            .finally(function () { clearTimeout(timer); });
    }

    function esFilaEncabezadoVenta(nombre, fechaRaw) {
        var n = nombre.toUpperCase();
        if (n === 'ARTICULO' || n === 'ARTÍCULO' || n === 'NOMBRE') return true;
        var f = String(fechaRaw || '').toUpperCase();
        if (f === 'FECHA') return true;
        return false;
    }

    function colLetter(index) {
        var n = index + 1;
        var s = '';
        while (n > 0) {
            var r = (n - 1) % 26;
            s = String.fromCharCode(65 + r) + s;
            n = Math.floor((n - 1) / 26);
        }
        return s;
    }

    function padCeldas(fila) {
        var out = [];
        for (var c = 0; c < INVENTARIO_NUM_COLS; c++) {
            out.push(c < fila.length ? String(fila[c] == null ? '' : fila[c]) : '');
        }
        return out;
    }

    function filaInventarioVacia(celdas) {
        for (var c = 0; c < celdas.length; c++) {
            if (String(celdas[c] || '').trim()) return false;
        }
        return true;
    }

    function inventarioHeaders() {
        var enc = encabezadosInventarioActuales();
        var headers = [];
        var cols = columnasVistaInventario();
        for (var i = 0; i < cols.length; i++) {
            var c = cols[i];
            headers.push({ col: c + 1, letter: colLetter(c), title: enc[c] || '' });
        }
        return headers;
    }

    function columnasVistaInventario() {
        if (global.ObebeInventarioColumnas) {
            return ObebeInventarioColumnas.columnasVistaInventario();
        }
        var out = [];
        for (var c = 0; c < 26; c++) {
            if (c !== 18) out.push(c);
        }
        return out;
    }

    function combinarEncabezadosInventario(filaEnc) {
        if (global.ObebeInventarioColumnas) {
            return ObebeInventarioColumnas.combinarEncabezados(filaEnc);
        }
        return filaEnc || [];
    }

    function encabezadosInventarioActuales() {
        if (estado.encabezadosFila2 && estado.encabezadosFila2.length) {
            return combinarEncabezadosInventario(estado.encabezadosFila2);
        }
        return combinarEncabezadosInventario([]);
    }

    function idxInventario() {
        return resolverIndicesInventario(encabezadosInventarioActuales());
    }

    function resolverIndicesInventario(enc) {
        if (global.ObebeInventarioColumnas) {
            return ObebeInventarioColumnas.resolver(enc);
        }
        return {
            imagen: 0, nombre: 1, stock: 2, talla: 3, color: 4, tipo: 5, marca: 6, precio: 7,
            total: 8, foto: 9, fechaStock: 10, precioMayoreo: 15, mayoreo: 17, precioMayoreo50: 21,
            segmento: 19, ubicacion: 27
        };
    }

    function leerEncabezadosInventario(csvTexto) {
        var grid = parseCSV(csvTexto);
        if (grid.length <= FILA_ENCABEZADOS) return combinarEncabezadosInventario([]);
        return combinarEncabezadosInventario(padCeldas(grid[FILA_ENCABEZADOS]));
    }

    function filaInventarioDesdeCeldas(celdas, filaSheet, idxInv) {
        celdas = padCeldas(celdas || []);
        idxInv = idxInv || idxInventario();
        var iNom = idxInv.nombre != null ? idxInv.nombre : IDX.nombre;
        var iImg = idxInv.imagen != null ? idxInv.imagen : IDX.imagen;
        var nombre = (celdas[iNom] || '').trim();
        if (nombre.toUpperCase() === 'NOMBRE' || nombre.toUpperCase() === 'ARTICULO' || nombre.toUpperCase() === 'ARTÍCULO') {
            return null;
        }
        if (filaInventarioVacia(celdas)) return null;
        if (!nombre && !parseRef(celdas[iImg])) return null;
        var ref = parseRef(celdas[iImg]);
        var stock = parseStock(celdas[idxInv.stock != null ? idxInv.stock : IDX.stock]);
        var precio = parseNum(celdas[idxInv.precio != null ? idxInv.precio : IDX.precio]);
        var iOferta = idxInv.ofertaSemanal != null ? idxInv.ofertaSemanal : 24;
        var rawOferta = celdas[iOferta];
        var precioOfertaSemanal = parsePrecioOfertaSemanalCelda(rawOferta, precio);
        var ofertaSemanal = celdaIndicaOfertaSemanal(rawOferta);
        if (ofertaSemanal && precioOfertaSemanal <= 0 && precio > 0) {
            precioOfertaSemanal = Math.round(precio * FACTOR_PRECIO_OFERTA_SEMANAL * 100) / 100;
        }
        var iTotal = idxInv.total != null ? idxInv.total : 8;
        var valorLinea = parseNum(celdas[iTotal]);
        if (!valorLinea && precio > 0 && stock > 0) valorLinea = precio * stock;
        var segmento = inferirSegmento(celdas, idxInv);
        var iFoto = idxInv.foto != null ? idxInv.foto : 9;
        return {
            ref: ref,
            nombre: nombre,
            stock: stock,
            talla: (celdas[idxInv.talla != null ? idxInv.talla : IDX.talla] || '').trim(),
            color: (celdas[idxInv.color != null ? idxInv.color : IDX.color] || '').trim(),
            tipo: (celdas[idxInv.tipo != null ? idxInv.tipo : IDX.tipo] || '').trim(),
            marca: normalizarMarca(celdas[idxInv.marca != null ? idxInv.marca : IDX.marca]),
            precio: precio,
            precioOfertaSemanal: precioOfertaSemanal,
            ofertaSemanal: ofertaSemanal,
            precioMayoreo: parseNum(celdas[idxInv.precioMayoreo != null ? idxInv.precioMayoreo : IDX.precioMayoreo]),
            precioMayoreo50: parseNum(celdas[idxInv.precioMayoreo50 != null ? idxInv.precioMayoreo50 : IDX.precioMayoreo50]),
            mayoreo: parseMayoreoFlag(celdas[idxInv.mayoreo != null ? idxInv.mayoreo : IDX.mayoreo]),
            fechaStockIso: parseFechaVenta(celdas[idxInv.fechaStock != null ? idxInv.fechaStock : IDX.fechaStock]),
            valorLinea: valorLinea,
            segmento: segmento,
            ubicacion: (celdas[idxInv.ubicacion != null ? idxInv.ubicacion : IDX.ubicacion] || '').trim(),
            apartado: (function () {
                var ab = String(celdas[idxInv.apartado != null ? idxInv.apartado : 27] || '').trim().toLowerCase();
                var aa = String(celdas[idxInv.apartadoLabel != null ? idxInv.apartadoLabel : 26] || '').trim().toLowerCase();
                if (/^\d+$/.test(ab)) return parseInt(ab, 10) > 0;
                return aa === 'apartado' || ab === 'si' || ab === 'sí' ||
                    ab === 'true' || ab === 'x' || ab === 'apartado';
            }()),
            apartadoCantidad: (function () {
                var ab = String(celdas[idxInv.apartado != null ? idxInv.apartado : 27] || '').trim().toLowerCase();
                var aa = String(celdas[idxInv.apartadoLabel != null ? idxInv.apartadoLabel : 26] || '').trim().toLowerCase();
                var stockN = parseInt(String(celdas[idxInv.stock != null ? idxInv.stock : 2] || '0'), 10) || 0;
                var n = 0;
                if (/^\d+$/.test(ab)) n = parseInt(ab, 10);
                else if (ab === 'si' || ab === 'sí' || ab === 'true' || ab === 'x' || ab === 'apartado') n = 1;
                else if (aa === 'apartado') n = stockN > 0 ? stockN : 1;
                if (isNaN(n) || n < 0) n = 0;
                if (stockN > 0 && n > stockN) n = stockN;
                return n;
            }()),
            fotoUrl: normalizarRutaImagenAdmin(celdas[iFoto]),
            filaSheet: filaSheet,
            celdas: celdas
        };
    }

    function parsearFilasInventario(csvTexto) {
        var grid = parseCSV(csvTexto);
        if (grid.length > FILA_ENCABEZADOS) {
            estado.encabezadosFila2 = combinarEncabezadosInventario(padCeldas(grid[FILA_ENCABEZADOS]));
        }
        var idxInv = idxInventario();
        var out = [];
        for (var i = FILA_INICIO; i < grid.length; i++) {
            var f = grid[i];
            var row = filaInventarioDesdeCeldas(padCeldas(f), i + 1, idxInv);
            if (row) out.push(row);
        }
        return out;
    }

    function celdasDesdeRegistroSupabase(raw) {
        if (Array.isArray(raw)) return raw;
        if (typeof raw === 'string') {
            try {
                var p = JSON.parse(raw);
                return Array.isArray(p) ? p : [];
            } catch (e) {
                return [];
            }
        }
        return [];
    }

    function parsearFilasInventarioSupabase(rows) {
        var out = [];
        (rows || []).forEach(function (r) {
            var dbId = parseInt(r.id, 10) || 0;
            var filaId = parseInt(r.legacy_sheet_row, 10) || dbId || 0;
            var row = filaInventarioDesdeCeldas(celdasDesdeRegistroSupabase(r.celdas), filaId);
            if (row) {
                row.inventarioDbId = dbId;
                out.push(row);
            }
        });
        return out;
    }

    function filaInventarioDesdeComprasCeldas(celdas) {
        return filaInventarioDesdeCeldas(padCeldas(celdas || []), 0);
    }

    function idsBorrarInventarioPorRefs(refs, filasInv) {
        var set = {};
        (refs || []).forEach(function (r) { set[String(r)] = true; });
        var ids = [];
        (filasInv || []).forEach(function (f) {
            var ref = f.ref || parseInt(f.celdas && f.celdas[0], 10);
            if (!ref || !set[String(ref)]) return;
            var id = idInventarioParaBorrado(f);
            if (id) ids.push(id);
        });
        return ids.filter(function (v, i, a) { return a.indexOf(v) === i; });
    }

    function refDeFilaInventario(f) {
        if (!f) return 0;
        var col = idxInventario().imagen != null ? idxInventario().imagen : 0;
        var r = parseInt(f.ref, 10);
        if (!isNaN(r) && r > 0) return r;
        return parseInt(f.celdas && f.celdas[col], 10) || 0;
    }

    function filaSheetInventario(f) {
        if (!f) return 0;
        return parseInt(f.filaSheet, 10) || parseInt(f.inventarioDbId, 10) || 0;
    }

    /** Id Postgres para borrar/actualizar en Supabase (no confundir con legacy_sheet_row). */
    function idInventarioParaBorrado(f) {
        if (!f) return 0;
        var dbId = parseInt(f.inventarioDbId, 10) || 0;
        if (dbId > 0) return dbId;
        return parseInt(f.filaSheet, 10) || 0;
    }

    function filtrarFilasSinApartadasMayoreo(filasInv) {
        filasInv = filasInv || [];
        var ped = global.ObebeMayoreoPedidosStore;
        if (!ped || !ped.refApartadaEnMayoreo) return filasInv;
        var col = idxInventario().imagen != null ? idxInventario().imagen : 0;
        return filasInv.filter(function (f) {
            var ref = refDeFilaInventario(f);
            if (!ref || isNaN(ref)) return true;
            var stock = Math.max(0, parseInt(f.stock, 10) || 0);
            if (stock > 0) return true;
            return !ped.refApartadaEnMayoreo(ref);
        });
    }

    function combinarInventarioConComprasEarly(filasInv) {
        filasInv = filtrarFilasSinApartadasMayoreo((filasInv || []).slice());
        var Store = global.ObebeComprasStore;
        if (!Store || !Store.getAll) return filasInv;
        var apartadas = global.ObebeMayoreoPedidosStore &&
            ObebeMayoreoPedidosStore.refApartadaEnMayoreo
            ? function (r) { return ObebeMayoreoPedidosStore.refApartadaEnMayoreo(r); }
            : function () { return false; };
        var compras = Store.getAll().filter(function (f) {
            if (!f.earlyAccess || f.enTienda || f.mayoreoPublicarPendiente) return false;
            if (f.earlyAccessSuspendidoPorPedido) return false;
            var idxRef = idxInventario().imagen != null ? idxInventario().imagen : 0;
            var r = parseInt(f.celdas && f.celdas[idxRef], 10);
            if (apartadas(r)) return false;
            /* Apartado manual (AA/AB) en Compras: no se ofrece en early access. */
            if (f.apartadoManual) return false;
            var ab = String((f.celdas && f.celdas[27]) || '').trim().toLowerCase();
            if ((/^\d+$/.test(ab) && parseInt(ab, 10) > 0) ||
                ab === 'si' || ab === 'sí' || ab === 'true' || ab === 'x' || ab === 'apartado') return false;
            var aa = String((f.celdas && f.celdas[26]) || '').trim();
            if (aa) return false;
            return true;
        });
        if (!compras.length) return filasInv;
        var refsInv = {};
        filasInv.forEach(function (f) {
            if (f.ref) refsInv[String(f.ref)] = true;
        });
        compras.forEach(function (c) {
            var row = filaInventarioDesdeComprasCeldas(c.celdas);
            if (!row || !row.ref || refsInv[String(row.ref)]) return;
            if (refEsEtiquetadaMujer(row.ref)) row.segmento = 'Mujer';
            row.soloComprasEarly = true;
            if (!row.stock || row.stock <= 0) row.stock = 1;
            if (row.fotoUrl && /etiquetadas/i.test(row.fotoUrl)) row.fotoUrl = '';
            filasInv.push(row);
        });
        return filasInv;
    }

    function cargarInventarioDesdeSheetsRed() {
        return fetchTextoHoja(HOJA_INVENTARIO).then(function (texto) {
            estado.encabezadosFila2 = leerEncabezadosInventario(texto);
            estado.filas = parsearFilasInventario(texto);
            aplicarOverridesStockEnFilas(estado.filas, leerPendienteSync().stockByRow);
            estado.cargadoEn = Date.now();
            programarUnificarMarcaGymShark(estado.filas);
            guardarCacheInventarioLocal();
            return paqueteInventarioDesdeEstado();
        });
    }

    function importarFilasSupabaseEnChunks(actionReplace, actionAppend, filasPayload) {
        var CHUNK = 60;
        if (!filasPayload.length) return Promise.resolve({ ok: true, inserted: 0 });
        var first = filasPayload.slice(0, CHUNK);
        var rest = filasPayload.slice(CHUNK);
        return apiAdminScript(actionReplace, { filas: first }).then(function () {
            if (!rest.length) return { ok: true };
            var i = 0;
            function next() {
                if (i >= rest.length) return Promise.resolve({ ok: true });
                var batch = rest.slice(i, i + CHUNK);
                i += CHUNK;
                return apiAdminScript(actionAppend, { filas: batch }).then(next);
            }
            return next();
        });
    }

    function importarVentasSupabaseEnChunks(ventasLines) {
        var CHUNK = 200;
        if (!ventasLines.length) return Promise.resolve({ ok: true, inserted: 0 });
        var first = ventasLines.slice(0, CHUNK);
        var rest = ventasLines.slice(CHUNK);
        return apiAdminScript('importVentasReplace', { ventas: first }).then(function () {
            if (!rest.length) return { ok: true };
            var i = 0;
            function next() {
                if (i >= rest.length) return Promise.resolve({ ok: true });
                var batch = rest.slice(i, i + CHUNK);
                i += CHUNK;
                return apiAdminScript('importVentasAppend', { ventas: batch }).then(next);
            }
            return next();
        });
    }

    function celda(f, col) {
        return col < f.length ? f[col] : '';
    }

    function parsearFilasVentas(csvTexto) {
        var grid = parseCSV(csvTexto);
        var idx = resolverIndicesVentas(grid);
        var out = [];
        for (var i = FILA_INICIO; i < grid.length; i++) {
            var f = grid[i];
            var nombre = String(celda(f, idx.nombre) || '').trim();
            var fechaRaw = String(celda(f, idx.fecha) || '').trim();
            if (esFilaEncabezadoVenta(nombre, fechaRaw)) continue;
            if (!nombre && !fechaRaw) continue;
            var precio = parseNum(celda(f, idx.precio));
            if (!nombre && precio <= 0) continue;
            var fechaIso = parseFechaVenta(fechaRaw);
            out.push({
                fechaIso: fechaIso,
                fechaRaw: fechaRaw,
                nombre: nombre,
                tipo: String(celda(f, idx.tipo) || '').trim(),
                precio: precio,
                talla: String(celda(f, idx.talla) || '').trim(),
                color: String(celda(f, idx.color) || '').trim(),
                segmento: normSegmento(celda(f, idx.segmento)),
                cliente: String(celda(f, idx.cliente) || '').trim(),
                vendedor: String(celda(f, idx.vendedor) || '').trim(),
                cuenta: String(celda(f, idx.cuenta) || '').trim(),
                redSocial: String(celda(f, idx.redSocial) || '').trim(),
                link: String(celda(f, idx.link) || '').trim(),
                telefono: String(celda(f, idx.telefono) || '').trim(),
                filaSheet: i + 1
            });
            decorarVentaPrecioOriginal(out[out.length - 1]);
        }
        return out.sort(function (a, b) {
            var ta = a.fechaIso ? new Date(a.fechaIso + 'T12:00:00').getTime() : 0;
            var tb = b.fechaIso ? new Date(b.fechaIso + 'T12:00:00').getTime() : 0;
            return tb - ta;
        });
    }

    function calcularResumen(filas) {
        var res = {
            articulosUnicos: contarArticulosUnicos(filas, true),
            lineasInventario: filas.length,
            unidades: 0,
            agotados: 0,
            stockBajo: 0,
            valorEstimado: 0,
            porMarca: {},
            porSegmento: { Hombre: 0, Mujer: 0 },
            ubicaciones: {}
        };
        filas.forEach(function (r) {
            var stock = r.stock || 0;
            res.unidades += stock;
            if (stock === 0) res.agotados++;
            else if (stock <= 2) res.stockBajo++;
            if (stock > 0) {
                if (r.valorLinea > 0) res.valorEstimado += r.valorLinea;
                else if (r.precio > 0) res.valorEstimado += r.precio * stock;
            }
            var m = r.marca || 'Sin marca';
            res.porMarca[m] = (res.porMarca[m] || 0) + stock;
            if (r.segmento === 'Mujer') res.porSegmento.Mujer += stock;
            else res.porSegmento.Hombre += stock;
            var u = r.ubicacion || 'Sin ubicación';
            if (!res.ubicaciones[u]) res.ubicaciones[u] = { lineas: 0, unidades: 0 };
            res.ubicaciones[u].lineas++;
            res.ubicaciones[u].unidades += r.stock;
        });
        return res;
    }

    function inicioDiaLocal(d) {
        var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        return x.getTime();
    }

    function inicioSemanaLunes(ref) {
        var d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
        var dia = d.getDay();
        var restar = dia === 0 ? 6 : dia - 1;
        d.setDate(d.getDate() - restar);
        return d.getTime();
    }

    var MESES_ABREV = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

    function mesAbrev(monthIndex) {
        return MESES_ABREV[monthIndex] || '';
    }

    function etiquetaRangoSemana(ref) {
        ref = ref || new Date();
        var tLunes = inicioSemanaLunes(ref);
        var lun = new Date(tLunes);
        var dom = new Date(tLunes);
        dom.setDate(dom.getDate() + 6);
        if (lun.getMonth() === dom.getMonth()) {
            return lun.getDate() + '–' + dom.getDate() + ' ' + mesAbrev(lun.getMonth());
        }
        return lun.getDate() + ' ' + mesAbrev(lun.getMonth()) + '–' + dom.getDate() + ' ' + mesAbrev(dom.getMonth());
    }

    function etiquetaDia(ref) {
        ref = ref || new Date();
        return ref.getDate() + ' ' + mesAbrev(ref.getMonth());
    }

    function etiquetaMesActual(ref) {
        ref = ref || new Date();
        return mesAbrev(ref.getMonth());
    }

    function fechaLocalIso(ref) {
        return ref.getFullYear() + '-' + pad2(ref.getMonth() + 1) + '-' + pad2(ref.getDate());
    }

    function enPeriodo(fechaIso, periodo) {
        if (!fechaIso) return false;
        var partes = fechaIso.split('-');
        if (partes.length !== 3) return false;
        var hoy = new Date();
        if (periodo === 'hoy') return fechaIso === fechaLocalIso(hoy);
        if (periodo === 'semana') {
            var tLunes = inicioSemanaLunes(hoy);
            var lun = new Date(tLunes);
            var dom = new Date(tLunes);
            dom.setDate(dom.getDate() + 6);
            var isoLun = fechaLocalIso(lun);
            var isoDom = fechaLocalIso(dom);
            return fechaIso >= isoLun && fechaIso <= isoDom;
        }
        if (periodo === 'mes') {
            return parseInt(partes[0], 10) === hoy.getFullYear() &&
                parseInt(partes[1], 10) === hoy.getMonth() + 1;
        }
        return false;
    }

    function esLineaVentaRetail(v) {
        if (!v) return false;
        var precio = Number(v.precio);
        if (isNaN(precio)) precio = 0;
        if (precio < 0) return false;
        var nombre = String(v.nombre || '').trim();
        var fechaRaw = String(v.fechaRaw || '').trim();
        if (esFilaEncabezadoVenta(nombre, fechaRaw)) return false;
        if (precio > 0) return true;
        return !!nombre;
    }

    function acumularPeriodo(rv, venta, periodo) {
        if (!esLineaVentaRetail(venta)) return;
        if (!enPeriodo(venta.fechaIso, periodo)) return;
        rv[periodo].monto += venta.precio;
        rv[periodo].count++;
    }

    var CUENTAS_VENTAS_CANON = [
        { match: 'daniel', label: 'Daniel' },
        { match: 'ugo', label: 'Ugo' },
        { match: 'fer', label: 'Fer' }
    ];

    function etiquetaCuentaVentas(cuenta) {
        var c = String(cuenta || '').trim();
        if (!c) return 'Sin cuenta';
        var low = c.toLowerCase();
        var i;
        for (i = 0; i < CUENTAS_VENTAS_CANON.length; i++) {
            var m = CUENTAS_VENTAS_CANON[i].match;
            if (low.indexOf(m) === 0 || low.indexOf(m + ' ') >= 0 || low.indexOf(' ' + m) >= 0) {
                return CUENTAS_VENTAS_CANON[i].label;
            }
        }
        return c;
    }

    function calcularResumenVentas(ventas) {
        var rv = {
            hoy: { monto: 0, count: 0 },
            semana: { monto: 0, count: 0 },
            mes: { monto: 0, count: 0 },
            porVendedorMes: {},
            porSegmentoMes: { Hombre: 0, Mujer: 0, '': 0 },
            porTipoMes: {},
            porCuentaSemana: {},
            porCuentaMes: {},
            masVendidosMes: {},
            totalRegistros: ventas.length
        };
        ventas.forEach(function (v) {
            acumularPeriodo(rv, v, 'hoy');
            acumularPeriodo(rv, v, 'semana');
            acumularPeriodo(rv, v, 'mes');
            var cuenta = etiquetaCuentaVentas(v.cuenta);
            if (enPeriodo(v.fechaIso, 'semana') && esLineaVentaRetail(v)) {
                rv.porCuentaSemana[cuenta] = (rv.porCuentaSemana[cuenta] || 0) + v.precio;
            }
            if (!enPeriodo(v.fechaIso, 'mes') || !esLineaVentaRetail(v)) return;
            var vend = v.vendedor || 'Sin vendedor';
            rv.porVendedorMes[vend] = (rv.porVendedorMes[vend] || 0) + v.precio;
            var seg = v.segmento || '';
            rv.porSegmentoMes[seg] = (rv.porSegmentoMes[seg] || 0) + v.precio;
            var tipo = v.tipo || 'Sin tipo';
            rv.porTipoMes[tipo] = (rv.porTipoMes[tipo] || 0) + 1;
            rv.porCuentaMes[cuenta] = (rv.porCuentaMes[cuenta] || 0) + v.precio;
            if (v.nombre) {
                rv.masVendidosMes[v.nombre] = (rv.masVendidosMes[v.nombre] || 0) + 1;
            }
        });
        return rv;
    }

    /** Últimos N meses calendario (incl. mes actual), montos de venta por mes. */
    function ventasPorMes(ventas, cantidadMeses) {
        cantidadMeses = cantidadMeses || 12;
        var hoy = new Date();
        var buckets = [];
        var porKey = {};
        var i;
        for (i = cantidadMeses - 1; i >= 0; i--) {
            var d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
            var key = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
            var b = {
                key: key,
                label: mesAbrev(d.getMonth()) + ' \'' + String(d.getFullYear()).slice(-2),
                monto: 0,
                count: 0
            };
            buckets.push(b);
            porKey[key] = b;
        }
        (ventas || []).forEach(function (v) {
            if (!esLineaVentaRetail(v)) return;
            if (!v.fechaIso || v.fechaIso.length < 7) return;
            var k = v.fechaIso.slice(0, 7);
            if (porKey[k]) {
                porKey[k].monto += v.precio || 0;
                porKey[k].count += 1;
            }
        });
        return buckets;
    }

    /** Ventas por año calendario: desde el primer año con ventas (máx. N años) hasta el actual. */
    function ventasPorAnio(ventas, maxAnios) {
        maxAnios = maxAnios || 5;
        var anioActual = new Date().getFullYear();
        var primero = anioActual;
        (ventas || []).forEach(function (v) {
            if (!esLineaVentaRetail(v) || !v.fechaIso || v.fechaIso.length < 4) return;
            var y = parseInt(v.fechaIso.slice(0, 4), 10);
            if (y > 2000 && y <= anioActual && y < primero) primero = y;
        });
        var desde = Math.max(primero, anioActual - maxAnios + 1);
        var buckets = [];
        var porKey = {};
        for (var y2 = desde; y2 <= anioActual; y2++) {
            var b = { key: String(y2), label: String(y2), monto: 0, count: 0 };
            buckets.push(b);
            porKey[b.key] = b;
        }
        (ventas || []).forEach(function (v) {
            if (!esLineaVentaRetail(v) || !v.fechaIso || v.fechaIso.length < 4) return;
            var b2 = porKey[v.fechaIso.slice(0, 4)];
            if (b2) {
                b2.monto += v.precio || 0;
                b2.count += 1;
            }
        });
        return buckets;
    }

    /** Últimas N semanas (lunes–domingo, incl. semana actual). */
    function ventasPorSemana(ventas, cantidadSemanas) {
        cantidadSemanas = cantidadSemanas || 12;
        var hoy = new Date();
        var tEstaSemana = inicioSemanaLunes(hoy);
        var buckets = [];
        var i;
        for (i = cantidadSemanas - 1; i >= 0; i--) {
            var lun = new Date(tEstaSemana);
            lun.setDate(lun.getDate() - i * 7);
            var dom = new Date(lun);
            dom.setDate(dom.getDate() + 6);
            var isoLun = fechaLocalIso(lun);
            var isoDom = fechaLocalIso(dom);
            var label;
            if (lun.getMonth() === dom.getMonth()) {
                label = lun.getDate() + '–' + dom.getDate() + ' ' + mesAbrev(lun.getMonth());
            } else {
                label = lun.getDate() + ' ' + mesAbrev(lun.getMonth()) + '–' + dom.getDate() + ' ' +
                    mesAbrev(dom.getMonth());
            }
            buckets.push({
                key: isoLun,
                isoLun: isoLun,
                isoDom: isoDom,
                label: label,
                monto: 0,
                count: 0
            });
        }
        (ventas || []).forEach(function (v) {
            if (!esLineaVentaRetail(v)) return;
            if (!v.fechaIso) return;
            for (i = 0; i < buckets.length; i++) {
                var b = buckets[i];
                if (v.fechaIso >= b.isoLun && v.fechaIso <= b.isoDom) {
                    b.monto += v.precio || 0;
                    b.count += 1;
                    break;
                }
            }
        });
        return buckets;
    }

    function cfgAdmin() {
        return global.OBEBE_ADMIN_CONFIG || { appsScriptUrl: '', permitirEscrituraLocal: true };
    }

    function appsScriptConfigurado() {
        return !!String(cfgAdmin().appsScriptUrl || '').trim();
    }

    function usarSupabase() {
        return global.ObebeAdminBackend && ObebeAdminBackend.usarSupabaseAdmin();
    }

    function supabaseListo() {
        return global.ObebeAdminBackend && ObebeAdminBackend.supabaseListoAdmin();
    }

    function escrituraLocalHabilitada() {
        if (usarSupabase() && supabaseListo()) return false;
        var c = cfgAdmin();
        if (appsScriptConfigurado()) return false;
        return c.permitirEscrituraLocal !== false;
    }

    function leerPendienteSync() {
        try {
            var raw = localStorage.getItem(PENDING_SYNC_KEY);
            if (!raw) return { stockByRow: {}, ventasLocales: [] };
            var o = JSON.parse(raw);
            if (!o || typeof o !== 'object') return { stockByRow: {}, ventasLocales: [] };
            return {
                stockByRow: o.stockByRow && typeof o.stockByRow === 'object' ? o.stockByRow : {},
                ventasLocales: Array.isArray(o.ventasLocales) ? o.ventasLocales : []
            };
        } catch (e) {
            return { stockByRow: {}, ventasLocales: [] };
        }
    }

    function guardarPendienteSync(pend) {
        try {
            localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(pend || { stockByRow: {}, ventasLocales: [] }));
        } catch (e) {
            console.warn('[admin-data] pending sync', e);
        }
    }

    function limpiarPendienteSync() {
        try {
            localStorage.removeItem(PENDING_SYNC_KEY);
        } catch (e) { /* ignore */ }
    }

    function aplicarOverridesStockEnFilas(filas, stockByRow) {
        if (!filas || !stockByRow) return;
        var colStock = idxInventario().stock != null ? idxInventario().stock : IDX.stock;
        Object.keys(stockByRow).forEach(function (k) {
            var row = parseInt(k, 10);
            var stock = parseInt(stockByRow[k], 10);
            if (isNaN(row) || isNaN(stock)) return;
            filas.forEach(function (f) {
                if (f.filaSheet !== row && f.inventarioDbId !== row) return;
                f.stock = stock;
                if (f.celdas) f.celdas[colStock] = String(stock);
            });
        });
    }

    function fusionarVentasConPendientes(desdeSheet, pendientes) {
        var sheet = desdeSheet || [];
        var extra = pendientes || [];
        if (!extra.length) return sheet;
        var vistos = {};
        sheet.forEach(function (v) {
            var k = [v.fechaRaw, v.nombre, v.precio, v.talla, v.cliente, v.vendedor].join('|');
            vistos[k] = true;
        });
        var unicas = extra.filter(function (v) {
            var k = [v.fechaRaw, v.nombre, v.precio, v.talla, v.cliente, v.vendedor].join('|');
            if (vistos[k]) return false;
            vistos[k] = true;
            return true;
        });
        return unicas.concat(sheet);
    }

    function registrarPendienteTrasVentaLocal(stockUpdates, ventasLocal) {
        var pend = leerPendienteSync();
        (stockUpdates || []).forEach(function (u) {
            if (u.row != null) pend.stockByRow[String(u.row)] = u.stock;
        });
        (ventasLocal || []).forEach(function (v) {
            pend.ventasLocales.unshift(v);
        });
        guardarPendienteSync(pend);
    }

    function aplicarVentaRetailEnEstado(stockUpdates, ventasLocal) {
        aplicarStockUpdateEnEstado(stockUpdates);
        (ventasLocal || []).forEach(function (v) {
            estado.ventas.unshift(v);
        });
        estado.ventasCargadoEn = Date.now();
        guardarCacheVentasLocal();
    }

    function fechaTextoHoyVentas() {
        var d = new Date();
        return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
    }

    function linkConPrecioOriginal(link, precioCobrado, precioOriginal) {
        link = String(link || '').replace(/\[\[orig:[\d.]+\]\]/g, '').trim();
        var orig = parseNum(precioOriginal);
        var cob = parseNum(precioCobrado);
        if (orig > 0 && Math.abs(orig - cob) >= 0.5) {
            link = (link ? link + ' ' : '') + '[[orig:' + orig + ']]';
        }
        return link;
    }

    function linkConMetaStock(link, inventarioDbId, delta) {
        link = String(link || '').replace(/\[\[stock:\d+:-?\d+\]\]/g, '').trim();
        var id = parseInt(inventarioDbId, 10) || 0;
        var d = parseInt(delta, 10) || 0;
        if (id && d) {
            link = (link ? link + ' ' : '') + '[[stock:' + id + ':' + d + ']]';
        }
        return link;
    }

    function metaStockDesdeLinkVenta(link) {
        var m = String(link || '').match(/\[\[stock:(\d+):(-?\d+)\]\]/);
        if (!m) return null;
        var inventarioId = parseInt(m[1], 10) || 0;
        var delta = parseInt(m[2], 10) || 0;
        if (!inventarioId || !delta) return null;
        var unidades = Math.abs(delta);
        if (!unidades) return null;
        return { inventarioId: inventarioId, unidades: unidades };
    }

    /** Meta de venta hecha desde Sucursales: vuelve a la sucursal, no al inventario principal. */
    function linkConMetaSucursal(link, line, unidades) {
        link = String(link || '').replace(/\[\[suc:[^\]]+\]\]/g, '').trim();
        if (!line) return link;
        var sid = String(line.sucursalId || '').trim().replace(/:/g, '');
        var sheet = parseInt(line.filaSheet, 10) || 0;
        var db = parseInt(line.inventarioDbId, 10) || 0;
        var u = Math.max(1, parseInt(unidades, 10) || 1);
        if (!sid || (!sheet && !db)) return link;
        return (link ? link + ' ' : '') + '[[suc:' + sid + ':' + sheet + ':' + db + ':' + u + ']]';
    }

    function metaSucursalDesdeLinkVenta(link) {
        var m = String(link || '').match(/\[\[suc:([^:\]]+):(\d+):(\d+):(\d+)\]\]/);
        if (!m) return null;
        var sucursalId = String(m[1] || '').trim();
        var filaSheet = parseInt(m[2], 10) || 0;
        var inventarioDbId = parseInt(m[3], 10) || 0;
        var unidades = parseInt(m[4], 10) || 0;
        if (!sucursalId || (!filaSheet && !inventarioDbId) || unidades <= 0) return null;
        return {
            sucursalId: sucursalId,
            filaSheet: filaSheet,
            inventarioDbId: inventarioDbId,
            unidades: unidades
        };
    }

    function inferirSucursalIdDesdeVenta(v) {
        if (!v) return '';
        var meta = metaSucursalDesdeLinkVenta(v.link);
        if (meta) return meta.sucursalId;
        var cuenta = String(v.cuenta || '').trim().toLowerCase();
        var red = String(v.redSocial || '').trim().toLowerCase();
        var defs = listarSucursalesInventario ? listarSucursalesInventario() : [];
        var i;
        for (i = 0; i < defs.length; i++) {
            var d = defs[i];
            if (!d) continue;
            if (d.cuenta && String(d.cuenta).trim().toLowerCase() === cuenta) return d.id;
            if (d.redSocial && String(d.redSocial).trim().toLowerCase() === red) return d.id;
            if (d.id === 'mercadolibre' && /mercado\s*libre/i.test(red)) return d.id;
        }
        return '';
    }

    function ventaDebeDevolverStock(v) {
        if (!v) return false;
        if (metaStockDesdeLinkVenta(v.link)) return true;
        if (metaSucursalDesdeLinkVenta(v.link)) return true;
        // Ventas de sucursal anteriores al meta [[suc:…]]: sin baja de inventario principal.
        if (!metaStockDesdeLinkVenta(v.link) && inferirSucursalIdDesdeVenta(v)) return true;
        return false;
    }

    function ventaDevuelveASucursal(v) {
        if (!v) return false;
        if (metaStockDesdeLinkVenta(v.link)) return false;
        return !!(metaSucursalDesdeLinkVenta(v.link) || inferirSucursalIdDesdeVenta(v));
    }

    function restaurarStockPorVentaLinea(v) {
        var meta = metaStockDesdeLinkVenta(v && v.link);
        if (!meta) return Promise.resolve(null);
        var hit = (estado.filas || []).find(function (x) {
            return x.inventarioDbId && x.inventarioDbId === meta.inventarioId;
        });
        if (!hit) {
            hit = buscarFilaInventarioPorVenta(v.nombre, v.talla, v.color);
        }
        if (!hit || !hit.filaSheet) return Promise.resolve(null);
        var unidades = Math.min(1, meta.unidades);
        var nuevo = Math.max(0, (hit.stock || 0) + unidades);
        return actualizarStockFila(hit.filaSheet, nuevo, {
            fila: hit,
            inventarioDbId: meta.inventarioId
        });
    }

    function restaurarStockSucursalPorVenta(v) {
        if (!v || !global.ObebeSucursalesStore) return Promise.resolve(null);
        var meta = metaSucursalDesdeLinkVenta(v.link);
        var sucursalId = meta ? meta.sucursalId : inferirSucursalIdDesdeVenta(v);
        if (!sucursalId) return Promise.resolve(null);
        var unidades = meta ? Math.min(1, meta.unidades) : 1;
        var f = null;
        if (meta && (meta.inventarioDbId || meta.filaSheet)) {
            f = buscarFilaInventarioPorSheetOId(meta.inventarioDbId || meta.filaSheet);
        }
        if (!f) f = buscarFilaInventarioPorVenta(v.nombre, v.talla, v.color);
        var filaSheet = (meta && meta.filaSheet) || (f && f.filaSheet) || 0;
        var inventarioDbId = (meta && meta.inventarioDbId) || (f && f.inventarioDbId) || 0;
        if (!filaSheet && !inventarioDbId) return Promise.resolve(null);
        var linea = ObebeSucursalesStore.agregarOIncrementar({
            sucursalId: sucursalId,
            filaSheet: filaSheet || inventarioDbId,
            inventarioDbId: inventarioDbId,
            ref: (f && f.ref) || parseRefMetaDesdeLink(v.link) || 0,
            nombre: (f && f.nombre) || v.nombre || '',
            talla: (f && f.talla) || v.talla || '',
            color: (f && f.color) || v.color || '',
            tipo: (f && f.tipo) || v.tipo || '',
            marca: (f && f.marca) || '',
            segmento: (f && f.segmento) || v.segmento || '',
            precioUnitario: (f && precioVentaRetailFila(f)) || v.precio || 0,
            imagenUrl: (f && urlImagenFilaInventario) ? urlImagenFilaInventario(f) : '',
            cantidad: unidades
        });
        if (!linea) {
            return Promise.resolve({ ok: false, error: 'No se pudo devolver la pieza a la sucursal.' });
        }
        return Promise.resolve({ ok: true, linea: linea, sucursalId: sucursalId });
    }

    function parseRefMetaDesdeLink(link) {
        var m = String(link || '').match(/\[\[ref:(\d+)\]\]/);
        if (!m) return 0;
        var n = parseInt(m[1], 10);
        return n > 0 ? n : 0;
    }

    function linkConMetaRef(link, ref) {
        link = String(link || '').replace(/\[\[ref:\d+\]\]/g, '').trim();
        var n = parseInt(ref, 10) || 0;
        if (n > 0) {
            link = (link ? link + ' ' : '') + '[[ref:' + n + ']]';
        }
        return link;
    }

    function filaInventarioPorDbId(dbId) {
        dbId = parseInt(dbId, 10) || 0;
        if (!dbId) return null;
        return (estado.filas || []).find(function (x) {
            return parseInt(x.inventarioDbId, 10) === dbId;
        }) || null;
    }

    function decorarVentaPrecioOriginal(v) {
        if (!v) return v;
        var raw = String(v.link || '');
        var m = raw.match(/\[\[orig:([\d.]+)\]\]/);
        if (m) v.precioOriginal = parseNum(m[1]);
        else if (!v.precioOriginal) v.precioOriginal = 0;
        var refMeta = parseRefMetaDesdeLink(raw);
        if (refMeta > 0 && !(parseInt(v.ref, 10) > 0)) v.ref = refMeta;
        var stockMeta = metaStockDesdeLinkVenta(raw);
        if (stockMeta && stockMeta.inventarioId && !(parseInt(v.inventarioDbId, 10) > 0)) {
            v.inventarioDbId = stockMeta.inventarioId;
        }
        if (!(parseNum(v.precioOriginal) > 0) && norm(v.tipo) === 'apartado') {
            var origAp = precioOriginalApartadoDeVenta(v);
            if (origAp > 0) v.precioOriginal = origAp;
        }
        v.linkVisible = raw
            .replace(/\[\[orig:[\d.]+\]\]/g, '')
            .replace(/\[\[stock:\d+:-?\d+\]\]/g, '')
            .replace(/\[\[ref:\d+\]\]/g, '')
            .trim();
        return v;
    }

    function linkVentaDesdeMeta(f, meta) {
        meta = meta || {};
        var precio = meta.precio != null ? meta.precio : (f && f.precio) || 0;
        var link = linkConPrecioOriginal(meta.link || '', precio, meta.precioOriginal);
        if (meta.stockDelta) {
            link = linkConMetaStock(link, meta.inventarioDbId || (f && f.inventarioDbId), meta.stockDelta);
        }
        var ref = parseInt(meta.ref, 10) || parseInt(f && f.ref, 10) || 0;
        if (ref > 0) link = linkConMetaRef(link, ref);
        return link;
    }

    function lineaVentaDesdeFila(f, meta) {
        meta = meta || {};
        return [
            meta.fechaRaw || fechaTextoHoyVentas(),
            f.nombre || '',
            f.tipo || '',
            String(meta.precio != null ? meta.precio : f.precio || 0),
            f.talla || '',
            f.color || '',
            f.segmento || '',
            meta.cliente || '',
            meta.vendedor || '',
            meta.cuenta || '',
            meta.redSocial || '',
            linkVentaDesdeMeta(f, meta),
            meta.telefono || ''
        ];
    }

    function ventaObjetoDesdeFila(f, meta) {
        meta = meta || {};
        var fechaRaw = meta.fechaRaw || fechaTextoHoyVentas();
        var precio = meta.precio != null ? meta.precio : f.precio || 0;
        return {
            fechaIso: parseFechaVenta(fechaRaw) || fechaLocalIso(new Date()),
            fechaRaw: fechaRaw,
            nombre: f.nombre,
            tipo: f.tipo,
            precio: precio,
            talla: f.talla,
            color: f.color,
            segmento: f.segmento,
            cliente: meta.cliente || '',
            vendedor: meta.vendedor || '',
            cuenta: meta.cuenta || '',
            redSocial: meta.redSocial || '',
            link: linkVentaDesdeMeta(f, meta),
            telefono: meta.telefono || '',
            filaSheet: 0,
            inventarioDbId: f.inventarioDbId || meta.inventarioDbId || 0,
            ref: parseInt(f.ref, 10) || parseInt(meta.ref, 10) || 0
        };
    }

    function apiAdminScript(action, payload, uiOpts) {
        uiOpts = uiOpts || {};
        var bloquea = !uiOpts.silent &&
            /registrarVenta|actualizarStock|updateVenta|deleteVenta|createVenta|updateCells|appendRow|deleteRows|import/i.test(String(action || ''));
        function envolver(p) {
            if (!bloquea || !global.ObebeAdminDialog || !ObebeAdminDialog.mientras) return p;
            return ObebeAdminDialog.mientras(p, 'Procesando…');
        }
        if (usarSupabase()) {
            if (!supabaseListo()) {
                return Promise.reject(new Error(
                    'Supabase incompleto: supabaseUrl, supabaseAnonKey y adminApiUrl en admin-config.js.'
                ));
            }
            return envolver(ObebeAdminBackend.callAdminApi(action, payload).then(function (res) {
                if (!res || res.ok === false) {
                    throw new Error((res && res.error) || 'Error API Supabase');
                }
                return res;
            }));
        }
        var c = cfgAdmin();
        if (!c.appsScriptUrl) {
            return Promise.reject(new Error('Falta appsScriptUrl en admin-config.js (Web App Apps Script).'));
        }
        return Promise.reject(new Error(
            'Apps Script ya no está soportado. Usa dataSource supabase y autenticación del panel.'
        ));
    }

    function cargarInventarioDesdeSupabase() {
        return ObebeAdminBackend.fetchInventarioRaw().then(function (rows) {
            if (!estado.encabezadosFila2 || !estado.encabezadosFila2.length) {
                estado.encabezadosFila2 = combinarEncabezadosInventario([]);
            }
            estado.filas = parsearFilasInventarioSupabase(rows);
            programarUnificarMarcaGymShark(estado.filas);
            if (!rows.length) {
                estado.avisoSupabase =
                    'Supabase no tiene inventario todavía. Importa desde Google (admin-api) una vez. ' +
                    'Mientras tanto se intenta leer el Sheet (solo lectura).';
                return cargarInventarioDesdeSheetsRed();
            }
            if (!estado.filas.length) {
                var msgParse = 'Supabase devolvió ' + rows.length +
                    ' filas pero no se pudieron leer. Recarga con Ctrl+F5 o revisa la consola.';
                estado.avisoSupabase = msgParse;
                return Promise.reject(new Error(msgParse));
            }
            estado.avisoSupabase = '';
            estado.cargadoEn = Date.now();
            guardarCacheInventarioLocal();
            return paqueteInventarioDesdeEstado();
        });
    }

    function cargarVentasDesdeSupabase() {
        return ObebeAdminBackend.fetchVentasDesdeApi().then(function (ventas) {
            var pend = leerPendienteSync();
            estado.ventas = fusionarVentasConPendientes(ventas, pend.ventasLocales);
            estado.ventas.forEach(decorarVentaPrecioOriginal);
            estado.ventasCargadoEn = Date.now();
            guardarCacheVentasLocal();
            var pack = paqueteVentasDesdeEstado();
            return {
                ventas: pack.ventas,
                resumenVentas: pack.resumenVentas,
                clientes: pack.clientes
            };
        });
    }

    function probarConexionSupabase() {
        if (!supabaseListo()) {
            return Promise.resolve({ ok: false, error: 'Faltan URL o claves en admin-config.js' });
        }
        return ObebeAdminBackend.callAdminApi('ping', {}).then(function (ping) {
            return ObebeAdminBackend.callAdminApi('getDbStats', {}).then(function (stats) {
                return ObebeAdminBackend.fetchInventarioRaw().then(function (rows) {
                    return {
                        ok: true,
                        ping: ping,
                        stats: stats,
                        inventarioLeido: (rows || []).length
                    };
                });
            });
        }).catch(function (e) {
            return { ok: false, error: e.message || String(e) };
        });
    }

    function importarSoloVentasDesdeGoogle() {
        if (!supabaseListo()) {
            return Promise.reject(new Error('Configura Supabase y despliega admin-api.'));
        }
        return apiAdminScript('importVentasFromGoogle', {}).then(function (res) {
            return cargarVentas(true).then(function () {
                return res;
            });
        }).catch(function (err) {
            var msg = err.message || String(err);
            if (msg.indexOf('desconocida') >= 0 || msg.indexOf('Acción') >= 0) {
                return Promise.reject(new Error(
                    'La Edge Function no tiene importVentasFromGoogle. Redeploy admin-api con el index.ts del repo.'
                ));
            }
            throw err;
        });
    }

    function migrarDesdeGoogleSheets() {
        if (!supabaseListo()) {
            return Promise.reject(new Error('Configura Supabase y despliega admin-api antes de migrar.'));
        }
        return apiAdminScript('importFromGoogleRetail', {}).then(function (res) {
            limpiarPendienteSync();
            estado.avisoSupabase = '';
            return cargarInventario(true).then(function () {
                return cargarVentas(true);
            }).then(function () {
                return res;
            });
        }).catch(function (err) {
            var msg = err.message || String(err);
            if (msg.indexOf('desconocida') >= 0 || msg.indexOf('Acción') >= 0) {
                return migrarDesdeGoogleSheetsLegacy();
            }
            throw err;
        });
    }

    function migrarDesdeGoogleSheetsLegacy() {
        return Promise.all([
            fetchTextoHoja(HOJA_INVENTARIO),
            fetchTextoHoja(HOJA_VENTAS)
        ]).then(function (parts) {
            var filas = parsearFilasInventario(parts[0]);
            var ventasGrid = parseCSV(parts[1]);
            var idx = resolverIndicesVentas(ventasGrid);
            var ventasLines = [];
            for (var i = FILA_INICIO; i < ventasGrid.length; i++) {
                var f = ventasGrid[i];
                var nombre = String(celda(f, idx.nombre) || '').trim();
                var fechaRaw = String(celda(f, idx.fecha) || '').trim();
                if (esFilaEncabezadoVenta(nombre, fechaRaw)) continue;
                if (!nombre && !fechaRaw) continue;
                ventasLines.push([
                    fechaRaw,
                    nombre,
                    String(celda(f, idx.tipo) || '').trim(),
                    String(parseNum(celda(f, idx.precio))),
                    String(celda(f, idx.talla) || '').trim(),
                    String(celda(f, idx.color) || '').trim(),
                    normSegmento(celda(f, idx.segmento)),
                    String(celda(f, idx.cliente) || '').trim(),
                    String(celda(f, idx.vendedor) || '').trim(),
                    String(celda(f, idx.cuenta) || '').trim(),
                    String(celda(f, idx.redSocial) || '').trim(),
                    String(celda(f, idx.link) || '').trim(),
                    String(celda(f, idx.telefono) || '').trim()
                ]);
            }
            var invPayload = filas.map(function (r) {
                return { celdas: r.celdas, legacy_sheet_row: r.filaSheet };
            });
            if (!invPayload.length) {
                return Promise.reject(new Error('No se leyeron filas de INVENTARIO desde Google.'));
            }
            return importarFilasSupabaseEnChunks(
                'importInventarioReplace',
                'importInventarioAppend',
                invPayload
            ).then(function () {
                return importarVentasSupabaseEnChunks(ventasLines);
            }).then(function () {
                limpiarPendienteSync();
                estado.avisoSupabase = '';
                return cargarInventario(true).then(function () {
                    return cargarVentas(true);
                });
            });
        });
    }

    function resolverFilaInventarioViva(f) {
        if (!f) return null;
        var dbId = parseInt(f.inventarioDbId, 10) || 0;
        var filaSheet = parseInt(f.filaSheet, 10) || 0;
        var live = (estado.filas || []).find(function (x) {
            if (dbId && x.inventarioDbId === dbId) return true;
            return filaSheet && x.filaSheet === filaSheet;
        });
        if (live) return live;
        if (f.nombre) {
            live = buscarFilaInventarioPorVenta(f.nombre, f.talla, f.color);
            if (live) return live;
        }
        return f;
    }

    function registrarVentaRetail(carrito, meta, opts) {
        meta = meta || {};
        opts = opts || {};
        var moverStock = opts.ajustarStock !== false;
        if (!carrito || !carrito.length) {
            return Promise.resolve({ ok: false, error: 'Agrega al menos un artículo.' });
        }
        var ventas = [];
        var ventasLocal = [];
        var stockByKey = {};
        var filasPorKey = {};
        carrito.forEach(function (c) {
            var live = resolverFilaInventarioViva(c.fila);
            if (!live) return;
            var dbId = parseInt(live.inventarioDbId, 10) || 0;
            var filaSheet = parseInt(live.filaSheet, 10) || 0;
            if (!dbId && !filaSheet) return;
            var key = dbId ? ('id:' + dbId) : ('sheet:' + filaSheet);
            var qty = c.cantidad || 1;
            filasPorKey[key] = live;
            var precioU = c.precioUnitario != null ? c.precioUnitario : precioVentaRetailFila(live);
            var lineMeta = Object.assign({}, meta, {
                precio: precioU,
                precioOriginal: c.precioOriginal != null ? c.precioOriginal : precioVentaRetailFila(live),
                inventarioDbId: dbId,
                stockDelta: moverStock ? -1 : 0
            });
            for (var i = 0; i < qty; i++) {
                ventas.push(lineaVentaDesdeFila(live, lineMeta));
                ventasLocal.push(ventaObjetoDesdeFila(live, lineMeta));
            }
            stockByKey[key] = (stockByKey[key] || 0) + qty;
        });
        if (!ventas.length) {
            return Promise.resolve({ ok: false, error: 'No se pudo identificar el artículo en inventario.' });
        }
        // Etapa B: enviar deltas (no stock absoluto calculado en el navegador).
        var stockUpdates = moverStock ? Object.keys(stockByKey).map(function (k) {
            var live = filasPorKey[k];
            var dbId = parseInt(live && live.inventarioDbId, 10) || 0;
            var filaSheet = parseInt(live && live.filaSheet, 10) || 0;
            var qtyTotal = stockByKey[k] || 0;
            return {
                row: dbId || filaSheet,
                delta: -qtyTotal,
                inventarioDbId: dbId
            };
        }) : [];
        if (moverStock && usarSupabase() && supabaseListo()) {
            var sinId = stockUpdates.some(function (u) { return !u.inventarioDbId; });
            if (sinId) {
                return Promise.resolve({
                    ok: false,
                    error: 'Falta el id de inventario del artículo. Recarga el admin e inténtalo de nuevo.'
                });
            }
        }
        if (escrituraLocalHabilitada()) {
            var localesAbs = stockUpdates.map(function (u) {
                var live = (estado.filas || []).find(function (x) {
                    return u.inventarioDbId && x.inventarioDbId === u.inventarioDbId;
                });
                var actual = live ? (live.stock || 0) : 0;
                return {
                    row: u.row,
                    inventarioDbId: u.inventarioDbId,
                    stock: Math.max(0, actual + (u.delta || 0)),
                    delta: u.delta
                };
            });
            aplicarVentaRetailEnEstado(localesAbs, ventasLocal);
            registrarPendienteTrasVentaLocal(localesAbs, ventasLocal);
            return Promise.resolve({
                ok: true,
                soloLocal: true,
                ventas: ventasLocal.length,
                clientes: calcularPerfilesClientes(estado.ventas)
            });
        }
        var saleIdem = 'retail:' + Date.now() + ':' + Math.random().toString(36).slice(2, 10);
        return apiAdminScript('registrarVentaRetail', {
            ventas: ventas,
            stockUpdates: stockUpdates,
            idempotencyKey: saleIdem
        })
            .then(function (res) {
                if (!res || res.ok === false) {
                    throw new Error((res && res.error) || 'Error al registrar venta');
                }
                if (moverStock && !(Array.isArray(res.stockAplicados) && res.stockAplicados.length)) {
                    throw new Error(
                        'La venta se intentó registrar pero el stock no se modificó en el servidor. Recarga e inténtalo de nuevo.'
                    );
                }
                limpiarPendienteSync();
                aplicarVentaRetailEnEstado(
                    Array.isArray(res.stockAplicados) && res.stockAplicados.length ? res.stockAplicados : stockUpdates,
                    ventasLocal
                );
                // Releer inventario desde Supabase para no dejar el admin con caché vieja.
                return cargarInventarioDesdeSupabase().then(function () {
                    return {
                        ok: true,
                        ventas: ventasLocal.length,
                        clientes: calcularPerfilesClientes(estado.ventas),
                        stockAplicados: res.stockAplicados || []
                    };
                }).catch(function () {
                    return {
                        ok: true,
                        ventas: ventasLocal.length,
                        clientes: calcularPerfilesClientes(estado.ventas),
                        stockAplicados: res.stockAplicados || []
                    };
                });
            });
    }

    function ventaCamposDesdeObj(v) {
        v = v || {};
        return {
            fechaRaw: v.fechaRaw || '',
            nombre: v.nombre || '',
            tipo: v.tipo || '',
            precio: v.precio != null ? v.precio : 0,
            talla: v.talla || '',
            color: v.color || '',
            segmento: v.segmento || '',
            cliente: v.cliente || '',
            vendedor: v.vendedor || '',
            cuenta: v.cuenta || '',
            redSocial: v.redSocial || '',
            link: v.link || '',
            telefono: v.telefono || ''
        };
    }

    function ventaObjetoDesdeCampos(campos, ventaId) {
        campos = campos || {};
        var fechaRaw = String(campos.fechaRaw || '').trim() || fechaTextoHoyVentas();
        var precio = parseNum(campos.precio);
        return decorarVentaPrecioOriginal({
            fechaIso: parseFechaVenta(fechaRaw) || fechaLocalIso(new Date()),
            fechaRaw: fechaRaw,
            nombre: String(campos.nombre || '').trim(),
            tipo: String(campos.tipo || '').trim(),
            precio: precio,
            talla: String(campos.talla || '').trim(),
            color: String(campos.color || '').trim(),
            segmento: normSegmento(campos.segmento),
            cliente: String(campos.cliente || '').trim(),
            vendedor: String(campos.vendedor || '').trim(),
            cuenta: String(campos.cuenta || '').trim(),
            redSocial: String(campos.redSocial || '').trim(),
            link: String(campos.link || '').trim(),
            telefono: String(campos.telefono || '').trim(),
            filaSheet: ventaId || 0
        });
    }

    function reemplazarVentaEnEstado(ventaId, nuevo) {
        var id = parseInt(ventaId, 10);
        var idx = estado.ventas.findIndex(function (v) { return v.filaSheet === id; });
        if (idx < 0) return false;
        if (nuevo) estado.ventas[idx] = nuevo;
        else estado.ventas.splice(idx, 1);
        estado.ventasCargadoEn = Date.now();
        guardarCacheVentasLocal();
        return true;
    }

    function insertarVentaEnEstado(nuevo) {
        if (!nuevo) return;
        if (!parseInt(nuevo.filaSheet, 10) && escrituraLocalHabilitada()) {
            nuevo.filaSheet = generarVentaLocalId();
        }
        estado.ventas.unshift(nuevo);
        estado.ventasCargadoEn = Date.now();
        guardarCacheVentasLocal();
    }

    function generarVentaLocalId() {
        var min = 0;
        (estado.ventas || []).forEach(function (v) {
            var id = parseInt(v.filaSheet, 10);
            if (!isNaN(id) && id < min) min = id;
        });
        return min - 1;
    }

    function ventaTieneIdEditable(v) {
        return !!parseInt(v && v.filaSheet, 10);
    }

    function ventasNecesitanSincronizarIds(list) {
        list = list || estado.ventas || [];
        if (!list.length) return false;
        if (!list.some(function (v) { return !ventaTieneIdEditable(v); })) return false;
        return true;
    }

    function repararVentasLocalIdsNegativos() {
        var changed = false;
        (estado.ventas || []).forEach(function (v) {
            if (!ventaTieneIdEditable(v)) {
                v.filaSheet = generarVentaLocalId();
                changed = true;
            }
        });
        if (changed) {
            estado.ventasCargadoEn = Date.now();
            guardarCacheVentasLocal();
        }
        return changed;
    }

    function sincronizarVentasParaEdicion() {
        if (usarSupabase() && supabaseListo()) {
            return cargarVentasDesdeSupabase().then(function (paq) {
                if (paq && paq.ventas) {
                    estado.ventas = paq.ventas;
                    estado.resumenVentas = paq.resumenVentas;
                    estado.ventasCargadoEn = Date.now();
                    guardarCacheVentasLocal();
                }
                return paq;
            });
        }
        repararVentasLocalIdsNegativos();
        return Promise.resolve(paqueteVentasDesdeEstado());
    }

    function aplicarStockUpdateEnEstado(stockUpdates) {
        (stockUpdates || []).forEach(function (u) {
            var hit = estado.filas.find(function (x) {
                if (u.inventarioDbId && x.inventarioDbId === u.inventarioDbId) return true;
                return x.filaSheet === u.row || (x.inventarioDbId && x.inventarioDbId === u.row);
            });
            var stockFinal = u.stock;
            if ((stockFinal == null || isNaN(stockFinal)) && u.delta != null && hit) {
                stockFinal = Math.max(0, (hit.stock || 0) + parseInt(u.delta, 10));
            }
            if (hit && stockFinal != null && !isNaN(stockFinal)) {
                hit.stock = stockFinal;
                if (hit.celdas) hit.celdas[IDX.stock] = String(stockFinal);
            }
            notificarCambioStockInventario(hit ? hit.filaSheet : u.row, stockFinal);
        });
        sincronizarHistoricoInventario(estado.filas);
        guardarCacheInventarioLocal();
    }

    function esErrorAccionVentaAntigua(err) {
        var m = String((err && err.message) || err || '');
        return /acci[oó]n desconocida|unknown action|desconocida/i.test(m);
    }

    function mensajeErrorParaUi(msg) {
        if (msg == null || msg === '') return null;
        if (typeof msg === 'string') {
            var ts = msg.trim();
            if (!ts || ts === '[object Object]') return null;
            return ts;
        }
        if (typeof msg === 'object') {
            if (msg.message) return mensajeErrorParaUi(msg.message);
            if (msg.error) return mensajeErrorParaUi(msg.error);
            try {
                var j = JSON.stringify(msg);
                if (j && j !== '{}' && j !== 'null') return j;
            } catch (e) { /* ignore */ }
            return null;
        }
        var s = String(msg).trim();
        if (!s || s === '[object Object]') return null;
        return s;
    }

    function errorVentasParaUi(msg) {
        var t = mensajeErrorParaUi(msg);
        if (!t) return null;
        if (esErrorAccionVentaAntigua({ message: t })) return null;
        return t;
    }

    function lineaVentaDesdeObj(v) {
        return [
            v.fechaRaw || '',
            v.nombre || '',
            v.tipo || '',
            String(v.precio != null ? v.precio : 0),
            v.talla || '',
            v.color || '',
            v.segmento || '',
            v.cliente || '',
            v.vendedor || '',
            v.cuenta || '',
            v.redSocial || '',
            v.link || '',
            v.telefono || ''
        ];
    }

    function ventasObjsALineas(list) {
        return (list || []).map(lineaVentaDesdeObj);
    }

    function buscarFilaInventarioPorVenta(nombre, talla, color) {
        var nn = norm(nombre);
        if (!nn) return null;
        var nt = norm(talla);
        var nc = norm(color);
        var exactos = [];
        var porNombre = [];
        for (var i = 0; i < estado.filas.length; i++) {
            var f = estado.filas[i];
            if (norm(f.nombre) !== nn) continue;
            porNombre.push(f);
            if (nt && norm(f.talla) !== nt) continue;
            if (nc && norm(f.color) !== nc) continue;
            exactos.push(f);
        }
        if (exactos.length) return exactos[0];
        // Si solo hay una variante con ese nombre, úsala (evita "—" en ventas).
        if (porNombre.length === 1) return porNombre[0];
        // Misma talla, cualquier color (o viceversa) si queda un único candidato.
        if (nt) {
            var porTalla = porNombre.filter(function (f) { return norm(f.talla) === nt; });
            if (porTalla.length === 1) return porTalla[0];
            if (!nc && porTalla.length) return porTalla[0];
        }
        if (nc) {
            var porColor = porNombre.filter(function (f) { return norm(f.color) === nc; });
            if (porColor.length === 1) return porColor[0];
        }
        return null;
    }

    function buscarFilaInventarioApartado(prenda) {
        prenda = prenda || {};
        if (prenda.inventarioId) {
            var porId = estado.filas.find(function (f) {
                return idFilaInventario(f) === prenda.inventarioId;
            });
            if (porId) return porId;
        }
        if (prenda.filaSheet) {
            var porFila = estado.filas.find(function (f) { return f.filaSheet === prenda.filaSheet; });
            if (porFila) return porFila;
        }
        var nn = norm(prenda.nombre);
        if (!nn) return null;
        var nt = norm(prenda.talla);
        var nc = norm(prenda.color);
        var nm = prenda.marca ? norm(normalizarMarca(prenda.marca)) : '';
        var candidatos = estado.filas.filter(function (f) {
            if (norm(f.nombre) !== nn) return false;
            if (nt && norm(f.talla) !== nt) return false;
            if (nc && norm(f.color) !== nc) return false;
            if (nm && norm(normalizarMarca(f.marca)) !== nm) return false;
            return true;
        });
        if (candidatos.length === 1) return candidatos[0];
        if (candidatos.length > 1) return candidatos[0];
        return buscarFilaInventarioPorVenta(prenda.nombre, prenda.talla, prenda.color);
    }

    function recibirPrendaApartadoEnInventario(prenda) {
        prenda = prenda || {};
        var qty = parseInt(prenda.cantidad, 10) > 0 ? parseInt(prenda.cantidad, 10) : 1;
        var f = buscarFilaInventarioApartado(prenda);
        if (!f || !f.filaSheet) {
            return Promise.resolve({
                ok: false,
                error: 'No hay fila en inventario. Vincula el artículo (botón Inventario) o créalo en Inventario.'
            });
        }
        var nuevo = (f.stock || 0) + qty;
        return actualizarStockFila(f.filaSheet, nuevo).then(function (res) {
            if (!res || res.ok === false) {
                return { ok: false, error: (res && res.error) || 'No se pudo subir stock.' };
            }
            return {
                ok: true,
                fila: f,
                inventarioId: idFilaInventario(f),
                filaSheet: f.filaSheet,
                stock: nuevo
            };
        });
    }

    function entregarPrendaApartadoInventario(prenda) {
        prenda = prenda || {};
        var qty = parseInt(prenda.cantidad, 10) > 0 ? parseInt(prenda.cantidad, 10) : 1;
        var f = buscarFilaInventarioApartado(prenda);
        if (!f || !f.filaSheet) {
            return Promise.resolve({ ok: false, error: 'No se encontró la fila en inventario.' });
        }
        if ((f.stock || 0) < qty) {
            return Promise.resolve({
                ok: false,
                error: 'Stock insuficiente (' + (f.stock || 0) + '). Revisa inventario o vincula la prenda correcta.'
            });
        }
        var nuevo = Math.max(0, (f.stock || 0) - qty);
        return actualizarStockFila(f.filaSheet, nuevo).then(function (res) {
            if (!res || res.ok === false) {
                return { ok: false, error: (res && res.error) || 'No se pudo bajar stock.' };
            }
            return { ok: true, fila: f, stock: nuevo };
        });
    }

    function claveStockApartado(p) {
        if (!p) return '';
        if (String(p.inventarioId || '').trim()) return 'id:' + String(p.inventarioId).trim();
        var fs = parseInt(p.filaSheet, 10) || 0;
        return fs ? 'fs:' + fs : '';
    }

    function qtyYaDescontadaApartado(p) {
        if (!p || !claveStockApartado(p)) return 0;
        var q = parseInt(p.cantidad, 10) > 0 ? parseInt(p.cantidad, 10) : 1;
        if (p.stockDescontado) {
            var sc = parseInt(p.stockCantidad, 10);
            return sc > 0 ? sc : q;
        }
        if (p.entregada) return q;
        return 0;
    }

    /** Baja o devuelve stock al guardar, editar o borrar un apartado. */
    function aplicarStockApartado(antes, despues) {
        var oldQty = {};
        var newQty = {};
        function sumar(map, k, n) {
            if (!k || !n) return;
            map[k] = (map[k] || 0) + n;
        }
        (antes || []).forEach(function (p) {
            sumar(oldQty, claveStockApartado(p), qtyYaDescontadaApartado(p));
        });
        (despues || []).forEach(function (p) {
            var q = parseInt(p.cantidad, 10) > 0 ? parseInt(p.cantidad, 10) : 1;
            sumar(newQty, claveStockApartado(p), q);
        });
        var keys = {};
        Object.keys(oldQty).forEach(function (k) { keys[k] = true; });
        Object.keys(newQty).forEach(function (k) { keys[k] = true; });
        var cambios = [];
        var omitidos = {};
        var error = '';
        Object.keys(keys).forEach(function (k) {
            if (error) return;
            var deltaInv = (oldQty[k] || 0) - (newQty[k] || 0);
            if (!deltaInv) return;
            var sample = null;
            (despues || []).concat(antes || []).some(function (p) {
                if (claveStockApartado(p) === k) {
                    sample = p;
                    return true;
                }
                return false;
            });
            var f = buscarFilaInventarioApartado(sample);
            if (!f || !f.filaSheet) {
                omitidos[k] = true;
                return;
            }
            if (deltaInv < 0 && (f.stock || 0) < -deltaInv) {
                if ((f.stock || 0) <= 0 && (f.earlyAccess || f.soloComprasEarly)) {
                    omitidos[k] = true;
                    return;
                }
                error = 'Stock insuficiente de ' + (f.nombre || 'artículo') +
                    ' (hay ' + (f.stock || 0) + ', se necesitan ' + (-deltaInv) + ').';
                return;
            }
            cambios.push({ fila: f, delta: deltaInv });
        });
        if (error) return Promise.resolve({ ok: false, error: error });
        var chain = Promise.resolve();
        cambios.forEach(function (c) {
            chain = chain.then(function () {
                return actualizarStockFila(c.fila.filaSheet, null, {
                    delta: c.delta,
                    fila: c.fila,
                    inventarioDbId: c.fila.inventarioDbId,
                    tipoMovimiento: 'apartado',
                    referencia: 'apartado',
                    silent: true
                }).then(function (res) {
                    if (!res || res.ok === false) {
                        throw new Error((res && res.error) || 'No se pudo actualizar el stock.');
                    }
                });
            });
        });
        return chain.then(function () {
            var prendas = (despues || []).map(function (p) {
                var copy = Object.assign({}, p);
                var ck = claveStockApartado(copy);
                if (ck && !omitidos[ck]) {
                    copy.stockDescontado = true;
                    copy.stockCantidad = parseInt(copy.cantidad, 10) > 0 ? parseInt(copy.cantidad, 10) : 1;
                    copy.generico = false;
                } else {
                    copy.stockDescontado = false;
                    copy.stockCantidad = 0;
                    copy.generico = true;
                }
                return copy;
            });
            return { ok: true, prendas: prendas };
        }).catch(function (e) {
            return { ok: false, error: (e && e.message) || String(e) };
        });
    }

    var KEY_PEDIDOS_MAYOREO = 'obebe_mayoreo_pedidos_v1';

    function leerPedidosMayoreoLocal() {
        try {
            var raw = localStorage.getItem(KEY_PEDIDOS_MAYOREO);
            var arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (e) {
            return [];
        }
    }

    function guardarPedidosMayoreoLocal(arr) {
        try {
            localStorage.setItem(KEY_PEDIDOS_MAYOREO, JSON.stringify(arr || []));
        } catch (e) { /* ignore */ }
    }

    function marcarStockObebePedidoMayoreo(pedidoId, aplicado) {
        var todos = leerPedidosMayoreoLocal();
        var idx = todos.findIndex(function (p) { return p.id === pedidoId; });
        if (idx < 0) return;
        todos[idx].stockInventarioObebeAplicado = !!aplicado;
        todos[idx].stockInventarioObebeAplicadoEn = aplicado ? Date.now() : null;
        if (aplicado) {
            (todos[idx].items || []).forEach(function (it) {
                if (it.disponibilidad === 'si') it.stockObebeAplicado = true;
            });
        } else {
            (todos[idx].items || []).forEach(function (it) {
                it.stockObebeAplicado = false;
            });
        }
        guardarPedidosMayoreoLocal(todos);
    }

    function marcarStockObebeItemsPedidoMayoreo(pedidoId, itemsMarcados) {
        if (!itemsMarcados || !itemsMarcados.length) return;
        var ids = {};
        itemsMarcados.forEach(function (it) {
            if (it && it.itemId) ids[it.itemId] = true;
        });
        var todos = leerPedidosMayoreoLocal();
        var idx = todos.findIndex(function (p) { return p.id === pedidoId; });
        if (idx < 0) return;
        (todos[idx].items || []).forEach(function (it) {
            if (ids[it.itemId]) it.stockObebeAplicado = true;
        });
        guardarPedidosMayoreoLocal(todos);
    }

    function resolverFilaInventarioDesdeItemPedido(it) {
        it = it || {};
        if (it.inventarioId) {
            var porId = estado.filas.find(function (f) {
                return idFilaInventario(f) === it.inventarioId;
            });
            if (porId) return porId;
        }
        if (it.ref) {
            var ref = parseInt(it.ref, 10);
            var candidatos = estado.filas.filter(function (f) { return refDeFilaInventario(f) === ref; });
            if (candidatos.length >= 1) {
                candidatos.sort(function (a, b) {
                    return filaSheetInventario(a) - filaSheetInventario(b);
                });
            }
            if (candidatos.length === 1) return candidatos[0];
            if (candidatos.length > 1) {
                var nt = norm(it.talla);
                var nc = norm(it.color);
                var exact = candidatos.find(function (f) {
                    return (!nt || norm(f.talla) === nt) && (!nc || norm(f.color) === nc);
                });
                if (exact) return exact;
                return candidatos[0];
            }
            if (!candidatos.length && global.ObebeComprasStore && ObebeComprasStore.getAll) {
                var idxRef = idxInventario().imagen != null ? idxInventario().imagen : 0;
                var comprasHit = ObebeComprasStore.getAll().find(function (c) {
                    if (c.enTienda) return false;
                    var r = parseInt(c.celdas && c.celdas[idxRef], 10);
                    return r === ref;
                });
                if (comprasHit && comprasHit.celdas) {
                    var stub = filaInventarioDesdeComprasCeldas(comprasHit.celdas);
                    if (stub) return stub;
                }
            }
        }
        return buscarFilaInventarioPorVenta(it.nombre, it.talla, it.color);
    }

    function calcularUpdatesStockPedidoMayoreo(pedido, signo) {
        signo = signo < 0 ? -1 : 1;
        var porFila = {};
        var filas = {};
        var vistosRef = {};
        (pedido.items || []).forEach(function (it) {
            if (it.disponibilidad !== 'si') return;
            var ref = parseInt(it.ref, 10);
            if (!isNaN(ref) && ref > 0) {
                var rk = 'ref:' + ref;
                if (vistosRef[rk]) return;
                vistosRef[rk] = true;
            }
            var qty = it.cantidad || 1;
            var f = resolverFilaInventarioDesdeItemPedido(it);
            var row = filaSheetInventario(f);
            if (!f || !row) return;
            if (porFila[row] == null) porFila[row] = 0;
            porFila[row] += signo * qty;
            filas[row] = f;
        });
        return Object.keys(porFila).map(function (k) {
            var f = filas[k];
            return {
                row: parseInt(k, 10),
                delta: porFila[k],
                inventarioDbId: parseInt(f && f.inventarioDbId, 10) || 0
            };
        });
    }

    function aplicarUpdatesStockSecuencial(updates, opts) {
        opts = opts || {};
        if (!updates.length) return Promise.resolve({ ok: true, count: 0 });
        var i = 0;
        function next() {
            if (i >= updates.length) {
                return Promise.resolve({ ok: true, count: updates.length });
            }
            var u = updates[i++];
            var callOpts = Object.assign({}, opts, {
                inventarioDbId: u.inventarioDbId,
                tipoMovimiento: opts.tipoMovimiento || 'mayoreo'
            });
            if (u.delta != null) {
                callOpts.delta = u.delta;
                return actualizarStockFila(u.row, null, callOpts).then(next);
            }
            return actualizarStockFila(u.row, u.stock, callOpts).then(next);
        }
        return next();
    }

    function descontarStockPedidoMayoreo(pedido, opts) {
        opts = opts || {};
        if (!pedido || !pedido.id) {
            return Promise.resolve({ ok: false, error: 'Pedido inválido.' });
        }
        if (pedido.estado !== 'revisado') {
            return Promise.resolve({ ok: false, error: 'El pedido no está confirmado.' });
        }
        var incremental = !!(opts.soloItemsNuevos && pedido.stockInventarioObebeAplicado);
        if (pedido.stockInventarioObebeAplicado && !incremental) {
            return Promise.resolve({ ok: true, omitido: true });
        }
        var base = pedido;
        if (incremental) {
            var siItems = (pedido.items || []).filter(function (it) { return it.disponibilidad === 'si'; });
            var algunoMarcado = siItems.some(function (it) { return it.stockObebeAplicado; });
            if (siItems.length && !algunoMarcado) {
                marcarStockObebePedidoMayoreo(pedido.id, true);
                siItems.forEach(function (it) { it.stockObebeAplicado = true; });
            }
            base = Object.assign({}, pedido, {
                items: (pedido.items || []).filter(function (it) {
                    return it.disponibilidad === 'si' && !it.stockObebeAplicado;
                })
            });
            if (!base.items.length) {
                return Promise.resolve({ ok: true, omitido: true });
            }
        }
        var updates = calcularUpdatesStockPedidoMayoreo(base, -1);
        if (!updates.length) {
            return Promise.resolve({ ok: true, omitido: true });
        }
        return aplicarUpdatesStockSecuencial(updates, opts).then(function (res) {
            if (incremental) {
                marcarStockObebeItemsPedidoMayoreo(pedido.id, base.items);
            } else {
                marcarStockObebePedidoMayoreo(pedido.id, true);
            }
            sincronizarHistoricoInventario(estado.filas);
            return Object.assign({ ok: true }, res, { unidades: updates.length });
        });
    }

    function revertirStockPedidoMayoreo(pedido, opts) {
        if (!pedido || !pedido.id || !pedido.stockInventarioObebeAplicado) {
            return Promise.resolve({ ok: true, omitido: true });
        }
        var updates = calcularUpdatesStockPedidoMayoreo(pedido, 1);
        return aplicarUpdatesStockSecuencial(updates, opts).then(function (res) {
            marcarStockObebePedidoMayoreo(pedido.id, false);
            sincronizarHistoricoInventario(estado.filas);
            return Object.assign({ ok: true }, res);
        });
    }

    /** Devuelve stock Obebe de líneas quitadas del pedido (marcadas Sí hay y ya descontadas). */
    function revertirStockItemsPedidoMayoreo(items, opts) {
        opts = opts || {};
        if (!items || !items.length) {
            return Promise.resolve({ ok: true, omitido: true, count: 0 });
        }
        var lineas = (items || []).filter(function (it) {
            return it && it.disponibilidad === 'si';
        });
        if (!lineas.length) {
            return Promise.resolve({ ok: true, omitido: true, count: 0 });
        }
        var updates = calcularUpdatesStockPedidoMayoreo({ items: lineas }, 1);
        if (!updates.length) {
            return Promise.resolve({ ok: true, omitido: true, count: 0 });
        }
        return aplicarUpdatesStockSecuencial(updates, opts).then(function (res) {
            sincronizarHistoricoInventario(estado.filas);
            return Object.assign({ ok: true, count: updates.length }, res);
        });
    }

    function restaurarComprasDesdeFilaInventario(f) {
        if (!f || !global.ObebeComprasStore) return false;
        var col = idxInventario().imagen != null ? idxInventario().imagen : 0;
        var ref = f.ref || parseInt(f.celdas && f.celdas[col], 10);
        if (!ref || isNaN(ref)) return false;
        var celdas = (f.celdas && f.celdas.length) ? f.celdas.slice() : [];
        if (!celdas.length) return false;
        var todas = ObebeComprasStore.getAll();
        var dirty = false;
        var hit = false;
        todas.forEach(function (c) {
            var r = parseInt(c.celdas && c.celdas[col], 10);
            if (r !== ref) return;
            hit = true;
            c.earlyAccess = false;
            c.earlyAccessEn = null;
            c.earlyAccessSuspendidoPorPedido = true;
            c.mayoreoPublicarPendiente = false;
            c.mayoreoPublicarPendienteEn = null;
            c.enTienda = false;
            dirty = true;
        });
        if (!hit) {
            todas.push({
                id: 'com-rest-' + ref + '-' + Date.now().toString(36),
                celdas: celdas,
                earlyAccessSuspendidoPorPedido: true,
                mayoreoPublicarPendiente: false,
                enTienda: false
            });
            dirty = true;
        }
        if (dirty) ObebeComprasStore.reemplazar(todas);
        return dirty;
    }

    /** Filas duplicadas por ref en apartado mayoreo (p. ej. 321 doble por error de sync). */
    function repararInventarioObebeApartadosPedidoMayoreo() {
        var ped = global.ObebeMayoreoPedidosStore;
        if (!ped || !ped.refsApartadasMayoreo) {
            return Promise.resolve({ ok: true, omitido: true });
        }
        var refs = {};
        ped.refsApartadasMayoreo().forEach(function (r) {
            if (r > 0) refs[String(r)] = true;
        });
        var col = idxInventario().imagen != null ? idxInventario().imagen : 0;
        var porRef = {};
        (estado.filas || []).forEach(function (f) {
            var ref = refDeFilaInventario(f);
            if (!ref || isNaN(ref) || !refs[String(ref)]) return;
            var k = String(ref);
            porRef[k] = porRef[k] || [];
            porRef[k].push(f);
        });
        var duplicadas = [];
        Object.keys(porRef).forEach(function (k) {
            var list = porRef[k];
            if (list.length <= 1) return;
            list.sort(function (a, b) {
                return (a.filaSheet || 0) - (b.filaSheet || 0);
            });
            var i;
            for (i = 1; i < list.length; i++) duplicadas.push(list[i]);
        });
        if (!duplicadas.length) {
            return Promise.resolve({ ok: true, borradas: 0 });
        }
        var sheetRows = duplicadas
            .map(idInventarioParaBorrado)
            .filter(function (n) { return n > 0; });
        var quitarIds = {};
        duplicadas.forEach(function (f) {
            var ref = f.ref || parseInt(f.celdas && f.celdas[col], 10);
            var row = f.filaSheet || idFilaInventario(f);
            quitarIds[row + '::' + ref] = true;
        });
        estado.filas = (estado.filas || []).filter(function (f) {
            var ref = f.ref || parseInt(f.celdas && f.celdas[col], 10);
            var row = f.filaSheet || idFilaInventario(f);
            if (!ref || !quitarIds[row + '::' + ref]) return true;
            return false;
        });
        sincronizarHistoricoInventario(estado.filas);
        if (!sheetRows.length || !global.ObebeAdminBackend || !ObebeAdminBackend.callAdminApi) {
            return Promise.resolve({ ok: true, borradas: 0, local: duplicadas.length });
        }
        return ObebeAdminBackend.callAdminApi('deleteRows', { filas: sheetRows })
            .then(function (res) {
                if (res && res.ok === false) {
                    throw new Error(res.error || 'No se pudo borrar fila duplicada');
                }
                return cargarInventario(true).then(function () {
                    return { ok: true, borradas: sheetRows.length };
                });
            })
            .catch(function (err) {
                console.warn('[admin-data] reparar duplicados inventario mayoreo', err);
                return { ok: false, error: (err && err.message) || String(err) };
            });
    }

    function aplicarStockPendientePedidosMayoreo() {
        var todos = leerPedidosMayoreoLocal();
        /* Solo reintenta el descuento si la venta ya se confirmó y el stock no alcanzó a bajarse. */
        var pend = todos.filter(function (p) {
            return p.ventaRetailRegistradaEn && !p.stockInventarioObebeAplicado;
        });
        var aplicados = 0;
        var chain = Promise.resolve();
        pend.forEach(function (p) {
            chain = chain.then(function () {
                return descontarStockPedidoMayoreo(p, { silent: true }).then(function (r) {
                    if (r && r.ok && !r.omitido) aplicados += 1;
                });
            });
        });
        return chain.then(function () {
            return { ok: true, aplicados: aplicados, pendientes: pend.length };
        });
    }

    function mapaRefsSiHayMayoreoActivos() {
        var refs = {};
        leerPedidosMayoreoLocal().forEach(function (p) {
            if (!p || p.estado === 'cancelado' || p.estado === 'combinado') return;
            if (p.ventaRetailRegistradaEn) return;
            (p.items || []).forEach(function (it) {
                if (it.disponibilidad !== 'si') return;
                var r = parseInt(it.ref, 10);
                if (!isNaN(r) && r > 0) refs[String(r)] = true;
            });
        });
        return refs;
    }

    /** El stock ya no se pone en 0 al responder Sí hay: se descuenta al confirmar la venta. */
    function asegurarStockCeroRefsSiHayMayoreo() {
        return Promise.resolve({ ok: true, omitido: true, corregidos: 0 });
    }

    var KEY_ELIMINAR_APARTADOS_SIN_HIST = 'obebe_inv_eliminar_apartados_vendidos_20261201a';

    /**
     * Borra del inventario filas con AA/AB Apartado (ya vendidas) y las quita del histórico
     * para que no se dupliquen. No registra venta ni movimiento.
     */
    function eliminarFilasApartadoInventarioSinHistorico(opts) {
        /* Limpieza de una sola vez (dic 2026). La marca vive por navegador: en un equipo nuevo
           volvía a correr y borraba artículos apartados nuevos. Solo corre si se pide explícito. */
        if (!opts || !opts.forzar) {
            try { localStorage.setItem(KEY_ELIMINAR_APARTADOS_SIN_HIST, String(Date.now())); } catch (eK) { /* */ }
            return Promise.resolve({ ok: true, omitido: true });
        }
        var apartados = (estado.filas || []).filter(function (f) {
            if (!f) return false;
            if (f.apartado) return true;
            var aa = String((f.celdas && f.celdas[26]) || '').trim().toLowerCase();
            var ab = String((f.celdas && f.celdas[27]) || '').trim().toLowerCase();
            if (aa === 'apartado') return true;
            if (/^\d+$/.test(ab) && parseInt(ab, 10) > 0) return true;
            return ab === 'si' || ab === 'sí' || ab === 'true' || ab === 'x' || ab === 'apartado';
        });
        if (!apartados.length) {
            try { localStorage.setItem(KEY_ELIMINAR_APARTADOS_SIN_HIST, String(Date.now())); } catch (e1) { /* */ }
            return Promise.resolve({ ok: true, borradas: 0 });
        }
        var sheetRows = apartados
            .map(idInventarioParaBorrado)
            .filter(function (n) { return n > 0; });
        sheetRows = sheetRows.filter(function (v, i, a) { return a.indexOf(v) === i; });
        var idsQuitar = Object.create(null);
        apartados.forEach(function (f) {
            var id = idInventarioParaBorrado(f);
            if (id > 0) idsQuitar[String(id)] = true;
            var row = f.filaSheet || 0;
            if (row > 0) idsQuitar['row:' + row] = true;
        });
        purgarHistoricoPorFilas(apartados);
        estado.filas = (estado.filas || []).filter(function (f) {
            var id = idInventarioParaBorrado(f);
            if (id > 0 && idsQuitar[String(id)]) return false;
            var row = f.filaSheet || 0;
            if (row > 0 && idsQuitar['row:' + row]) return false;
            return true;
        });
        try { localStorage.setItem(KEY_ELIMINAR_APARTADOS_SIN_HIST, String(Date.now())); } catch (e2) { /* */ }
        if (!sheetRows.length || !global.ObebeAdminBackend || !ObebeAdminBackend.callAdminApi) {
            return Promise.resolve({ ok: true, borradas: 0, local: apartados.length });
        }
        return ObebeAdminBackend.callAdminApi('deleteRows', { filas: sheetRows })
            .then(function (res) {
                if (res && res.ok === false) {
                    throw new Error(res.error || 'No se pudieron borrar apartados');
                }
                return cargarInventario(true).then(function () {
                    purgarHistoricoPorFilas(apartados);
                    return { ok: true, borradas: sheetRows.length };
                });
            })
            .catch(function (err) {
                console.warn('[admin-data] eliminar apartados sin historico', err);
                return { ok: false, error: (err && err.message) || String(err) };
            });
    }

    function sincronizarInventarioConPedidosMayoreo(opts) {
        opts = opts || {};
        return eliminarFilasApartadoInventarioSinHistorico()
            .then(function () { return repararInventarioObebeApartadosPedidoMayoreo(); })
            .then(function () { return aplicarStockPendientePedidosMayoreo(); })
            .then(function () { return asegurarStockCeroRefsSiHayMayoreo(opts); })
            .then(function (r) {
                if (global.ObebeComprasStore && ObebeComprasStore.getAll &&
                    global.ObebeMayoreoPedidosStore && ObebeMayoreoPedidosStore.sincronizarFilasComprasConPedidos) {
                    var compras = ObebeComprasStore.getAll();
                    if (compras.length) {
                        var sync = ObebeMayoreoPedidosStore.sincronizarFilasComprasConPedidos(compras);
                        if (sync && sync.dirty) ObebeComprasStore.reemplazar(compras);
                    }
                }
                return r || { ok: true };
            });
    }

    function itemPedidoNecesitaInventarioObebe(it) {
        if (!it || it.disponibilidad !== 'si') return false;
        var f = resolverFilaInventarioDesdeItemPedido(it);
        if (f && (f.filaSheet > 0 || f.inventarioDbId > 0)) return false;
        var ref = parseInt(it.ref, 10);
        return !isNaN(ref) && ref > 0;
    }

    function celdasInventarioDesdeFilaCompras(celdasSrc) {
        var celdas = (celdasSrc || []).slice();
        var i;
        for (i = celdas.length; i < 29; i++) celdas.push('');
        var foto = String(celdas[9] || '');
        if (foto.indexOf('compras/') === 0) celdas[9] = '';
        return celdas;
    }

    function importarFilasInventarioCompras(payload) {
        if (!payload.length) return Promise.resolve({ ok: true });
        if (!global.ObebeAdminBackend || !ObebeAdminBackend.callAdminApi) {
            return Promise.resolve({ ok: false, error: 'Backend no disponible para subir al inventario.' });
        }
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
            return { ok: true };
        });
    }

    /**
     * Publicar en inventario Obebe filas Compras sin apartado mayoreo (sin AA).
     * No se usa al confirmar venta en pedidos mayoreo.
     */
    function asegurarInventarioPedidoMayoreoSiHay(pedido) {
        pedido = pedido || {};
        var items = (pedido.items || []).filter(itemPedidoNecesitaInventarioObebe);
        if (!items.length) return Promise.resolve({ ok: true, publicados: 0 });
        var Store = global.ObebeComprasStore;
        if (!Store || !Store.getAll) {
            return Promise.resolve({ ok: true, publicados: 0, omitido: true });
        }
        var Pedidos = global.ObebeMayoreoPedidosStore;
        var idxRef = idxInventario().imagen != null ? idxInventario().imagen : 0;
        var refsNec = {};
        items.forEach(function (it) {
            var r = parseInt(it.ref, 10);
            if (!isNaN(r) && r > 0) refsNec[String(r)] = true;
        });
        var todas = Store.getAll();
        var idsTomar = {};
        var payload = [];
        var refsPub = [];
        todas.forEach(function (f) {
            if (f.enTienda) return;
            var r = parseInt(f.celdas && f.celdas[idxRef], 10);
            if (isNaN(r) || !refsNec[String(r)]) return;
            if (f.earlyAccessSuspendidoPorPedido || f.mayoreoPublicarPendiente) return;
            if (Pedidos && Pedidos.refApartadaEnMayoreo && Pedidos.refApartadaEnMayoreo(r)) return;
            if (!f.mayoreoPublicarPendiente && !f.earlyAccess && !f.earlyAccessSuspendidoPorPedido) {
                var ya = estado.filas.some(function (inv) {
                    return inv.ref === r && inv.filaSheet > 0;
                });
                if (ya) return;
            }
            idsTomar[f.id] = true;
            refsPub.push(r);
            payload.push({ celdas: celdasInventarioDesdeFilaCompras(f.celdas) });
        });
        if (!payload.length) {
            return Promise.resolve({ ok: true, publicados: 0 });
        }
        return importarFilasInventarioCompras(payload).then(function () {
            var rest = todas.filter(function (f) { return !idsTomar[f.id]; });
            Store.reemplazar(rest);
            if (global.ObebeComprasEarlyStore && refsPub.length) {
                ObebeComprasEarlyStore.quitarRefs(refsPub);
            }
            if (typeof document !== 'undefined') {
                try {
                    document.dispatchEvent(new CustomEvent('obebe-compras-a-inventario'));
                } catch (e) { /* ignore */ }
            }
            return cargarInventario(true).then(function () {
                return { ok: true, publicados: payload.length };
            });
        }).catch(function (err) {
            return { ok: false, error: (err && err.message) || 'No se pudo publicar en inventario Obebe.' };
        });
    }

    function ventasLineasDesdePedidoMayoreo(pedido, opts) {
        pedido = pedido || {};
        opts = opts || {};
        var items = (pedido.items || []).filter(function (it) { return it.disponibilidad === 'si'; });
        if (!items.length) {
            return { ok: false, error: 'No hay artículos marcados como Sí hay.', lineas: [], ventasLocal: [] };
        }
        var fechaRaw = String(opts.fechaRaw || '').trim() || fechaTextoHoyVentas();
        var metaBase = {
            fechaRaw: fechaRaw,
            cliente: String(pedido.clienteNombre || pedido.clienteKey || 'Mayoreo').trim(),
            vendedor: 'Mayoreo',
            cuenta: 'Mayoreo'
        };
        var lineas = [];
        var ventasLocal = [];
        items.forEach(function (it) {
            var f = resolverFilaInventarioDesdeItemPedido(it);
            var fila = f || {
                nombre: it.nombre || '',
                tipo: it.tipo || '',
                talla: it.talla || '',
                color: it.color || '',
                segmento: it.segmento || 'Hombre',
                precio: it.precioCliente || 0
            };
            var precioU = it.precioCliente != null ? it.precioCliente : (fila.precio || 0);
            var meta = Object.assign({}, metaBase, { precio: precioU });
            var qty = it.cantidad || 1;
            for (var i = 0; i < qty; i++) {
                lineas.push(lineaVentaDesdeFila(fila, meta));
                ventasLocal.push(ventaObjetoDesdeFila(fila, meta));
            }
        });
        return { ok: true, lineas: lineas, ventasLocal: ventasLocal };
    }

    function registrarVentasDesdePedidoMayoreo(pedido, opts) {
        if (!pedido || pedido.estado !== 'revisado') {
            return Promise.resolve({ ok: false, error: 'El pedido debe tener respuesta enviada al cliente.' });
        }
        if (pedido.ventaRetailRegistradaEn) {
            return Promise.resolve({ ok: false, error: 'La venta de este pedido ya fue registrada.' });
        }
        var pack = ventasLineasDesdePedidoMayoreo(pedido, opts);
        if (!pack.ok) return Promise.resolve(pack);
        var camposList = (pack.ventasLocal || []).map(function (v) {
            return ventaCamposDesdeObj(v);
        });
        var chain = Promise.resolve({ n: 0, ids: [] });
        camposList.forEach(function (campos) {
            chain = chain.then(function (acc) {
                return crearVentaLineaManual(campos, { ajustarStock: false }).then(function (res) {
                    if (!res || res.ok === false) {
                        throw new Error((res && res.error) || 'No se pudo registrar una línea de venta.');
                    }
                    var idV = res.venta ? parseInt(res.venta.filaSheet, 10) : 0;
                    var ids = acc.ids.slice();
                    if (idV) ids.push(idV);
                    return { n: acc.n + 1, ids: ids };
                });
            });
        });
        return chain.then(function (acc) {
            return sincronizarVentasParaEdicion().then(function () {
                return {
                    ok: true,
                    ventaIds: acc.ids,
                    lineas: acc.n,
                    soloLocal: escrituraLocalHabilitada()
                };
            });
        });
    }

    /**
     * Quita de Ventas las líneas que registró "Venta confirmada" de un pedido de mayoreo.
     * Usa los ids guardados en el pedido; si es un pedido viejo, las busca por cliente, fecha y artículo.
     * No toca el stock: el stock del pedido se devuelve aparte.
     */
    function eliminarVentasDePedidoMayoreo(pedido) {
        pedido = pedido || {};
        if (!pedido.ventaRetailRegistradaEn) return Promise.resolve({ ok: true, eliminadas: 0 });
        function normTxt(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
        return sincronizarVentasParaEdicion().catch(function () { return null; }).then(function () {
            var ventas = estado.ventas || [];
            var ids = [];
            var guardados = (pedido.ventaIds || []).map(function (x) { return parseInt(x, 10); })
                .filter(function (x) { return !!x; });
            if (guardados.length) {
                guardados.forEach(function (id) {
                    if (ventas.some(function (v) { return v.filaSheet === id; })) ids.push(id);
                });
            } else {
                var fechaIso = parseFechaVenta(pedido.ventaFechaRaw || '') ||
                    fechaLocalIso(new Date(Number(pedido.ventaRetailRegistradaEn)));
                var cliente = normTxt(pedido.clienteNombre || pedido.clienteKey || 'Mayoreo');
                var usados = {};
                (pedido.items || []).filter(function (it) { return it.disponibilidad === 'si'; })
                    .forEach(function (it) {
                        var qty = it.cantidad || 1;
                        var precio = it.precioCliente != null ? Number(it.precioCliente) : null;
                        for (var i = 0; i < qty; i++) {
                            var hit = ventas.find(function (v) {
                                if (usados[v.filaSheet]) return false;
                                if (normTxt(v.vendedor) !== 'mayoreo' && normTxt(v.cuenta) !== 'mayoreo') return false;
                                if (normTxt(v.cliente) !== cliente) return false;
                                if (v.fechaIso !== fechaIso) return false;
                                if (normTxt(v.nombre) !== normTxt(it.nombre)) return false;
                                if (normTxt(v.talla) !== normTxt(it.talla)) return false;
                                if (normTxt(v.color) !== normTxt(it.color)) return false;
                                if (precio != null && Math.abs((Number(v.precio) || 0) - precio) > 0.5) return false;
                                return true;
                            });
                            if (hit) {
                                usados[hit.filaSheet] = true;
                                ids.push(hit.filaSheet);
                            }
                        }
                    });
            }
            var chain = Promise.resolve(0);
            ids.forEach(function (id) {
                chain = chain.then(function (n) {
                    return eliminarVentaLinea(id, { ajustarStock: false }).then(function (r) {
                        return (r && r.ok === false) ? n : n + 1;
                    });
                });
            });
            return chain.then(function (n) { return { ok: true, eliminadas: n, esperadas: ids.length }; });
        });
    }
    function gastoObjetoDesdeCampos(campos, id) {
        campos = campos || {};
        var fechaRaw = String(campos.fechaRaw || '').trim() || fechaTextoHoyVentas();
        var cantidad = Math.abs(parseNum(campos.cantidad));
        return {
            id: id || 0,
            fechaIso: parseFechaVenta(fechaRaw) || fechaLocalIso(new Date()),
            fechaRaw: fechaRaw,
            concepto: String(campos.concepto || '').trim(),
            cantidad: cantidad,
            pagadoPor: String(campos.pagadoPor || campos.pagado_por || '').trim()
        };
    }

    function gastoCamposDesdeObj(g) {
        g = g || {};
        return {
            fechaRaw: g.fechaRaw || '',
            concepto: g.concepto || '',
            cantidad: g.cantidad != null ? g.cantidad : 0,
            pagadoPor: g.pagadoPor || ''
        };
    }

    function leerGastosLocalStorage() {
        try {
            var raw = localStorage.getItem(GASTOS_LOCAL_KEY);
            var arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (e) {
            return [];
        }
    }

    function guardarGastosLocalStorage(arr) {
        try {
            localStorage.setItem(GASTOS_LOCAL_KEY, JSON.stringify(arr || []));
        } catch (e) { /* ignore */ }
    }

    function generarGastoLocalId(gastos) {
        var min = 0;
        (gastos || []).forEach(function (g) {
            var id = parseInt(g.id, 10);
            if (!isNaN(id) && id < min) min = id;
        });
        return min - 1;
    }

    function calcularResumenGastos(gastos) {
        var rv = {
            hoy: 0,
            semana: 0,
            mes: 0,
            totalRegistros: (gastos || []).length
        };
        (gastos || []).forEach(function (g) {
            var m = Math.abs(Number(g.cantidad) || 0);
            if (enPeriodo(g.fechaIso, 'hoy')) rv.hoy += m;
            if (enPeriodo(g.fechaIso, 'semana')) rv.semana += m;
            if (enPeriodo(g.fechaIso, 'mes')) rv.mes += m;
        });
        return rv;
    }

    function filtrarGastos(gastos, q) {
        q = norm(q);
        if (!q) return gastos || [];
        return (gastos || []).filter(function (g) {
            return norm(g.concepto).indexOf(q) >= 0 ||
                norm(g.pagadoPor).indexOf(q) >= 0 ||
                norm(g.fechaRaw).indexOf(q) >= 0;
        });
    }

    function guardarCacheGastosLocal() {
        try {
            localStorage.setItem(CACHE_GASTOS_KEY, JSON.stringify({
                t: Date.now(),
                gastos: estado.gastos
            }));
        } catch (e) { /* ignore */ }
    }

    function cargarGastosDesdeSupabase() {
        return apiAdminScript('getGastos', {}).then(function (res) {
            if (!res || res.ok === false) {
                throw new Error((res && res.error) || 'Error al leer gastos');
            }
            estado.gastos = res.gastos || [];
            estado.gastosCargadoEn = Date.now();
            guardarCacheGastosLocal();
            return { gastos: estado.gastos, resumen: calcularResumenGastos(estado.gastos) };
        });
    }

    function cargarGastos(forzar) {
        if (usarSupabase() && supabaseListo()) {
            return cargarGastosDesdeSupabase();
        }
        estado.gastos = leerGastosLocalStorage();
        estado.gastosCargadoEn = Date.now();
        return Promise.resolve({
            gastos: estado.gastos,
            resumen: calcularResumenGastos(estado.gastos)
        });
    }

    function migrarVentasNegativasLocalAGastos() {
        var neg = (estado.ventas || []).filter(function (v) {
            return (Number(v.precio) || 0) < 0;
        });
        if (!neg.length) return { migrados: 0, eliminados: 0 };
        var gastos = leerGastosLocalStorage();
        neg.forEach(function (v) {
            gastos.unshift(gastoObjetoDesdeCampos({
                fechaRaw: v.fechaRaw,
                concepto: v.nombre || v.tipo || 'Gasto operativo',
                cantidad: Math.abs(Number(v.precio) || 0),
                pagadoPor: v.cuenta || v.vendedor || v.cliente || '—'
            }, generarGastoLocalId(gastos)));
        });
        guardarGastosLocalStorage(gastos);
        estado.gastos = gastos;
        estado.ventas = estado.ventas.filter(function (v) { return (Number(v.precio) || 0) >= 0; });
        estado.ventasCargadoEn = Date.now();
        guardarCacheVentasLocal();
        return { migrados: neg.length, eliminados: neg.length };
    }

    function limpiarVentasNegativasEnVentas() {
        var ya;
        try {
            ya = localStorage.getItem(LIMPIEZA_VENTAS_NEG_KEY);
        } catch (e) { ya = null; }
        var tieneNeg = (estado.ventas || []).some(function (v) { return (Number(v.precio) || 0) < 0; });
        if (ya && !tieneNeg) {
            return Promise.resolve({ ok: true, omitido: true, migrados: 0, eliminados: 0 });
        }
        if (usarSupabase() && supabaseListo()) {
            return apiAdminScript('limpiarVentasNegativasMigrarGastos', {}).then(function (res) {
                if (!res || res.ok === false) {
                    throw new Error((res && res.error) || 'No se pudo limpiar ventas negativas');
                }
                try {
                    localStorage.setItem(LIMPIEZA_VENTAS_NEG_KEY, String(Date.now()));
                } catch (e) { /* ignore */ }
                return cargarVentasDesdeSupabase().then(function () {
                    return cargarGastos(true).then(function () {
                        return res;
                    });
                });
            }).catch(function (err) {
                if (esErrorAccionVentaAntigua(err)) {
                    var localFb = migrarVentasNegativasLocalAGastos();
                    try {
                        localStorage.setItem(LIMPIEZA_VENTAS_NEG_KEY, String(Date.now()));
                    } catch (e) { /* ignore */ }
                    return Promise.resolve({
                        ok: true,
                        fallback: true,
                        migrados: localFb.migrados,
                        eliminados: localFb.eliminados
                    });
                }
                var msg = String(err.message || err);
                if (/gastos_operativos|relation|does not exist/i.test(msg)) {
                    return {
                        ok: false,
                        error: 'Crea la tabla gastos_operativos: ejecuta scripts/supabase/schema.sql en Supabase y redeploy admin-api.'
                    };
                }
                throw err;
            });
        }
        var local = migrarVentasNegativasLocalAGastos();
        try {
            localStorage.setItem(LIMPIEZA_VENTAS_NEG_KEY, String(Date.now()));
        } catch (e) { /* ignore */ }
        return Promise.resolve({ ok: true, migrados: local.migrados, eliminados: local.eliminados });
    }

    function crearGastoOperativo(campos) {
        campos = gastoCamposDesdeObj(campos);
        if (!campos.concepto) return Promise.resolve({ ok: false, error: 'Indica el concepto.' });
        if (Math.abs(parseNum(campos.cantidad)) <= 0) {
            return Promise.resolve({ ok: false, error: 'Indica la cantidad.' });
        }
        if (!campos.fechaRaw) campos.fechaRaw = fechaTextoHoyVentas();
        if (usarSupabase() && supabaseListo()) {
            return apiAdminScript('createGasto', { gasto: campos }).then(function (res) {
                if (res.gasto) {
                    estado.gastos.unshift(res.gasto);
                    guardarCacheGastosLocal();
                }
                return res;
            });
        }
        var gastos = leerGastosLocalStorage();
        var g = gastoObjetoDesdeCampos(campos, generarGastoLocalId(gastos));
        gastos.unshift(g);
        guardarGastosLocalStorage(gastos);
        estado.gastos = gastos;
        return Promise.resolve({ ok: true, gasto: g, soloLocal: true });
    }

    function actualizarGastoOperativo(gastoId, campos) {
        var id = parseInt(gastoId, 10);
        if (!id) return Promise.resolve({ ok: false, error: 'Gasto inválido.' });
        campos = gastoCamposDesdeObj(campos);
        if (!campos.concepto) return Promise.resolve({ ok: false, error: 'Indica el concepto.' });
        if (Math.abs(parseNum(campos.cantidad)) <= 0) {
            return Promise.resolve({ ok: false, error: 'Indica la cantidad.' });
        }
        if (usarSupabase() && supabaseListo()) {
            return apiAdminScript('updateGasto', { gastoId: id, gasto: campos }).then(function (res) {
                if (res.gasto) {
                    var idx = estado.gastos.findIndex(function (x) { return x.id === id; });
                    if (idx >= 0) estado.gastos[idx] = res.gasto;
                    guardarCacheGastosLocal();
                }
                return res;
            });
        }
        var gastos = leerGastosLocalStorage();
        var idxL = gastos.findIndex(function (x) { return x.id === id; });
        if (idxL < 0) return Promise.resolve({ ok: false, error: 'Gasto no encontrado.' });
        gastos[idxL] = gastoObjetoDesdeCampos(campos, id);
        guardarGastosLocalStorage(gastos);
        estado.gastos = gastos;
        return Promise.resolve({ ok: true, gasto: gastos[idxL], soloLocal: true });
    }

    function eliminarGastoOperativo(gastoId) {
        var id = parseInt(gastoId, 10);
        if (!id) return Promise.resolve({ ok: false, error: 'Gasto inválido.' });
        if (usarSupabase() && supabaseListo()) {
            return apiAdminScript('deleteGasto', { gastoId: id }).then(function (res) {
                estado.gastos = estado.gastos.filter(function (x) { return x.id !== id; });
                guardarCacheGastosLocal();
                return res;
            });
        }
        var gastos = leerGastosLocalStorage().filter(function (x) { return x.id !== id; });
        guardarGastosLocalStorage(gastos);
        estado.gastos = gastos;
        return Promise.resolve({ ok: true, soloLocal: true });
    }

    function devolverStockPorVenta(v) {
        if (ventaDebeDevolverStock(v)) return restaurarStockPorVentaLinea(v);
        return Promise.resolve(null);
    }

    function descontarStockPorCampos(campos) {
        var hit = buscarFilaInventarioPorVenta(campos.nombre, campos.talla, campos.color);
        if (!hit || !hit.filaSheet || (hit.stock || 0) <= 0) return Promise.resolve(null);
        return actualizarStockFila(hit.filaSheet, Math.max(0, hit.stock - 1));
    }

    function reescribirVentasSupabaseDesdeEstado(nuevaLista) {
        if (!nuevaLista || !nuevaLista.length) {
            return apiAdminScript('importVentasReplace', { ventas: [] }).then(function () {
                estado.ventas = [];
                estado.ventasCargadoEn = Date.now();
                guardarCacheVentasLocal();
                return paqueteVentasDesdeEstado();
            });
        }
        var lines = ventasObjsALineas(nuevaLista);
        return importarVentasSupabaseEnChunks(lines).then(function () {
            return cargarVentasDesdeSupabase();
        });
    }

    function eliminarVentaLineaLegacyApi(id, opts) {
        var v = estado.ventas.find(function (x) { return x.filaSheet === id; });
        if (!v) return Promise.resolve({ ok: false, error: 'Venta no encontrada.' });
        var rest = estado.ventas.filter(function (x) { return x.filaSheet !== id; });
        var stockP = (opts.ajustarStock !== false && ventaDebeDevolverStock(v))
            ? restaurarStockPorVentaLinea(v).then(function () {
                return restaurarStockSucursalPorVenta(v);
            })
            : Promise.resolve(null);
        return stockP.then(function () {
            return reescribirVentasSupabaseDesdeEstado(rest);
        }).then(function () {
            return { ok: true, deleted: 1, fallback: true };
        });
    }

    function actualizarVentaLineaLegacyApi(id, campos) {
        var idx = estado.ventas.findIndex(function (x) { return x.filaSheet === id; });
        if (idx < 0) return Promise.resolve({ ok: false, error: 'Venta no encontrada.' });
        var copia = estado.ventas.slice();
        copia[idx] = ventaObjetoDesdeCampos(campos, id);
        return reescribirVentasSupabaseDesdeEstado(copia).then(function () {
            return { ok: true, venta: ventaObjetoDesdeCampos(campos, id), fallback: true };
        });
    }

    function crearVentaLineaLegacyApi(campos, opts) {
        var line = lineaVentaDesdeObj(ventaObjetoDesdeCampos(campos, 0));
        var stockP = opts.ajustarStock !== false ? descontarStockPorCampos(campos) : Promise.resolve(null);
        return stockP.then(function () {
            return apiAdminScript('importVentasAppend', { ventas: [line] });
        }).then(function () {
            return cargarVentasDesdeSupabase();
        }).then(function () {
            return { ok: true, fallback: true };
        });
    }

    function actualizarVentaLinea(ventaId, campos) {
        var id = parseInt(ventaId, 10);
        if (!id) return Promise.resolve({ ok: false, error: 'Venta inválida.' });
        var refExtra = parseInt(campos && campos.ref, 10) || 0;
        campos = ventaCamposDesdeObj(campos);
        if (refExtra > 0) {
            campos.link = linkConMetaRef(campos.link, refExtra);
        }
        if (escrituraLocalHabilitada()) {
            var local = ventaObjetoDesdeCampos(campos, id);
            reemplazarVentaEnEstado(id, local);
            return Promise.resolve({ ok: true, venta: local, soloLocal: true });
        }
        return apiAdminScript('updateVentaLine', { ventaId: id, venta: campos }).then(function (res) {
            var guardada = res && res.venta
                ? Object.assign({}, res.venta, { filaSheet: res.venta.filaSheet || id })
                : ventaObjetoDesdeCampos(campos, id);
            decorarVentaPrecioOriginal(guardada);
            reemplazarVentaEnEstado(id, guardada);
            return Object.assign({}, res || {}, { ok: true, venta: guardada });
        }).catch(function (err) {
            if (!esErrorAccionVentaAntigua(err)) throw err;
            return actualizarVentaLineaLegacyApi(id, campos);
        });
    }

    var ventasDeleteEnCurso = {};

    function eliminarVentaLinea(ventaId, opts) {
        opts = opts || {};
        var id = parseInt(ventaId, 10);
        if (!id) return Promise.resolve({ ok: false, error: 'Venta inválida.' });
        if (ventasDeleteEnCurso[id]) return ventasDeleteEnCurso[id];
        var vPrevia = estado.ventas.find(function (x) { return x.filaSheet === id; });
        var devolver = opts.ajustarStock !== false && ventaDebeDevolverStock(vPrevia);
        function trasBorrar(res) {
            reemplazarVentaEnEstado(id, null);
            if (!devolver || !vPrevia) return res || { ok: true };
            return restaurarStockPorVentaLinea(vPrevia).then(function () {
                return restaurarStockSucursalPorVenta(vPrevia);
            }).then(function () {
                return res || { ok: true };
            });
        }
        if (escrituraLocalHabilitada()) {
            var localP = Promise.resolve(trasBorrar({ ok: true, soloLocal: true }));
            ventasDeleteEnCurso[id] = localP;
            localP.then(function () { delete ventasDeleteEnCurso[id]; }, function () { delete ventasDeleteEnCurso[id]; });
            return localP;
        }
        var pedido = apiAdminScript('deleteVentaLine', {
            ventaId: id,
            ajustarStock: false
        }).then(function (res) {
            return trasBorrar(res);
        }).catch(function (err) {
            if (!esErrorAccionVentaAntigua(err)) throw err;
            return eliminarVentaLineaLegacyApi(id, opts);
        });
        ventasDeleteEnCurso[id] = pedido;
        pedido.then(function () { delete ventasDeleteEnCurso[id]; }, function () { delete ventasDeleteEnCurso[id]; });
        return pedido;
    }

    function crearVentaLineaManual(campos, opts) {
        opts = opts || {};
        campos = ventaCamposDesdeObj(campos);
        if (escrituraLocalHabilitada()) {
            var local = ventaObjetoDesdeCampos(campos, generarVentaLocalId());
            insertarVentaEnEstado(local);
            return Promise.resolve({ ok: true, venta: local, soloLocal: true });
        }
        return apiAdminScript('createVentaLine', {
            venta: campos,
            ajustarStock: opts.ajustarStock !== false
        }).then(function (res) {
            if (res.venta) {
                decorarVentaPrecioOriginal(res.venta);
                insertarVentaEnEstado(res.venta);
            }
            if (res.stock && res.stock.matched && res.stock.row != null && res.stock.stock != null) {
                aplicarStockUpdateEnEstado([{ row: res.stock.row, stock: res.stock.stock }]);
            }
            return res;
        }).catch(function (err) {
            if (!esErrorAccionVentaAntigua(err)) throw err;
            return crearVentaLineaLegacyApi(campos, opts);
        });
    }

    function edicionVentasHabilitada() {
        if (usarSupabase() && supabaseListo()) return true;
        if (escrituraLocalHabilitada()) return true;
        return false;
    }

    function refApiInventarioFila(filaSheet, filaObj) {
        if (filaObj && filaObj.inventarioDbId) return parseInt(filaObj.inventarioDbId, 10);
        var fs = parseInt(filaSheet, 10) || 0;
        var hit = (estado.filas || []).find(function (x) {
            return x.filaSheet === fs || (x.inventarioDbId && x.inventarioDbId === fs);
        });
        if (hit && hit.inventarioDbId) return parseInt(hit.inventarioDbId, 10);
        if (hit && hit.filaSheet) return parseInt(hit.filaSheet, 10);
        return fs;
    }

    function buscarFilaInventarioPorSheetOId(sheetOrId) {
        var n = parseInt(sheetOrId, 10) || 0;
        if (!n) return null;
        return (estado.filas || []).find(function (x) {
            return x.filaSheet === n || x.inventarioDbId === n;
        }) || null;
    }

    function buscarFilaInventarioPorRef(ref) {
        ref = parseInt(ref, 10);
        if (!ref || isNaN(ref)) return null;
        return (estado.filas || []).find(function (x) {
            return refDeFilaInventario(x) === ref;
        }) || null;
    }

    function actualizarStockFila(filaSheet, stock, opts) {
        opts = opts || {};
        var hasDelta = opts.delta != null && !isNaN(parseInt(opts.delta, 10));
        var delta = hasDelta ? parseInt(opts.delta, 10) : null;
        stock = stock == null || stock === '' ? NaN : parseInt(stock, 10);
        if (!hasDelta && (isNaN(stock) || stock < 0)) {
            return Promise.resolve({ ok: false, error: 'Stock inválido.' });
        }
        if (hasDelta && delta === 0) {
            return Promise.resolve({ ok: true, noop: true, stock: stock });
        }
        var filaRef = refApiInventarioFila(filaSheet, opts.fila || null);
        var hitFila = opts.fila || null;
        if (opts.restockDesdeAgotados && hitFila) {
            var refManual = refDeFilaInventario(hitFila);
            if (refManual) marcarRestockManualRef(refManual);
        }
        if (escrituraLocalHabilitada()) {
            var colStockL = idxInventario().stock != null ? idxInventario().stock : IDX.stock;
            var hitL = hitFila || estado.filas.find(function (x) {
                return x.filaSheet === filaSheet || (x.inventarioDbId && x.inventarioDbId === filaRef);
            });
            if (!hitL) hitL = buscarFilaInventarioPorSheetOId(filaRef);
            var stockLocal = stock;
            if (hitL) {
                if (hasDelta) stockLocal = Math.max(0, (hitL.stock || 0) + delta);
                hitL.stock = stockLocal;
                if (hitL.celdas) hitL.celdas[colStockL] = String(stockLocal);
            }
            var claveAgot = hitL ? filaSheetInventario(hitL) : (parseInt(filaSheet, 10) || 0);
            notificarCambioStockInventario(claveAgot || filaSheet, stockLocal);
            sincronizarHistoricoInventario(estado.filas);
            var pend = leerPendienteSync();
            var rowKey = hitL ? String(filaSheetInventario(hitL) || filaSheet) : String(filaSheet);
            pend.stockByRow[rowKey] = stockLocal;
            guardarPendienteSync(pend);
            guardarCacheInventarioLocal();
            return Promise.resolve({ ok: true, stock: stockLocal, soloLocal: true });
        }
        var legacyRow = hitFila ? (parseInt(hitFila.filaSheet, 10) || 0) : (parseInt(filaSheet, 10) || 0);
        var dbId = hitFila ? (parseInt(hitFila.inventarioDbId, 10) || 0) : 0;
        if (!dbId && opts.inventarioDbId) dbId = parseInt(opts.inventarioDbId, 10) || 0;
        if (!dbId) dbId = filaRef;
        var payload = {
            filaSheet: legacyRow || filaRef,
            inventarioDbId: dbId || undefined,
            tipoMovimiento: opts.tipoMovimiento || 'ajuste_manual',
            referencia: opts.referencia || '',
            idempotencyKey: opts.idempotencyKey || undefined
        };
        if (hasDelta) payload.delta = delta;
        else payload.stock = stock;
        return apiAdminScript('actualizarStock', payload, { silent: !!opts.silent }).then(function (res) {
            if (!res || res.ok === false) {
                throw new Error((res && res.error) || 'No se pudo actualizar stock');
            }
            var stockFinal = res.stock != null ? parseInt(res.stock, 10) : stock;
            if (isNaN(stockFinal)) stockFinal = stock;
            var idxInv = idxInventario();
            var colStock = idxInv.stock != null ? idxInv.stock : IDX.stock;
            var hit = estado.filas.find(function (x) {
                return x.filaSheet === filaSheet || (x.inventarioDbId && x.inventarioDbId === filaRef) ||
                    (dbId && x.inventarioDbId === dbId);
            });
            if (!hit) {
                hit = buscarFilaInventarioPorSheetOId(filaRef);
            }
            if (hit) {
                hit.stock = stockFinal;
                if (hit.celdas) hit.celdas[colStock] = String(stockFinal);
                notificarCambioStockInventario(filaSheetInventario(hit) || filaSheet, stockFinal);
            } else {
                notificarCambioStockInventario(filaSheet, stockFinal);
            }
            sincronizarHistoricoInventario(estado.filas);
            guardarCacheInventarioLocal();
            return { ok: true, stock: stockFinal, delta: res.delta };
        }).catch(function (err) {
            return { ok: false, error: (err && err.message) || String(err) };
        });
    }

    function cargarInventario(forzar) {
        if (!forzar && estado.filas.length && estado.cargadoEn &&
            (Date.now() - estado.cargadoEn < MEMORY_INV_TTL_MS)) {
            return Promise.resolve(paqueteInventarioDesdeEstado());
        }
        if (!forzar && !estado.filas.length) {
            var cache = leerCacheInventarioLocal();
            if (cache) {
                aplicarFilasInventarioEnEstado(cache.filas, cache.encabezadosFila2, cache.t);
                refrescarInventarioEnFondo();
                return Promise.resolve(paqueteInventarioDesdeEstado());
            }
        }
        estado.error = null;
        if (usarSupabase()) {
            if (!supabaseListo()) {
                estado.error = 'Supabase: completa supabaseUrl, supabaseAnonKey y adminApiUrl.';
                throw new Error(estado.error);
            }
            return cargarInventarioDesdeSupabase().catch(function (err) {
                if (estado.filas.length) {
                    console.warn('[admin-data] inventario supabase falló, cache', err.message || err);
                    return paqueteInventarioDesdeEstado();
                }
                estado.error = err.message || String(err);
                throw err;
            });
        }
        return cargarInventarioDesdeSheetsRed().catch(function (err) {
            if (estado.filas.length) {
                console.warn('[admin-data] inventario red falló, usando cache', err.message || err);
                return paqueteInventarioDesdeEstado();
            }
            estado.error = err.message || String(err);
            throw err;
        });
    }

    var sanitizandoVentasNeg = false;

    function empaquetarVentasTrasSanear(extra) {
        extra = extra || {};
        if (sanitizandoVentasNeg) {
            var packSkip = paqueteVentasDesdeEstado();
            return Promise.resolve({
                ventas: packSkip.ventas,
                resumenVentas: packSkip.resumenVentas,
                clientes: packSkip.clientes,
                error: errorVentasParaUi(extra.error)
            });
        }
        sanitizandoVentasNeg = true;
        return limpiarVentasNegativasEnVentas().then(function () {
            var pack = paqueteVentasDesdeEstado();
            return {
                ventas: pack.ventas,
                resumenVentas: pack.resumenVentas,
                clientes: pack.clientes,
                error: errorVentasParaUi(extra.error)
            };
        }).catch(function (err) {
            if (esErrorAccionVentaAntigua(err)) {
                migrarVentasNegativasLocalAGastos();
            }
            var pack = paqueteVentasDesdeEstado();
            var errUi = extra.error != null ? extra.error : (err.message || String(err));
            return {
                ventas: pack.ventas,
                resumenVentas: pack.resumenVentas,
                clientes: pack.clientes,
                error: errorVentasParaUi(errUi)
            };
        }).finally(function () {
            sanitizandoVentasNeg = false;
        });
    }

    function cargarVentas(forzar) {
        if (!forzar && estado.ventas.length && estado.ventasCargadoEn &&
            (Date.now() - estado.ventasCargadoEn < MEMORY_VENTAS_TTL_MS)) {
            return empaquetarVentasTrasSanear({});
        }
        if (!forzar && !estado.ventas.length) {
            var cacheV = leerCacheVentasLocal();
            if (cacheV) {
                estado.ventas = cacheV.ventas;
                estado.ventasCargadoEn = cacheV.t;
                refrescarVentasEnFondo();
                return empaquetarVentasTrasSanear({});
            }
        }
        estado.errorVentas = null;
        if (usarSupabase()) {
            if (!supabaseListo()) {
                estado.errorVentas = 'Supabase: completa adminApiUrl y claves.';
                return empaquetarVentasTrasSanear({ error: estado.errorVentas });
            }
            return cargarVentasDesdeSupabase()
                .then(function (pack) {
                    return empaquetarVentasTrasSanear({ error: pack.error });
                })
                .catch(function (err) {
                    if (estado.ventas.length) {
                        console.warn('[admin-data] ventas supabase falló, usando cache', err.message || err);
                        return empaquetarVentasTrasSanear({});
                    }
                    estado.errorVentas = errorVentasParaUi(err.message || String(err));
                    return empaquetarVentasTrasSanear({ error: estado.errorVentas });
                });
        }
        var pendV = leerPendienteSync();
        return fetchTextoHoja(HOJA_VENTAS)
            .then(function (texto) {
                estado.ventas = fusionarVentasConPendientes(parsearFilasVentas(texto), pendV.ventasLocales);
                estado.ventasCargadoEn = Date.now();
                guardarCacheVentasLocal();
                return empaquetarVentasTrasSanear({});
            })
            .catch(function (err) {
                if (estado.ventas.length) {
                    console.warn('[admin-data] ventas red falló, usando cache', err.message || err);
                    return empaquetarVentasTrasSanear({});
                }
                estado.errorVentas = errorVentasParaUi(err.message || String(err));
                estado.ventas = [];
                return empaquetarVentasTrasSanear({ error: estado.errorVentas });
            });
    }

    function cargarMayoreo(forzar) {
        if (!forzar && estado.lineasMayoreo.length && estado.mayoreoCargadoEn &&
            (Date.now() - estado.mayoreoCargadoEn < 60000)) {
            var clientesM = calcularClientesMayoreo(estado.lineasMayoreo);
            return Promise.resolve({
                lineasMayoreo: estado.lineasMayoreo,
                clientesMayoreo: clientesM,
                resumenMayoreo: calcularResumenMayoreo(clientesM, estado.lineasMayoreo)
            });
        }
        estado.errorMayoreo = null;
        return fetchTextoHoja(HOJA_MAYOREO)
            .then(function (texto) {
                estado.lineasMayoreo = parsearFilasMayoreo(texto);
                estado.mayoreoCargadoEn = Date.now();
                var clientesM = calcularClientesMayoreo(estado.lineasMayoreo);
                return {
                    lineasMayoreo: estado.lineasMayoreo,
                    clientesMayoreo: clientesM,
                    resumenMayoreo: calcularResumenMayoreo(clientesM, estado.lineasMayoreo)
                };
            })
            .catch(function (err) {
                estado.errorMayoreo = err.message || String(err);
                estado.lineasMayoreo = [];
                return {
                    lineasMayoreo: [],
                    clientesMayoreo: [],
                    resumenMayoreo: calcularResumenMayoreo([], []),
                    error: estado.errorMayoreo
                };
            });
    }

    function cargarTodo(forzar) {
        forzar = !!forzar;
        return cargarInventario(forzar).then(function (inv) {
            var syncInv = global.ObebeMayoreoPedidosStore
                ? sincronizarInventarioConPedidosMayoreo({ silent: true }).then(function () {
                    return paqueteInventarioDesdeEstado();
                }).catch(function () { return inv; })
                : Promise.resolve(inv);
            return syncInv;
        }).then(function (inv) {
            var base = {
                filas: inv.filas,
                resumen: inv.resumen,
                encabezadosFila2: inv.encabezadosFila2 || [],
                ventas: estado.ventas.length ? estado.ventas : [],
                resumenVentas: calcularResumenVentas(estado.ventas),
                errorVentas: null,
                clientes: calcularPerfilesClientes(estado.ventas),
                lineasMayoreo: estado.lineasMayoreo.length ? estado.lineasMayoreo : [],
                clientesMayoreo: calcularClientesMayoreo(estado.lineasMayoreo),
                resumenMayoreo: calcularResumenMayoreo(
                    calcularClientesMayoreo(estado.lineasMayoreo),
                    estado.lineasMayoreo
                ),
                errorMayoreo: null
            };
            return Promise.all([
                cargarVentas(forzar),
                cargarMayoreo(forzar)
            ]).then(function (parts) {
                base.ventas = parts[0].ventas;
                base.resumenVentas = parts[0].resumenVentas;
                base.errorVentas = errorVentasParaUi(parts[0].error) || null;
                base.clientes = parts[0].clientes || calcularPerfilesClientes(parts[0].ventas);
                base.lineasMayoreo = parts[1].lineasMayoreo;
                base.clientesMayoreo = parts[1].clientesMayoreo;
                base.resumenMayoreo = parts[1].resumenMayoreo;
                base.errorMayoreo = parts[1].error || null;
                return base;
            }).catch(function () {
                return base;
            });
        });
    }

    function filtrarFilas(filas, query, filtros) {
        query = norm(query);
        filtros = filtros || {};
        return filas.filter(function (r) {
            if (filtros.soloStock && r.stock <= 0) return false;
            if (filtros.soloBajo && (r.stock === 0 || r.stock > 2)) return false;
            if (filtros.segmento && normSegmento(r.segmento) !== normSegmento(filtros.segmento)) return false;
            if (filtros.tipo && norm(r.tipo) !== norm(filtros.tipo)) return false;
            if (filtros.marca && normalizarMarca(r.marca) !== normalizarMarca(filtros.marca)) return false;
            if (!query) return true;
            var blob = [
                r.nombre, r.marca, r.tipo, r.color, r.talla, r.segmento,
                String(r.ref)
            ].join(' ').toLowerCase();
            var tokens = query.split(/\s+/).filter(Boolean);
            if (!tokens.length) return true;
            for (var ti = 0; ti < tokens.length; ti++) {
                if (blob.indexOf(tokens[ti]) < 0) return false;
            }
            return true;
        });
    }

    function filaCoincideTokensNombre(f, tokensNombre) {
        var n = norm(f.nombre);
        return (tokensNombre || []).every(function (t) {
            return n.indexOf(norm(t)) >= 0;
        });
    }

    var KEY_BAJA_COLLEGIATE_HOODIE = 'obebe_baja_collegiate_hoodie_ml_v1';
    var KEY_REVERT_OFERTA_MENOS10_AUTO = 'obebe_revert_oferta_menos10_auto_v1';
    var KEY_LIMPIAR_OFERTA_SEMANAL_Y = 'obebe_limpiar_oferta_semanal_y_20261201b';

    var guardandoMarcaGymShark = false;
    var marcaGymSharkPendiente = [];

    /** Columna G: deja GYMSHARK en la celda y lo guarda en la base si cambió. */
    function normalizarMarcasGymSharkEnFilas(filas) {
        var idx = idxInventario();
        var col = idx.marca != null ? idx.marca : IDX.marca;
        var updates = [];
        (filas || []).forEach(function (f) {
            if (!f || !f.celdas) return;
            var raw = f.celdas[col];
            var uni = unificarMarcaGymSharkCelda(raw);
            if (!uni || String(raw).trim() === uni) return;
            f.celdas[col] = uni;
            f.marca = uni;
            var dbId = parseInt(f.inventarioDbId, 10) || 0;
            var rowRef = dbId || parseInt(f.filaSheet, 10) || 0;
            if (!rowRef) return;
            updates.push({
                row: rowRef,
                col: col + 1,
                value: uni,
                inventarioDbId: dbId || undefined
            });
        });
        return updates;
    }

    function enviarMarcaGymShark(updates) {
        guardandoMarcaGymShark = true;
        updateCellsEnChunks(updates, 40, { silent: true }).then(function () {
            guardarCacheInventarioLocal();
        }).catch(function (e) {
            console.warn('[admin-data] marca GYMSHARK', e);
        }).finally(function () {
            guardandoMarcaGymShark = false;
            var pend = marcaGymSharkPendiente.splice(0, marcaGymSharkPendiente.length);
            if (pend.length) enviarMarcaGymShark(pend);
        });
    }

    function programarUnificarMarcaGymShark(filas) {
        var updates = normalizarMarcasGymSharkEnFilas(filas || estado.filas);
        if (!updates.length) return;
        if (!usarSupabase() || !supabaseListo()) return;
        if (guardandoMarcaGymShark) {
            marcaGymSharkPendiente = marcaGymSharkPendiente.concat(updates);
            return;
        }
        enviarMarcaGymShark(updates);
    }

    function updateCellsEnChunks(updates, tam, uiOpts) {
        tam = tam || 25;
        uiOpts = uiOpts || { silent: true };
        var i = 0;
        var aplicados = 0;
        function siguiente() {
            if (i >= updates.length) return Promise.resolve({ ok: true, updated: aplicados });
            var chunk = updates.slice(i, i + tam);
            i += tam;
            return apiAdminScript('updateCells', { updates: chunk }, uiOpts).then(function (r) {
                if (r && r.ok === false) throw new Error(r.error || 'Error al guardar celdas');
                aplicados += r && r.updated != null ? r.updated : chunk.length;
                return siguiente();
            });
        }
        return siguiente();
    }

    var KEY_APARTADO_PEDIDOS_SNAP = 'obebe_apartado_pedidos_snap_v1';
    var KEY_APARTADO_PEDIDOS_SEED = 'obebe_apartado_pedidos_seed_20261211';
    var liberandoApartadosMayoreo = false;
    var liberarApartadosTimer = null;

    function leerSnapApartadosPedidos() {
        try {
            var o = JSON.parse(localStorage.getItem(KEY_APARTADO_PEDIDOS_SNAP) || '{}');
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    /**
     * Sincroniza AA/AB del inventario con los pedidos de mayoreo:
     *  - Aparta (AA = cliente, AB = piezas, tope = stock) lo que el cliente eligió, sea early o stock normal.
     *  - Desaparta lo que ya no está en ningún pedido: eliminado (por NATY u OBEBE),
     *    artículo cambiado/quitado, cancelado, vendido o ya descontado del stock.
     * `opts.desdeNube`: tras leer pedidos de la nube; la primera vez limpia apartados de cliente huérfanos.
     */
    function liberarApartadosMayoreoHuerfanos(opts) {
        opts = opts || {};
        var omitido = Promise.resolve({ ok: true, omitido: true });
        if (liberandoApartadosMayoreo) return omitido;
        if (!usarSupabase() || !supabaseListo()) return omitido;
        try {
            var ses = global.ObebeAdminAuth && ObebeAdminAuth.leerSesion ? ObebeAdminAuth.leerSesion() : null;
            if (ses && ses.user && ObebeAdminAuth.esMayoreoCliente(ses.user)) return omitido;
        } catch (e0) { /* ignore */ }
        var store = global.ObebeMayoreoPedidosStore;
        if (!store || !store.mapaApartadosMayoreo) return omitido;
        var filas = estado.filas || [];
        if (!filas.length) return omitido;

        var actual = store.mapaApartadosMayoreo();
        var prev = leerSnapApartadosPedidos();
        var seed = false;
        try {
            seed = !!opts.desdeNube && !localStorage.getItem(KEY_APARTADO_PEDIDOS_SEED);
        } catch (e1) { /* ignore */ }

        var idx = idxInventario();
        var colRef = idx.imagen != null ? idx.imagen : 0;
        var colAa = (global.ObebeInventarioColumnas && ObebeInventarioColumnas.COL_AA_APARTADO != null)
            ? ObebeInventarioColumnas.COL_AA_APARTADO : 26;
        var colAb = (global.ObebeInventarioColumnas && ObebeInventarioColumnas.COL_AB_APARTADO != null)
            ? ObebeInventarioColumnas.COL_AB_APARTADO : 27;
        var colStock = idx.stock != null ? idx.stock : 2;
        var colTalla = idx.talla != null ? idx.talla : 3;
        var colColor = idx.color != null ? idx.color : 4;
        var updates = [];
        var cambios = [];

        function norm(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
        function stockDe(f) {
            var n = parseInt(String(f.celdas[colStock] == null ? '' : f.celdas[colStock]).trim(), 10);
            return isNaN(n) || n < 0 ? 0 : n;
        }
        function refDe(f) {
            var r = parseInt(f && f.celdas ? f.celdas[colRef] : '', 10);
            return isNaN(r) || r < 1 ? 0 : r;
        }
        function celdaUpdate(f, col, value) {
            var dbId = parseInt(f.inventarioDbId, 10) || 0;
            var rowRef = dbId || parseInt(f.filaSheet, 10) || 0;
            if (!rowRef) return false;
            updates.push({ row: rowRef, col: col + 1, value: value, inventarioDbId: dbId || undefined });
            return true;
        }

        var porRef = {};
        filas.forEach(function (f) {
            var r = refDe(f);
            if (!r) return;
            (porRef[String(r)] = porRef[String(r)] || []).push(f);
        });

        /* 1) Marca como apartado (AA = cliente, AB = piezas) lo que está en pedidos de mayoreo. */
        Object.keys(actual).forEach(function (k) {
            var rows = porRef[k];
            if (!rows || !rows.length) return;
            var info = actual[k];
            var objetivo = [];
            if (rows.length === 1) {
                objetivo.push({ f: rows[0], qty: info.cantidad });
            } else {
                (info.lineas || []).forEach(function (l) {
                    var hit = null;
                    var i;
                    for (i = 0; i < rows.length; i++) {
                        if (norm(rows[i].celdas[colTalla]) === norm(l.talla) &&
                            norm(rows[i].celdas[colColor]) === norm(l.color)) { hit = rows[i]; break; }
                    }
                    if (!hit) {
                        for (i = 0; i < rows.length; i++) {
                            if (stockDe(rows[i]) > 0) { hit = rows[i]; break; }
                        }
                    }
                    if (!hit) hit = rows[0];
                    var prevObj = null;
                    objetivo.forEach(function (o) { if (o.f === hit) prevObj = o; });
                    if (prevObj) prevObj.qty += l.cantidad;
                    else objetivo.push({ f: hit, qty: l.cantidad });
                });
            }
            objetivo.forEach(function (o) {
                var f = o.f;
                var qty = Math.min(parseInt(o.qty, 10) || 0, stockDe(f));
                if (qty < 1) return;
                var aa = norm(f.celdas[colAa]);
                if (aa === 'APARTADO') return; /* apartado manual: no se toca */
                var abNum = parseInt(String(f.celdas[colAb] == null ? '' : f.celdas[colAb]).trim(), 10) || 0;
                var etq = info.etiqueta;
                if (aa === etq && abNum === qty) return;
                if (aa !== etq && !celdaUpdate(f, colAa, etq)) return;
                if (abNum !== qty) celdaUpdate(f, colAb, String(qty));
                cambios.push({ f: f, aa: etq, ab: String(qty) });
            });
        });

        /* 2) Desaparta lo que ya no está en ningún pedido. APARTADO manual no se toca. */
        filas.forEach(function (f) {
            var r = refDe(f);
            if (!r) return;
            var aa = String(f.celdas[colAa] == null ? '' : f.celdas[colAa]).trim();
            if (!aa || aa.toUpperCase() === 'APARTADO') return;
            var k = String(r);
            if (actual[k]) return;
            if (!prev[k] && !seed) return;
            if (!celdaUpdate(f, colAa, '')) return;
            celdaUpdate(f, colAb, '');
            cambios.push({ f: f, aa: '', ab: '' });
        });

        function guardarSnap() {
            var snap = {};
            Object.keys(actual).forEach(function (k) { snap[k] = actual[k].cantidad || 1; });
            try {
                localStorage.setItem(KEY_APARTADO_PEDIDOS_SNAP, JSON.stringify(snap));
                if (opts.desdeNube) localStorage.setItem(KEY_APARTADO_PEDIDOS_SEED, String(Date.now()));
            } catch (e2) { /* ignore */ }
        }

        if (!updates.length) {
            guardarSnap();
            return Promise.resolve({ ok: true, liberados: 0 });
        }
        liberandoApartadosMayoreo = true;
        return updateCellsEnChunks(updates, 40, { silent: true }).then(function () {
            cambios.forEach(function (c) {
                c.f.celdas[colAa] = c.aa;
                c.f.celdas[colAb] = c.ab;
            });
            guardarCacheInventarioLocal();
            guardarSnap();
            try {
                document.dispatchEvent(new CustomEvent('obebe-apartados-liberados', { detail: { n: cambios.length } }));
            } catch (e3) { /* ignore */ }
            return { ok: true, liberados: cambios.length };
        }).catch(function (err) {
            console.warn('[admin-data] liberar apartados mayoreo', err);
            return { ok: false, error: (err && err.message) || String(err) };
        }).then(function (r) {
            liberandoApartadosMayoreo = false;
            return r;
        });
    }

    var liberarApartadosDesdeNube = false;

    function programarLiberarApartadosMayoreo(opts) {
        if (opts && opts.desdeNube) liberarApartadosDesdeNube = true;
        if (liberarApartadosTimer) clearTimeout(liberarApartadosTimer);
        liberarApartadosTimer = setTimeout(function () {
            liberarApartadosTimer = null;
            var desdeNube = liberarApartadosDesdeNube;
            liberarApartadosDesdeNube = false;
            try {
                liberarApartadosMayoreoHuerfanos({ desdeNube: desdeNube });
            } catch (eLib) {
                liberandoApartadosMayoreo = false;
                console.warn('[admin-data] liberar apartados', eLib);
            }
        }, 1500);
    }

    /**
     * Tras confirmar la venta: quita AA/AB del cliente en las refs de ese pedido
     * si ningún otro pedido abierto las sigue apartando. No toca APARTADO manual.
     */
    function liberarApartadosPedidoVendido(pedido) {
        pedido = pedido || {};
        var store = global.ObebeMayoreoPedidosStore;
        var actual = (store && store.mapaApartadosMayoreo) ? store.mapaApartadosMayoreo() : {};
        var idx = idxInventario();
        var colRef = idx.imagen != null ? idx.imagen : 0;
        var colAa = (global.ObebeInventarioColumnas && ObebeInventarioColumnas.COL_AA_APARTADO != null)
            ? ObebeInventarioColumnas.COL_AA_APARTADO : 26;
        var colAb = (global.ObebeInventarioColumnas && ObebeInventarioColumnas.COL_AB_APARTADO != null)
            ? ObebeInventarioColumnas.COL_AB_APARTADO : 27;
        var refs = {};
        (pedido.items || []).forEach(function (it) {
            if (!it || it.disponibilidad !== 'si') return;
            var r = parseInt(it.ref, 10);
            if (!isNaN(r) && r > 0) refs[String(r)] = true;
        });
        var updates = [];
        var cambios = [];
        (estado.filas || []).forEach(function (f) {
            var r = parseInt(f && f.celdas ? f.celdas[colRef] : '', 10);
            if (!r || !refs[String(r)] || actual[String(r)]) return;
            var aa = String(f.celdas[colAa] == null ? '' : f.celdas[colAa]).trim();
            if (!aa || aa.toUpperCase() === 'APARTADO') return;
            var dbId = parseInt(f.inventarioDbId, 10) || 0;
            var rowRef = dbId || parseInt(f.filaSheet, 10) || 0;
            if (!rowRef) return;
            updates.push({ row: rowRef, col: colAa + 1, value: '', inventarioDbId: dbId || undefined });
            updates.push({ row: rowRef, col: colAb + 1, value: '', inventarioDbId: dbId || undefined });
            cambios.push(f);
        });
        if (!updates.length) return Promise.resolve({ ok: true, liberados: 0 });
        return updateCellsEnChunks(updates, 40, { silent: true }).then(function () {
            cambios.forEach(function (f) {
                f.celdas[colAa] = '';
                f.celdas[colAb] = '';
            });
            guardarCacheInventarioLocal();
            return { ok: true, liberados: cambios.length };
        }).catch(function (err) {
            return { ok: false, error: (err && err.message) || String(err) };
        });
    }

    /** Ejecuta ya la sincronización de apartados (sin esperar el retardo) y espera a que termine. */
    function liberarApartadosMayoreoAhora() {
        if (liberarApartadosTimer) {
            clearTimeout(liberarApartadosTimer);
            liberarApartadosTimer = null;
        }
        var desdeNube = liberarApartadosDesdeNube;
        liberarApartadosDesdeNube = false;
        return new Promise(function (resolve) {
            var intentos = 0;
            (function probar() {
                if (liberandoApartadosMayoreo && intentos++ < 60) {
                    setTimeout(probar, 250);
                    return;
                }
                try {
                    resolve(liberarApartadosMayoreoHuerfanos({ desdeNube: desdeNube }));
                } catch (e) {
                    liberandoApartadosMayoreo = false;
                    resolve({ ok: false });
                }
            })();
        });
    }

    /** Quita en Y precios que coinciden con retail−10 % (carga automática previa); conserva el resto. */
    function construirRevertOfertaSemanalMenosDiezAuto(filas) {
        var idx = idxInventario();
        var colRetail = idx.precio != null ? idx.precio : 7;
        var colOferta = idx.ofertaSemanal != null ? idx.ofertaSemanal : 24;
        var updates = [];
        var aplicados = 0;
        (filas || []).forEach(function (f) {
            if (!f || !f.celdas) return;
            var dbId = parseInt(f.inventarioDbId, 10) || 0;
            var rowRef = dbId || f.filaSheet;
            if (!rowRef) return;
            var retail = parseNum(f.celdas[colRetail]);
            var actual = parsePrecioOfertaSemanalCelda(f.celdas[colOferta]);
            if (retail <= 0 || actual <= 0) return;
            var autoMenosDiez = Math.round(retail * 0.9 * 100) / 100;
            if (Math.abs(actual - autoMenosDiez) > 0.009) return;
            f.celdas[colOferta] = '';
            f.precioOfertaSemanal = 0;
            f.ofertaSemanal = false;
            updates.push({
                row: rowRef,
                col: colOferta + 1,
                value: '',
                inventarioDbId: dbId || undefined
            });
            aplicados++;
        });
        return { updates: updates, aplicados: aplicados };
    }

    function revertirOfertaSemanalMenosDiezAutoUnaVez() {
        var ya;
        try {
            ya = localStorage.getItem(KEY_REVERT_OFERTA_MENOS10_AUTO);
        } catch (e) { ya = null; }
        if (ya) return Promise.resolve({ ok: true, omitido: true });
        var filas = estado.filas || [];
        if (!filas.length) return Promise.resolve({ ok: true, aplazado: true });
        var res = construirRevertOfertaSemanalMenosDiezAuto(filas);
        if (!res.updates.length) {
            try {
                localStorage.setItem(KEY_REVERT_OFERTA_MENOS10_AUTO, '1');
            } catch (e) { /* ignore */ }
            return Promise.resolve({ ok: true, aplicados: 0 });
        }
        return updateCellsEnChunks(res.updates, 25).then(function () {
            return cargarInventario(true);
        }).then(function () {
            try {
                localStorage.setItem(KEY_REVERT_OFERTA_MENOS10_AUTO, '1');
            } catch (e) { /* ignore */ }
            return { ok: true, aplicados: res.aplicados };
        });
    }

    /** Vacía toda la columna Y (oferta semanal): la promo terminó. */
    function construirLimpiarOfertaSemanalY(filas) {
        var idx = idxInventario();
        var colOferta = idx.ofertaSemanal != null ? idx.ofertaSemanal : 24;
        var updates = [];
        var aplicados = 0;
        (filas || []).forEach(function (f) {
            if (!f || !f.celdas) return;
            var dbId = parseInt(f.inventarioDbId, 10) || 0;
            var rowRef = dbId || f.filaSheet;
            if (!rowRef) return;
            var raw = String(f.celdas[colOferta] == null ? '' : f.celdas[colOferta]).trim();
            if (!raw) return;
            f.celdas[colOferta] = '';
            f.precioOfertaSemanal = 0;
            f.ofertaSemanal = false;
            updates.push({
                row: rowRef,
                col: colOferta + 1,
                value: '',
                inventarioDbId: dbId || undefined
            });
            aplicados++;
        });
        return { updates: updates, aplicados: aplicados };
    }

    function limpiarOfertaSemanalYUnaVez() {
        /* Desactivado: el one-shot borraba toda la columna Y al abrir admin
           (una vez por navegador) y dejaba la web sin ofertas. */
        try {
            localStorage.setItem(KEY_LIMPIAR_OFERTA_SEMANAL_Y, 'disabled');
        } catch (e) { /* ignore */ }
        return Promise.resolve({ ok: true, omitido: true, desactivado: true });
    }

    /** Baja stock M/L COLLEGIATE TECH HOODIE (mayoreo, sin registrar venta). Una sola vez por navegador. */
    function aplicarBajaStockMayoreoCollegiateHoodie() {
        var ya;
        try {
            ya = localStorage.getItem(KEY_BAJA_COLLEGIATE_HOODIE);
        } catch (e) { ya = null; }
        if (ya) return Promise.resolve({ ok: true, omitido: true });

        var tokens = ['collegiate', 'tech', 'hoodie'];
        var tallas = { m: true, l: true };
        var filasHit = (estado.filas || []).filter(function (f) {
            if (!f.filaSheet) return false;
            if (!filaCoincideTokensNombre(f, tokens)) return false;
            var t = norm(f.talla);
            return !!tallas[t];
        });
        if (!filasHit.length) {
            try {
                localStorage.setItem(KEY_BAJA_COLLEGIATE_HOODIE, '1');
            } catch (e) { /* ignore */ }
            return Promise.resolve({ ok: true, aplicados: 0, sinCoincidencias: true });
        }

        var chain = Promise.resolve({ aplicados: 0 });
        filasHit.forEach(function (f) {
            if ((f.stock || 0) <= 0) return;
            chain = chain.then(function (acc) {
                return actualizarStockFila(f.filaSheet, 0).then(function () {
                    acc.aplicados += 1;
                    return acc;
                });
            });
        });
        return chain.then(function (acc) {
            sincronizarHistoricoInventario(estado.filas);
            try {
                localStorage.setItem(KEY_BAJA_COLLEGIATE_HOODIE, '1');
            } catch (e) { /* ignore */ }
            return { ok: true, aplicados: acc.aplicados, filas: filasHit.length };
        });
    }

    function etiquetaMetodoPagoEntrega(m) {
        var k = norm(m);
        if (k === 'efectivo') return 'Efectivo';
        if (k === 'tarjeta') return 'Tarjeta';
        if (k === 'transferencia') return 'Transferencia';
        var t = String(m || '').trim();
        return t || 'Efectivo';
    }

    function stockUpdatesDesdeCarritoEntrega(carrito, signo) {
        signo = signo < 0 ? -1 : 1;
        var porKey = {};
        var filasPorKey = {};
        (carrito || []).forEach(function (c) {
            var f = c.fila;
            if (!f) return;
            var dbId = parseInt(f.inventarioDbId, 10) || 0;
            var filaSheet = parseInt(f.filaSheet, 10) || 0;
            if (!dbId && !filaSheet) return;
            var key = dbId ? ('id:' + dbId) : ('sheet:' + filaSheet);
            if (porKey[key] == null) {
                porKey[key] = 0;
                var hit = (estado.filas || []).find(function (x) {
                    if (dbId && x.inventarioDbId === dbId) return true;
                    return filaSheet && x.filaSheet === filaSheet;
                });
                filasPorKey[key] = hit || f;
            }
            porKey[key] += signo * (c.cantidad || 1);
        });
        return Object.keys(porKey).map(function (k) {
            var live = filasPorKey[k];
            var dbId = parseInt(live && live.inventarioDbId, 10) || 0;
            var filaSheet = parseInt(live && live.filaSheet, 10) || 0;
            return {
                row: dbId || filaSheet,
                delta: porKey[k],
                inventarioDbId: dbId
            };
        });
    }

    function stockDisponibleConEntregas(fila) {
        if (!fila) return 0;
        return Math.max(0, fila.stock || 0);
    }

    var SUCURSALES_INVENTARIO = [
        { id: 'mercadolibre', nombre: 'Mercado Libre', cuenta: 'Mercado Libre', redSocial: 'Mercado Libre' },
        { id: 'cubos-penaflor', nombre: 'Cubos Peñaflor', cuenta: 'Cubos Peñaflor', redSocial: 'Tienda Cubos Peñaflor' }
    ];

    function listarSucursalesInventario() {
        return SUCURSALES_INVENTARIO.slice();
    }

    function definicionSucursalInventario(sucursalId) {
        return SUCURSALES_INVENTARIO.find(function (s) { return s.id === sucursalId; }) || null;
    }

    function resolverFilaLineaSucursal(line) {
        if (!line) return null;
        var db = parseInt(line.inventarioDbId, 10);
        var sheet = parseInt(line.filaSheet, 10);
        if (db) {
            var hd = buscarFilaInventarioPorSheetOId(db);
            if (hd) return hd;
        }
        if (sheet) {
            var hs = buscarFilaInventarioPorSheetOId(sheet);
            if (hs) return hs;
        }
        var ref = parseInt(line.ref, 10);
        if (ref) {
            var hr = buscarFilaInventarioPorRef(ref);
            if (hr) return hr;
        }
        return buscarFilaInventarioPorVenta(line.nombre, line.talla, line.color);
    }

    function stockMostradoFila(f) {
        if (!f) return 0;
        if (f.celdas && f.celdas.length) {
            var idx = idxInventario();
            var col = idx.stock != null ? idx.stock : IDX.stock;
            var n = parseInt(f.celdas[col], 10);
            if (!isNaN(n)) return n;
        }
        return parseInt(f.stock, 10) || 0;
    }

    function devolverStockAlQuitarLineaSucursal(line) {
        if (!line) return Promise.resolve({ ok: false, error: 'Línea no válida.' });
        var cant = parseInt(line.cantidad, 10) || 0;
        if (cant <= 0) return Promise.resolve({ ok: true, sinStock: true });
        if (line.stockDescontado === false) {
            return Promise.resolve({ ok: true, sinStock: true });
        }
        var f = resolverFilaLineaSucursal(line);
        if (!f) {
            return Promise.resolve({
                ok: false,
                error: 'No encontré «' + (line.nombre || 'artículo') + '» en inventario para devolver ' +
                    cant + ' pza(s).'
            });
        }
        var stockNuevo = stockMostradoFila(f) + cant;
        var idSheet = filaSheetInventario(f);
        return actualizarStockFila(idSheet, stockNuevo, { fila: f }).then(function (res) {
            if (!res || res.ok === false) {
                return { ok: false, error: (res && res.error) || 'No se pudo actualizar inventario.' };
            }
            f.stock = stockNuevo;
            var idx = idxInventario();
            var col = idx.stock != null ? idx.stock : IDX.stock;
            if (f.celdas) f.celdas[col] = String(stockNuevo);
            return { ok: true, stock: stockNuevo, fila: f };
        });
    }

    function filaDesdeLineaSucursal(line) {
        if (!line) return null;
        var f = resolverFilaLineaSucursal(line);
        if (f) return f;
        return {
            filaSheet: line.filaSheet,
            ref: line.ref || 0,
            nombre: line.nombre || '',
            talla: line.talla || '',
            color: line.color || '',
            tipo: line.tipo || '',
            marca: line.marca || '',
            segmento: line.segmento || '',
            precio: line.precioUnitario || 0,
            stock: 0
        };
    }

    function filaInventarioPrincipal(filaSheet, filaSnapshot) {
        filaSheet = parseInt(filaSheet, 10);
        if (filaSnapshot && (filaSnapshot.inventarioDbId || filaSnapshot.filaSheet)) {
            var h0 = buscarFilaInventarioPorSheetOId(filaSnapshot.inventarioDbId || filaSnapshot.filaSheet);
            if (h0) return h0;
        }
        var f = buscarFilaInventarioPorSheetOId(filaSheet);
        if (f) return f;
        f = (estado.filas || []).find(function (x) {
            return x.filaSheet === filaSheet || x.inventarioDbId === filaSheet;
        });
        if (f) return f;
        if (filaSnapshot && parseInt(filaSnapshot.filaSheet, 10) === filaSheet) return filaSnapshot;
        return null;
    }

    function trasladarInventarioASucursal(sucursalId, filaSheet, cantidad, filaSnapshot) {
        if (!global.ObebeSucursalesStore) {
            return Promise.resolve({ ok: false, error: 'Módulo de sucursales no cargado.' });
        }
        var def = definicionSucursalInventario(sucursalId);
        if (!def) return Promise.resolve({ ok: false, error: 'Sucursal no válida.' });
        filaSheet = parseInt(filaSheet, 10);
        cantidad = parseInt(cantidad, 10) || 0;
        if (!filaSheet || cantidad <= 0) {
            return Promise.resolve({ ok: false, error: 'Indica artículo y cantidad válida.' });
        }
        var f = filaInventarioPrincipal(filaSheet, filaSnapshot);
        if (!f) return Promise.resolve({ ok: false, error: 'Artículo no encontrado en inventario principal.' });
        var live = buscarFilaInventarioPorSheetOId(f.inventarioDbId || f.filaSheet || filaSheet) || f;
        var disp = ObebeSucursalesStore.stockDisponibleInventarioPrincipal
            ? ObebeSucursalesStore.stockDisponibleInventarioPrincipal(live)
            : Math.max(0, live.stock || f.stock || 0);
        if (cantidad > disp) {
            return Promise.resolve({
                ok: false,
                error: 'Stock insuficiente en inventario principal (disponible: ' + disp + ').'
            });
        }
        var stockActual = Math.max(0, parseInt(live.stock, 10) || parseInt(f.stock, 10) || 0);
        var nuevoStock = stockActual - cantidad;
        var idSheet = filaSheetInventario(f);
        var precioU = precioVentaRetailFila(f);
        return actualizarStockFila(idSheet, nuevoStock, { fila: live }).then(function (res) {
            if (!res || res.ok === false) {
                return { ok: false, error: (res && res.error) || 'No se pudo actualizar el inventario principal.' };
            }
            if (live) {
                live.stock = nuevoStock;
                var idxInv = idxInventario();
                var colStock = idxInv.stock != null ? idxInv.stock : IDX.stock;
                if (live.celdas) live.celdas[colStock] = String(nuevoStock);
            } else if (f && f !== live) {
                f.stock = nuevoStock;
            }
            var linea = ObebeSucursalesStore.agregarOIncrementar({
                sucursalId: sucursalId,
                filaSheet: f.filaSheet || filaSheet,
                inventarioDbId: f.inventarioDbId || 0,
                ref: f.ref,
                nombre: f.nombre,
                talla: f.talla,
                color: f.color,
                tipo: f.tipo,
                marca: f.marca,
                segmento: f.segmento,
                precioUnitario: precioU,
                imagenUrl: (global.ObebeAdminData && ObebeAdminData.urlImagenFilaInventario)
                    ? ObebeAdminData.urlImagenFilaInventario(f)
                    : '',
                cantidad: cantidad
            });
            if (!linea) {
                return { ok: false, error: 'No se pudo guardar en la sucursal (store).' };
            }
            return { ok: true, linea: linea, stockPrincipal: nuevoStock };
        }).catch(function (err) {
            return { ok: false, error: err.message || String(err) };
        });
    }

    function trasladarLoteInventarioASucursal(sucursalId, items) {
        items = items || [];
        if (!items.length) {
            return Promise.resolve({ ok: false, error: 'Agrega al menos un artículo.' });
        }
        var chain = Promise.resolve({ traslados: 0, piezas: 0, errores: [] });
        items.forEach(function (it) {
            chain = chain.then(function (acc) {
                return trasladarInventarioASucursal(
                    sucursalId,
                    it.filaSheet,
                    it.cantidad,
                    it.fila
                ).then(function (res) {
                    if (!res || !res.ok) {
                        acc.errores.push(res && res.error ? res.error : 'Error al trasladar.');
                        return acc;
                    }
                    acc.traslados += 1;
                    acc.piezas += it.cantidad || 0;
                    return acc;
                });
            });
        });
        return chain.then(function (acc) {
            if (acc.errores.length && !acc.traslados) {
                return { ok: false, error: acc.errores[0] };
            }
            if (acc.errores.length) {
                return {
                    ok: true,
                    parcial: true,
                    traslados: acc.traslados,
                    piezas: acc.piezas,
                    error: acc.errores[0]
                };
            }
            return { ok: true, traslados: acc.traslados, piezas: acc.piezas };
        });
    }

    function registrarVentasDesdeSucursal(lineaId, cantidad, metaExtra) {
        if (!global.ObebeSucursalesStore) {
            return Promise.resolve({ ok: false, error: 'Módulo de sucursales no cargado.' });
        }
        var line = ObebeSucursalesStore.getById(lineaId);
        if (!line) return Promise.resolve({ ok: false, error: 'Línea de sucursal no encontrada.' });
        cantidad = parseInt(cantidad, 10) || 0;
        if (cantidad <= 0) return Promise.resolve({ ok: false, error: 'Indica cuántas piezas vendiste.' });
        if (cantidad > (line.cantidad || 0)) {
            return Promise.resolve({ ok: false, error: 'Solo hay ' + line.cantidad + ' en esta sucursal.' });
        }
        var def = definicionSucursalInventario(line.sucursalId);
        metaExtra = metaExtra || {};
        var cliente = String(metaExtra.cliente || '').trim();
        if (!cliente) return Promise.resolve({ ok: false, error: 'Indica el cliente (o comprador).' });
        var f = filaDesdeLineaSucursal(line);
        var precioU = metaExtra.precioUnitario != null && metaExtra.precioUnitario > 0
            ? metaExtra.precioUnitario
            : (line.precioUnitario != null && line.precioUnitario > 0
                ? line.precioUnitario
                : precioVentaRetailFila(f));
        var metaBase = {
            fechaRaw: metaExtra.fechaRaw || fechaTextoHoyVentas(),
            cliente: cliente,
            vendedor: String(metaExtra.vendedor || 'OBEBE').trim() || 'OBEBE',
            cuenta: String(metaExtra.cuenta || (def && def.cuenta) || '').trim(),
            redSocial: line.sucursalId === 'mercadolibre'
                ? 'Mercado libre'
                : String(metaExtra.redSocial || (def && def.redSocial) || '').trim(),
            link: String(metaExtra.link || '').trim(),
            telefono: String(metaExtra.telefono || '').trim(),
            precio: precioU,
            precioOriginal: metaExtra.precioOriginal != null ? metaExtra.precioOriginal : (line.precioUnitario || 0)
        };
        var chain = Promise.resolve({ n: 0 });
        var j;
        for (j = 0; j < cantidad; j++) {
            chain = chain.then(function (acc) {
                var linkVenta = linkConPrecioOriginal('', metaBase.precio, metaBase.precioOriginal);
                linkVenta = linkConMetaSucursal(linkVenta, line, 1);
                if (metaBase.link) {
                    linkVenta = (String(metaBase.link).trim() + (linkVenta ? ' ' + linkVenta : '')).trim();
                }
                return crearVentaLineaManual({
                    fechaRaw: metaBase.fechaRaw,
                    nombre: f.nombre,
                    tipo: f.tipo,
                    precio: metaBase.precio,
                    talla: f.talla,
                    color: f.color,
                    segmento: f.segmento,
                    cliente: metaBase.cliente,
                    vendedor: metaBase.vendedor,
                    cuenta: metaBase.cuenta,
                    redSocial: metaBase.redSocial,
                    link: linkVenta,
                    telefono: metaBase.telefono
                }, { ajustarStock: false }).then(function (res) {
                    if (!res || res.ok === false) {
                        throw new Error((res && res.error) || 'No se pudo registrar la venta.');
                    }
                    return { n: acc.n + 1 };
                });
            });
        }
        return chain.then(function (acc) {
            var red = ObebeSucursalesStore.reducirCantidad(lineaId, cantidad);
            if (!red.ok) {
                return { ok: false, error: red.error || 'Ventas registradas pero falló actualizar sucursal.' };
            }
            return sincronizarVentasParaEdicion().then(function () {
                return { ok: true, lineas: acc.n, linea: red.linea };
            });
        }).catch(function (err) {
            return { ok: false, error: err.message || String(err) };
        });
    }

    function validarCarritoEntrega(carrito) {
        if (!carrito || !carrito.length) {
            return { ok: false, error: 'Agrega al menos un artículo.' };
        }
        var i;
        for (i = 0; i < carrito.length; i++) {
            var c = carrito[i];
            var f = c.fila;
            if (!f || !f.filaSheet) {
                return { ok: false, error: 'Artículo sin referencia de inventario.' };
            }
            var disp = stockDisponibleConEntregas(f);
            if ((c.cantidad || 1) > disp) {
                return {
                    ok: false,
                    error: 'Stock insuficiente para «' + (f.nombre || '') + '» (disp. ' + disp + ').'
                };
            }
        }
        return { ok: true };
    }

    function claveStockEntrega(fila) {
        var db = parseInt(fila && fila.inventarioDbId, 10) || 0;
        var sheet = parseInt(fila && fila.filaSheet, 10) || 0;
        if (db) return 'id:' + db;
        if (sheet) return 'sheet:' + sheet;
        return '';
    }

    function filaVivaEntrega(fila) {
        fila = fila || {};
        return (estado.filas || []).find(function (x) {
            if (fila.inventarioDbId && x.inventarioDbId === fila.inventarioDbId) return true;
            return fila.filaSheet && x.filaSheet === fila.filaSheet;
        }) || fila;
    }

    function idDbNumericoEntrega(v) {
        var s = String(v == null ? '' : v).trim();
        if (!/^\d+$/.test(s)) return 0;
        return parseInt(s, 10) || 0;
    }

    /** Fila actual del artículo de una entrega, aunque el id guardado sea el de catálogo y no el de la base. */
    function resolverFilaItemEntrega(it) {
        it = it || {};
        var fila = it.fila || it;
        var filas = estado.filas || [];
        var db = idDbNumericoEntrega(fila.inventarioDbId) ||
            idDbNumericoEntrega(it.inventarioDbId) ||
            idDbNumericoEntrega(it.inventarioId);
        var sheet = parseInt(fila.filaSheet || it.filaSheet, 10) || 0;
        var comp = '';
        if (it.inventarioId && String(it.inventarioId).indexOf('::') >= 0) comp = String(it.inventarioId);
        else if (fila.nombre || fila.ref) comp = idFilaInventario(fila);
        var i;
        if (db) {
            for (i = 0; i < filas.length; i++) {
                if (filas[i].inventarioDbId === db || filas[i].filaSheet === db) return filas[i];
            }
        }
        if (sheet) {
            for (i = 0; i < filas.length; i++) {
                if (filas[i].filaSheet === sheet || filas[i].inventarioDbId === sheet) return filas[i];
            }
        }
        if (comp && comp.indexOf('::') >= 0) {
            for (i = 0; i < filas.length; i++) {
                if (idFilaInventario(filas[i]) === comp) return filas[i];
            }
        }
        var ref = parseInt(fila.ref || it.ref, 10) || 0;
        var nombre = norm(fila.nombre || it.nombre);
        var talla = norm(fila.talla || it.talla);
        var color = norm(fila.color || it.color);
        if (!nombre) return null;
        var hits = filas.filter(function (f) {
            if (norm(f.nombre) !== nombre) return false;
            if (talla && norm(f.talla) !== talla) return false;
            if (color && norm(f.color) !== color) return false;
            if (ref && (parseInt(f.ref, 10) || 0) !== ref) return false;
            return true;
        });
        return hits.length === 1 ? hits[0] : null;
    }

    function clavesMemoriaEntrega(fila, it) {
        var keys = [];
        var src = fila || it || {};
        var extra = it || {};
        var db = idDbNumericoEntrega(src.inventarioDbId) || idDbNumericoEntrega(extra.inventarioDbId);
        var sheet = parseInt(src.filaSheet || extra.filaSheet, 10) || 0;
        if (db) keys.push('id:' + db);
        if (sheet) keys.push('sheet:' + sheet);
        var comp = '';
        if (extra.inventarioId && String(extra.inventarioId).indexOf('::') >= 0) comp = String(extra.inventarioId);
        else if (src.nombre || src.ref) comp = idFilaInventario(src);
        if (comp && comp.indexOf('::') >= 0) keys.push('comp:' + comp);
        var nombre = norm(src.nombre || extra.nombre);
        if (nombre) {
            keys.push('txt:' + [
                parseInt(src.ref || extra.ref, 10) || 0,
                nombre,
                norm(src.talla || extra.talla),
                norm(src.color || extra.color)
            ].join('|'));
        }
        return keys;
    }

    function compartenClaveEntrega(a, b) {
        var i;
        for (i = 0; i < (a || []).length; i++) {
            if ((b || []).indexOf(a[i]) >= 0) return true;
        }
        return false;
    }

    /** Piezas que esta entrega ya apartó. No se vuelven a exigir en inventario. */
    function creditosReservaEntrega(items) {
        return (items || []).map(function (it) {
            var live = resolverFilaItemEntrega(it);
            return {
                restante: it.cantidad || 1,
                fila: live,
                keys: clavesMemoriaEntrega(live, it)
            };
        });
    }

    function tomarCreditoEntrega(creditos, keys) {
        var i;
        for (i = 0; i < creditos.length; i++) {
            if (!creditos[i].restante) continue;
            if (compartenClaveEntrega(creditos[i].keys, keys)) return creditos[i];
        }
        return null;
    }

    function carritoDesdeItemsEntrega(items) {
        return (items || []).map(function (it) {
            var live = resolverFilaItemEntrega(it);
            var base = live || {
                filaSheet: it.filaSheet,
                inventarioDbId: idDbNumericoEntrega(it.inventarioDbId),
                nombre: it.nombre || '',
                talla: it.talla || '',
                color: it.color || '',
                tipo: it.tipo || '',
                marca: it.marca || '',
                segmento: it.segmento || '',
                precio: it.precioUnitario || 0,
                stock: 0,
                ref: it.ref || 0
            };
            return {
                fila: base,
                cantidad: it.cantidad || 1,
                precioUnitario: it.precioUnitario,
                precioOriginal: it.precioOriginal,
                imagenUrl: it.imagenUrl || ''
            };
        });
    }

    function validarCarritoEntregaEditada(carrito, entrega) {
        if (!carrito || !carrito.length) {
            return { ok: false, error: 'Agrega al menos un artículo.' };
        }
        var creditos = creditosReservaEntrega(entrega && entrega.items);
        var i;
        for (i = 0; i < carrito.length; i++) {
            var c = carrito[i];
            var fila = c.fila;
            if (!fila || (!fila.filaSheet && !fila.inventarioDbId && !fila.nombre && !fila.ref)) {
                return { ok: false, error: 'Artículo sin referencia de inventario.' };
            }
            var live = resolverFilaItemEntrega(fila) || filaVivaEntrega(fila);
            var pedido = c.cantidad || 1;
            var need = pedido;
            var keys = clavesMemoriaEntrega(live, fila);
            var ya = 0;
            while (need > 0) {
                var credito = tomarCreditoEntrega(creditos, keys);
                if (!credito) break;
                var uso = Math.min(credito.restante, need);
                credito.restante -= uso;
                need -= uso;
                ya += uso;
            }
            var disp = Math.max(0, (live.stock || 0) + ya);
            if (pedido > disp) {
                return {
                    ok: false,
                    error: 'Stock insuficiente para «' + (live.nombre || fila.nombre || '') + '» (disp. ' + disp + ').'
                };
            }
        }
        return { ok: true };
    }

    /** Solo mueve la diferencia. Lo que ya estaba en la entrega no se vuelve a descontar. */
    function updatesStockEdicionEntrega(itemsAntes, carrito) {
        var creditos = creditosReservaEntrega(itemsAntes);
        var map = {};
        function acum(fila, delta) {
            if (!fila || !delta) return;
            var db = idDbNumericoEntrega(fila.inventarioDbId);
            var sheet = parseInt(fila.filaSheet, 10) || 0;
            var key = db ? ('id:' + db) : (sheet ? ('sheet:' + sheet) : '');
            if (!key) return;
            if (!map[key]) map[key] = { fila: fila, delta: 0 };
            map[key].delta += delta;
        }
        (carrito || []).forEach(function (c) {
            var live = resolverFilaItemEntrega(c.fila) || filaVivaEntrega(c.fila);
            var need = c.cantidad || 1;
            var keys = clavesMemoriaEntrega(live, c.fila);
            while (need > 0) {
                var credito = tomarCreditoEntrega(creditos, keys);
                if (!credito) break;
                var uso = Math.min(credito.restante, need);
                credito.restante -= uso;
                need -= uso;
            }
            if (need > 0) acum(live, -need);
        });
        creditos.forEach(function (c) {
            if (c.restante > 0) acum(c.fila, c.restante);
        });
        return Object.keys(map).map(function (k) {
            var fila = map[k].fila;
            var db = idDbNumericoEntrega(fila.inventarioDbId);
            var sheet = parseInt(fila.filaSheet, 10) || 0;
            return {
                row: db || sheet,
                delta: map[k].delta,
                inventarioDbId: db
            };
        }).filter(function (u) { return u.delta; });
    }

    function fusionarDeltasStockEntrega(a, b) {
        var map = {};
        function put(u) {
            var k = String(u.inventarioDbId || 0) + ':' + String(u.row || 0);
            if (!map[k]) {
                map[k] = { row: u.row, inventarioDbId: u.inventarioDbId || 0, delta: 0 };
            }
            map[k].delta += u.delta || 0;
        }
        (a || []).forEach(put);
        (b || []).forEach(put);
        return Object.keys(map).map(function (k) { return map[k]; }).filter(function (u) {
            return u.delta;
        });
    }

    function itemsDesdeCarritoEntrega(carrito) {
        return (carrito || []).map(function (c) {
            var f = c.fila || {};
            var img = c.imagenUrl || urlImagenFilaInventario(f);
            return {
                filaSheet: f.filaSheet,
                inventarioId: idFilaInventario(f),
                inventarioDbId: idDbNumericoEntrega(f.inventarioDbId),
                nombre: f.nombre || '',
                talla: f.talla || '',
                color: f.color || '',
                tipo: f.tipo || '',
                marca: f.marca || '',
                segmento: f.segmento || '',
                cantidad: c.cantidad || 1,
                precioUnitario: c.precioUnitario != null ? c.precioUnitario : (f.precio || 0),
                precioOriginal: c.precioOriginal != null ? c.precioOriginal : (c.precioUnitario != null ? c.precioUnitario : (f.precio || 0)),
                imagenUrl: img || '',
                ref: parseInt(f.ref, 10) || parseRef(f.celdas && f.celdas[0]) || 0
            };
        });
    }

    function crearEntregaTrasVenta(datos, carrito) {
        if (!global.ObebeEntregasStore) {
            return Promise.resolve({ ok: false, error: 'Módulo de entregas no cargado.' });
        }
        datos = datos || {};
        if (!carrito || !carrito.length) {
            return Promise.resolve({ ok: false, error: 'Sin artículos para la entrega.' });
        }
        if (!String(datos.cliente || '').trim()) {
            return Promise.resolve({ ok: false, error: 'Indica el cliente.' });
        }
        var fechaRaw = String(datos.fechaRaw || '').trim() || fechaTextoHoyVentas();
        var reservarSinVenta = !!datos.registrarAlCompletar;
        function armarEntrega(stockReservado) {
            return {
                id: ObebeEntregasStore.uid(),
                estado: 'pendiente',
                ventaYaRegistrada: !reservarSinVenta,
                fechaIso: parseFechaVenta(fechaRaw) || fechaLocalIso(new Date()),
                fechaRaw: fechaRaw,
                hora: String(datos.hora || '').trim(),
                lugar: String(datos.lugar || '').trim(),
                cliente: String(datos.cliente || '').trim(),
                telefono: String(datos.telefono || '').trim(),
                metodoPago: norm(datos.metodoPago) || 'efectivo',
                notas: String(datos.notas || '').trim(),
                vendedor: String(datos.vendedor || '').trim(),
                items: itemsDesdeCarritoEntrega(carrito),
                ventaMeta: {
                    fechaRaw: fechaRaw,
                    cliente: String(datos.cliente || '').trim(),
                    telefono: String(datos.telefono || '').trim(),
                    vendedor: String(datos.vendedor || '').trim(),
                    cuenta: String(datos.cuenta || '').trim(),
                    redSocial: String(datos.redSocial || '').trim(),
                    link: String(datos.link || '').trim()
                },
                creadoEn: Date.now(),
                completadaEn: null,
                stockReservado: !!stockReservado
            };
        }
        if (!reservarSinVenta) {
            var entYa = armarEntrega(false);
            ObebeEntregasStore.saveEntrega(entYa);
            return Promise.resolve({ ok: true, entrega: entYa });
        }
        var check = validarCarritoEntrega(carrito);
        if (!check.ok) return Promise.resolve(check);
        var updates = stockUpdatesDesdeCarritoEntrega(carrito, -1);
        return aplicarUpdatesStockSecuencial(updates).then(function () {
            guardarCacheInventarioLocal();
            var ent = armarEntrega(true);
            ObebeEntregasStore.saveEntrega(ent);
            return { ok: true, entrega: ent };
        });
    }

    function crearEntregaProgramada(datos, carrito) {
        return crearEntregaTrasVenta(datos, carrito);
    }

    function actualizarEntregaProgramada(entregaId, datos) {
        if (!global.ObebeEntregasStore) {
            return Promise.resolve({ ok: false, error: 'Módulo de entregas no cargado.' });
        }
        var ent = ObebeEntregasStore.getById(entregaId);
        if (!ent) return Promise.resolve({ ok: false, error: 'Entrega no encontrada.' });
        if (ent.estado !== 'pendiente') {
            return Promise.resolve({ ok: false, error: 'Solo puedes editar entregas pendientes.' });
        }
        datos = datos || {};
        if (!String(datos.cliente || ent.cliente || '').trim()) {
            return Promise.resolve({ ok: false, error: 'Indica el cliente.' });
        }
        function aplicar() {
            var fechaRaw = String(datos.fechaRaw || ent.fechaRaw || '').trim() || fechaTextoHoyVentas();
            ent.fechaRaw = fechaRaw;
            ent.fechaIso = parseFechaVenta(fechaRaw) || ent.fechaIso || fechaLocalIso(new Date());
            ent.hora = datos.hora != null ? String(datos.hora).trim() : ent.hora;
            ent.lugar = String(datos.lugar || ent.lugar).trim();
            ent.cliente = String(datos.cliente || ent.cliente).trim();
            ent.telefono = datos.telefono != null ? String(datos.telefono).trim() : ent.telefono;
            if (datos.metodoPago) ent.metodoPago = norm(datos.metodoPago) || ent.metodoPago;
            ent.notas = datos.notas != null ? String(datos.notas).trim() : ent.notas;
            if (datos.carrito) ent.items = itemsDesdeCarritoEntrega(datos.carrito);
            ent.actualizadaEn = Date.now();
            ObebeEntregasStore.saveEntrega(ent);
            return { ok: true, entrega: ent };
        }
        if (!datos.carrito || !ent.stockReservado) {
            return Promise.resolve(aplicar());
        }
        var checkItems = validarCarritoEntregaEditada(datos.carrito, ent);
        if (!checkItems.ok) return Promise.resolve(checkItems);
        var updates = updatesStockEdicionEntrega(ent.items, datos.carrito);
        return aplicarUpdatesStockSecuencial(updates).then(function (res) {
            if (!res || res.ok === false) {
                return { ok: false, error: (res && res.error) || 'No se pudo actualizar el stock.' };
            }
            guardarCacheInventarioLocal();
            return aplicar();
        });
    }

    function cancelarEntregaProgramada(entregaId) {
        var ent = ObebeEntregasStore.getById(entregaId);
        if (!ent) return Promise.resolve({ ok: false, error: 'Entrega no encontrada.' });
        if (ent.estado !== 'pendiente') {
            return Promise.resolve({ ok: false, error: 'Solo se pueden cancelar entregas pendientes.' });
        }
        function eliminarDeLista() {
            ObebeEntregasStore.removeEntrega(entregaId);
            return { ok: true };
        }
        if (ent.ventaYaRegistrada || !ent.stockReservado) {
            return Promise.resolve(eliminarDeLista());
        }
        var carrito = (ent.items || []).map(function (it) {
            var f = estado.filas.find(function (x) { return x.filaSheet === it.filaSheet; }) || {
                filaSheet: it.filaSheet,
                stock: 0,
                nombre: it.nombre,
                talla: it.talla,
                color: it.color,
                tipo: it.tipo,
                segmento: it.segmento,
                precio: it.precioUnitario
            };
            return { fila: f, cantidad: it.cantidad || 1 };
        });
        var updates = stockUpdatesDesdeCarritoEntrega(carrito, 1);
        return aplicarUpdatesStockSecuencial(updates).then(function () {
            guardarCacheInventarioLocal();
            return eliminarDeLista();
        });
    }

    function completarEntregaProgramada(entregaId, vendedor) {
        var ent = ObebeEntregasStore.getById(entregaId);
        if (!ent) return Promise.resolve({ ok: false, error: 'Entrega no encontrada.' });
        if (ent.estado !== 'pendiente') {
            return Promise.resolve({ ok: false, error: 'Esta entrega ya fue cerrada.' });
        }
        if (ent.ventaYaRegistrada) {
            ent.estado = 'completada';
            ent.completadaEn = Date.now();
            ObebeEntregasStore.saveEntrega(ent);
            return Promise.resolve({ ok: true, lineas: 0, entrega: ent, soloCierre: true });
        }
        var metaGuardada = ent.ventaMeta || {};
        var metaBase = {
            fechaRaw: metaGuardada.fechaRaw || ent.fechaRaw || fechaTextoHoyVentas(),
            cliente: ent.cliente || metaGuardada.cliente || '',
            cuenta: metaGuardada.cuenta || etiquetaMetodoPagoEntrega(ent.metodoPago),
            vendedor: String(vendedor || metaGuardada.vendedor || 'OBEBE').trim() || 'OBEBE',
            redSocial: metaGuardada.redSocial || ('Entrega · ' + (ent.lugar || '')),
            link: metaGuardada.link || '',
            telefono: ent.telefono || metaGuardada.telefono || ''
        };
        var carrito = (ent.items || []).map(function (it) {
            var f = estado.filas.find(function (x) {
                return x.filaSheet === it.filaSheet || (it.inventarioId && x.inventarioDbId === it.inventarioId);
            }) || {
                filaSheet: it.filaSheet,
                inventarioDbId: it.inventarioId || 0,
                nombre: it.nombre,
                tipo: it.tipo,
                talla: it.talla,
                color: it.color,
                segmento: it.segmento || 'Hombre',
                precio: it.precioUnitario || 0,
                stock: 0
            };
            return {
                fila: f,
                cantidad: it.cantidad || 1,
                precioUnitario: it.precioUnitario != null ? it.precioUnitario : (f.precio || 0),
                precioOriginal: it.precioOriginal != null ? it.precioOriginal : (it.precioUnitario || 0)
            };
        });
        return registrarVentaRetail(carrito, metaBase, { ajustarStock: !ent.stockReservado }).then(function (res) {
            if (!res || res.ok === false) {
                return { ok: false, error: (res && res.error) || 'No se pudo registrar la venta.' };
            }
            ent.estado = 'completada';
            ent.completadaEn = Date.now();
            ent.ventaYaRegistrada = true;
            ent.stockReservado = false;
            ent.lineasVentas = res.ventas || 0;
            ObebeEntregasStore.saveEntrega(ent);
            return { ok: true, lineas: res.ventas || 0, entrega: ent };
        });
    }

    function listarEntregasAdmin(estadoFiltro) {
        if (!global.ObebeEntregasStore) return [];
        return ObebeEntregasStore.listar(estadoFiltro || null);
    }

    function borrarEntregaDelRegistro(entregaId) {
        if (!global.ObebeEntregasStore) {
            return { ok: false, error: 'Módulo de entregas no cargado.' };
        }
        var ent = ObebeEntregasStore.getById(entregaId);
        if (!ent) return { ok: false, error: 'Entrega no encontrada.' };
        if (ent.estado !== 'completada') {
            return { ok: false, error: 'Solo se borra una entrega ya cerrada del registro.' };
        }
        ObebeEntregasStore.removeEntrega(entregaId);
        return { ok: true };
    }

    function listarHistoricoEntregas(limite) {
        if (!global.ObebeEntregasStore) return [];
        limite = limite || 40;
        return ObebeEntregasStore.getAll()
            .filter(function (e) {
                return e.estado === 'completada';
            })
            .sort(function (a, b) {
                var ta = a.completadaEn || a.creadoEn || 0;
                var tb = b.completadaEn || b.creadoEn || 0;
                return tb - ta;
            })
            .slice(0, limite);
    }

    function precioOriginalDeApartado(apartado) {
        apartado = apartado || {};
        var total = parseNum(apartado.totalAPagar);
        if (total > 0) return total;
        var sum = 0;
        (apartado.prendas || []).forEach(function (p) {
            var q = parseInt(p.cantidad, 10) > 0 ? parseInt(p.cantidad, 10) : 1;
            sum += parseNum(p.precio) * q;
        });
        return Math.round(sum * 100) / 100;
    }

    function precioOriginalApartadoDeVenta(v) {
        if (!v || !global.ObebeApartadosStore || !ObebeApartadosStore.getAll) return 0;
        var nombre = norm(v.nombre);
        var cli = norm(v.cliente);
        if (!nombre || !cli) return 0;
        var hits = ObebeApartadosStore.getAll().filter(function (ap) {
            if (!ap || norm(ap.cliente) !== cli) return false;
            return norm(resumenApartadoParaVenta(ap).nombre) === nombre;
        });
        if (!hits.length) return 0;
        return precioOriginalDeApartado(hits[0]);
    }

    function resumenApartadoParaVenta(apartado) {
        apartado = apartado || {};
        var prendas = apartado.prendas || [];
        var nombres = prendas.map(function (p) { return String(p.nombre || '').trim(); }).filter(Boolean);
        var nombre = nombres.join(', ');
        if (nombre.length > 120) nombre = nombre.slice(0, 117) + '…';
        if (!nombre) nombre = 'Apartado';
        var marcas = {};
        prendas.forEach(function (p) {
            var m = String(p.marca || '').trim();
            if (m) marcas[norm(m)] = m;
        });
        var marcasList = Object.keys(marcas).map(function (k) { return marcas[k]; });
        var segmento = marcasList.length === 1 ? marcasList[0] : (marcasList.length ? 'Varias marcas' : '');
        var talla = prendas.length === 1 ? (prendas[0].talla || '') : (prendas.length ? 'Varios' : '');
        var color = prendas.length === 1 ? (prendas[0].color || '') : (prendas.length ? 'Varios' : '');
        return {
            nombre: nombre,
            tipo: 'Apartado',
            talla: talla,
            color: color,
            segmento: segmento
        };
    }

    function registrarAbonoApartado(apartado, pago) {
        pago = pago || {};
        var monto = parseNum(pago.monto);
        if (!monto || monto <= 0) {
            return Promise.resolve({ ok: false, error: 'Indica un monto válido.' });
        }
        if (!apartado || !String(apartado.cliente || '').trim()) {
            return Promise.resolve({ ok: false, error: 'Apartado sin cliente.' });
        }
        var resumen = resumenApartadoParaVenta(apartado);
        var campos = {
            fechaRaw: String(pago.fechaRaw || '').trim() || fechaTextoHoyVentas(),
            nombre: resumen.nombre,
            tipo: resumen.tipo,
            precio: monto,
            talla: resumen.talla,
            color: resumen.color,
            segmento: resumen.segmento,
            cliente: apartado.cliente,
            vendedor: String(pago.vendedor || '').trim(),
            cuenta: String(pago.cuenta || '').trim(),
            redSocial: apartado.redSocial || '',
            link: linkConPrecioOriginal(apartado.link || '', monto, precioOriginalDeApartado(apartado)),
            telefono: apartado.telefono || ''
        };
        return crearVentaLineaManual(campos, { ajustarStock: false }).then(function (res) {
            if (!res || res.ok === false) {
                return { ok: false, error: (res && res.error) || 'No se pudo registrar en ventas.' };
            }
            return {
                ok: true,
                venta: res.venta,
                ventaId: res.venta && res.venta.filaSheet,
                soloLocal: !!res.soloLocal
            };
        });
    }

    function editarAbonoApartado(apartado, pago, ventaPrevia) {
        pago = pago || {};
        var ventaId = parseInt(pago.ventaId, 10);
        if (!ventaId) return Promise.resolve({ ok: true, sinVenta: true });
        var monto = parseNum(pago.monto);
        if (!monto || monto <= 0) {
            return Promise.resolve({ ok: false, error: 'Indica un monto válido.' });
        }
        var resumen = resumenApartadoParaVenta(apartado);
        var prev = ventaPrevia || {};
        var campos = {
            fechaRaw: String(pago.fechaRaw || '').trim() || prev.fechaRaw || fechaTextoHoyVentas(),
            nombre: prev.nombre || resumen.nombre,
            tipo: prev.tipo || resumen.tipo,
            precio: monto,
            talla: prev.talla || resumen.talla,
            color: prev.color || resumen.color,
            segmento: prev.segmento || resumen.segmento,
            cliente: prev.cliente || (apartado && apartado.cliente) || '',
            vendedor: String(pago.vendedor || '').trim(),
            cuenta: String(pago.cuenta || '').trim(),
            redSocial: prev.redSocial || (apartado && apartado.redSocial) || '',
            link: linkConPrecioOriginal(
                prev.link || (apartado && apartado.link) || '',
                monto,
                precioOriginalDeApartado(apartado)
            ),
            telefono: prev.telefono || (apartado && apartado.telefono) || ''
        };
        return actualizarVentaLinea(ventaId, campos).then(function (res) {
            if (!res || res.ok === false) {
                return { ok: false, error: (res && res.error) || 'No se pudo actualizar la venta.' };
            }
            return { ok: true, venta: res.venta, ventaId: ventaId, soloLocal: !!res.soloLocal };
        });
    }

    function idsVentasAbonosApartado(apartado) {
        apartado = apartado || {};
        var ids = {};
        var usados = {};
        if (global.ObebeApartadosStore && ObebeApartadosStore.getAll) {
            ObebeApartadosStore.getAll().forEach(function (ap) {
                if (!ap || ap.id === apartado.id) return;
                (ap.pagos || []).forEach(function (p) {
                    var otro = parseInt(p && p.ventaId, 10);
                    if (otro) usados[otro] = true;
                });
            });
        }
        var pagos = apartado.pagos || [];
        var sueltos = [];
        pagos.forEach(function (p) {
            var id = parseInt(p && p.ventaId, 10);
            if (id) ids[id] = true;
            else sueltos.push(p);
        });
        var nombre = norm(resumenApartadoParaVenta(apartado).nombre);
        var cli = norm(apartado.cliente);
        sueltos.forEach(function (p) {
            var monto = parseNum(p.monto);
            var fecha = norm(p.fechaRaw);
            var hit = (estado.ventas || []).find(function (v) {
                if (!v || norm(v.tipo) !== 'apartado') return false;
                var vid = parseInt(v.filaSheet, 10);
                if (!vid || ids[vid] || usados[vid]) return false;
                if (cli && norm(v.cliente) !== cli) return false;
                if (nombre && norm(v.nombre) !== nombre) return false;
                if (Math.abs(parseNum(v.precio) - monto) >= 0.01) return false;
                return !fecha || norm(v.fechaRaw) === fecha;
            });
            if (hit) ids[parseInt(hit.filaSheet, 10)] = true;
        });
        return Object.keys(ids).map(function (k) { return parseInt(k, 10); }).filter(function (n) { return n > 0; });
    }

    function eliminarAbonosDeApartado(apartado) {
        var ids = idsVentasAbonosApartado(apartado);
        if (!ids.length) return Promise.resolve({ ok: true, deleted: 0 });
        var chain = Promise.resolve();
        var deleted = 0;
        var error = '';
        ids.forEach(function (id) {
            chain = chain.then(function () {
                if (error) return null;
                return eliminarVentaLinea(id, { ajustarStock: false }).then(function (res) {
                    if (!res || res.ok === false) {
                        var msg = (res && res.error) || '';
                        if (/no encontrada/i.test(msg)) return null;
                        error = msg || 'No se pudo quitar un abono de ventas.';
                        return null;
                    }
                    deleted += 1;
                    return null;
                }, function (err) {
                    var msg = (err && err.message) || String(err || '');
                    if (/no encontrada/i.test(msg)) return null;
                    error = msg || 'No se pudo quitar un abono de ventas.';
                    return null;
                });
            });
        });
        return chain.then(function () {
            if (error) return { ok: false, error: error, deleted: deleted };
            return { ok: true, deleted: deleted };
        }).catch(function (e) {
            return { ok: false, error: (e && e.message) || String(e), deleted: deleted };
        });
    }

    function tsOrdenVenta(v) {
        var raw = String((v && v.fechaRaw) || '').trim();
        var m = raw.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
        if (m) {
            var y = parseInt(m[3], 10);
            if (y < 100) y += 2000;
            var desdeRaw = new Date(y, parseInt(m[2], 10) - 1, parseInt(m[1], 10), 12).getTime();
            if (!isNaN(desdeRaw)) return desdeRaw;
        }
        if (v && v.fechaIso) {
            var t = new Date(String(v.fechaIso).slice(0, 10) + 'T12:00:00').getTime();
            if (!isNaN(t)) return t;
        }
        return 0;
    }

    function ordenarVentasPorFecha(list) {
        return (list || []).slice().sort(function (a, b) {
            var d = tsOrdenVenta(b) - tsOrdenVenta(a);
            if (d) return d;
            return (parseInt(b.filaSheet, 10) || 0) - (parseInt(a.filaSheet, 10) || 0);
        });
    }

    function filtrarVentas(ventas, query) {
        var base = (ventas || []).filter(esLineaVentaRetail);
        query = norm(query);
        if (query) {
            base = base.filter(function (v) {
                var blob = [
                    v.nombre, v.tipo, v.talla, v.color, v.segmento, v.cliente,
                    v.vendedor, v.cuenta, v.redSocial, v.link, v.telefono,
                    v.fechaRaw, v.fechaIso, String(v.filaSheet || '')
                ].join(' ').toLowerCase();
                return blob.indexOf(query) >= 0;
            });
        }
        return ordenarVentasPorFecha(base);
    }

    function formatoMoney(n) {
        return '$' + (Math.round(n * 100) / 100).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    }

    function formatoFecha(iso, raw) {
        if (iso) {
            var p = iso.split('-');
            return p[2] + '/' + p[1] + '/' + p[0];
        }
        return raw || '—';
    }

    function topEntries(obj, n, byCount) {
        return Object.keys(obj).map(function (k) {
            return { key: k, val: obj[k] };
        }).sort(function (a, b) { return b.val - a.val; }).slice(0, n || 5);
    }

    function filasPorRef(ref) {
        var n = parseInt(ref, 10);
        if (!n) return [];
        return (estado.filas || []).filter(function (f) { return f.ref === n; });
    }

    function refParaArticulo(obj) {
        obj = obj || {};
        var directo = parseInt(obj.ref, 10);
        if (directo > 0) return directo;
        if (obj.fila && parseInt(obj.fila.ref, 10) > 0) return parseInt(obj.fila.ref, 10);

        var fromLink = parseRefMetaDesdeLink(obj.link || obj.linkVisible || '');
        if (fromLink > 0) return fromLink;

        var dbId = parseInt(obj.inventarioDbId, 10) || 0;
        if (!dbId) {
            var stockMeta = metaStockDesdeLinkVenta(obj.link || '');
            if (stockMeta) dbId = stockMeta.inventarioId;
        }
        if (dbId) {
            var porId = filaInventarioPorDbId(dbId);
            if (porId) {
                var refId = parseInt(porId.ref, 10) || parseRef(porId.celdas && porId.celdas[0]);
                if (refId > 0) return refId;
            }
        }

        var nombre = obj.nombre || obj.nombreMostrar || obj.nombreSheet || '';
        var hit = buscarFilaInventarioPorVenta(nombre, obj.talla, obj.color);
        if (hit) {
            var refHit = parseInt(hit.ref, 10) || parseRef(hit.celdas && hit.celdas[0]);
            if (refHit > 0) return refHit;
        }
        return 0;
    }

    function htmlRef(ref) {
        var n = parseInt(ref, 10);
        if (!n) return '';
        return '<span class="admin-ref">Ref ' + n + '</span>';
    }

    global.ObebeAdminData = {
        cargarInventario: cargarInventario,
        liberarApartadosMayoreoHuerfanos: liberarApartadosMayoreoHuerfanos,
        programarLiberarApartadosMayoreo: programarLiberarApartadosMayoreo,
        liberarApartadosMayoreoAhora: liberarApartadosMayoreoAhora,
        liberarApartadosPedidoVendido: liberarApartadosPedidoVendido,
        snapshotInventarioCacheLocal: snapshotInventarioCacheLocal,
        cargarVentas: cargarVentas,
        calcularPerfilesClientes: calcularPerfilesClientes,
        snapshotVentasCacheLocal: snapshotVentasCacheLocal,
        VENTAS_ETIQUETAS: VENTAS_ETIQUETAS,
        cargarMayoreo: cargarMayoreo,
        cargarTodo: cargarTodo,
        cargarSoloMayoreo: cargarSoloMayoreo,
        filtrarLineasPorClienteMayoreo: filtrarLineasPorClienteMayoreo,
        enriquecerLineasMayoreoImagenes: enriquecerLineasMayoreoImagenes,
        imagenParaLineaMayoreo: function (linea, filasInventario) {
            var mapa = construirMapaImagenesInventario(filasInventario);
            return resolverImagenMayoreo(linea, mapa, filasInventario);
        },
        filtrarFilas: filtrarFilas,
        filasPorRef: filasPorRef,
        refParaArticulo: refParaArticulo,
        linkConMetaRef: linkConMetaRef,
        htmlRef: htmlRef,
        filtrarVentas: filtrarVentas,
        listarHistoricoInventario: listarHistoricoInventario,
        filtrarHistoricoBd: filtrarHistoricoBd,
        calcularDashboardHistoricoInventario: calcularDashboardHistoricoInventario,
        timestampAgotadoFila: timestampAgotadoFila,
        sincronizarHistoricoInventario: sincronizarHistoricoInventario,
        purgarHistoricoPorFilas: purgarHistoricoPorFilas,
        eliminarFilasApartadoInventarioSinHistorico: eliminarFilasApartadoInventarioSinHistorico,
        descontarStockPedidoMayoreo: descontarStockPedidoMayoreo,
        revertirStockPedidoMayoreo: revertirStockPedidoMayoreo,
        revertirStockItemsPedidoMayoreo: revertirStockItemsPedidoMayoreo,
        aplicarStockPendientePedidosMayoreo: aplicarStockPendientePedidosMayoreo,
        registrarVentasDesdePedidoMayoreo: registrarVentasDesdePedidoMayoreo,
        eliminarVentasDePedidoMayoreo: eliminarVentasDePedidoMayoreo,
        asegurarInventarioPedidoMayoreoSiHay: asegurarInventarioPedidoMayoreoSiHay,
        ventasNecesitanSincronizarIds: ventasNecesitanSincronizarIds,
        sincronizarVentasParaEdicion: sincronizarVentasParaEdicion,
        cargarGastos: cargarGastos,
        calcularResumenGastos: calcularResumenGastos,
        filtrarGastos: filtrarGastos,
        gastoCamposDesdeObj: gastoCamposDesdeObj,
        crearGastoOperativo: crearGastoOperativo,
        actualizarGastoOperativo: actualizarGastoOperativo,
        eliminarGastoOperativo: eliminarGastoOperativo,
        limpiarVentasNegativasEnVentas: limpiarVentasNegativasEnVentas,
        aplicarBajaStockMayoreoCollegiateHoodie: aplicarBajaStockMayoreoCollegiateHoodie,
        revertirOfertaSemanalMenosDiezAutoUnaVez: revertirOfertaSemanalMenosDiezAutoUnaVez,
        limpiarOfertaSemanalYUnaVez: limpiarOfertaSemanalYUnaVez,
        calcularResumen: calcularResumen,
        calcularResumenVentas: calcularResumenVentas,
        ventasPorMes: ventasPorMes,
        ventasPorSemana: ventasPorSemana,
        ventasPorAnio: ventasPorAnio,
        calcularPerfilesClientes: calcularPerfilesClientes,
        actualizarContactoCliente: actualizarContactoCliente,
        filtrarClientes: filtrarClientes,
        calcularClientesMayoreo: calcularClientesMayoreo,
        calcularResumenMayoreo: calcularResumenMayoreo,
        filtrarLineasMayoreo: filtrarLineasMayoreo,
        esClienteSoloMayoreo: esClienteSoloMayoreo,
        CLIENTE_MAYOREO_DEFAULT: CLIENTE_MAYOREO_DEFAULT,
        getEstado: function () { return estado; },
        formatoMoney: formatoMoney,
        etiquetaCuentaVentas: etiquetaCuentaVentas,
        formatoFecha: formatoFecha,
        topEntries: topEntries,
        etiquetaRangoSemana: etiquetaRangoSemana,
        etiquetaDia: etiquetaDia,
        etiquetaMesActual: etiquetaMesActual,
        INVENTARIO_NUM_COLS: INVENTARIO_NUM_COLS,
        inventarioHeaders: inventarioHeaders,
        colLetter: colLetter,
        urlProductoWeb: function (r) {
            if (!r.ref) return '../productos.html';
            var cat = r.segmento === 'Mujer' ? 'Mujer' : 'Hombre';
            return '../producto.html?id=' + encodeURIComponent(r.ref) + '&categoria=' + encodeURIComponent(cat);
        },
        idFilaInventario: idFilaInventario,
        idInventarioParaBorrado: idInventarioParaBorrado,
        buscarFilaInventarioPorSheetOId: buscarFilaInventarioPorSheetOId,
        buscarFilaInventarioPorRef: buscarFilaInventarioPorRef,
        refApartadaPedidoMayoreoSiHay: refApartadaPedidoMayoreoSiHay,
        marcarRestockManualRef: marcarRestockManualRef,
        filaSheetInventario: filaSheetInventario,
        precioVentaRetailFila: precioVentaRetailFila,
        esOfertaSemanalFila: esOfertaSemanalFila,
        errorVentasParaUi: errorVentasParaUi,
        stockDisponibleConEntregas: stockDisponibleConEntregas,
        crearEntregaProgramada: crearEntregaProgramada,
        crearEntregaTrasVenta: crearEntregaTrasVenta,
        actualizarEntregaProgramada: actualizarEntregaProgramada,
        resolverFilaItemEntrega: resolverFilaItemEntrega,
        listarHistoricoEntregas: listarHistoricoEntregas,
        borrarEntregaDelRegistro: borrarEntregaDelRegistro,
        completarEntregaProgramada: completarEntregaProgramada,
        cancelarEntregaProgramada: cancelarEntregaProgramada,
        listarEntregasAdmin: listarEntregasAdmin,
        etiquetaMetodoPagoEntrega: etiquetaMetodoPagoEntrega,
        registrarVentaRetail: registrarVentaRetail,
        actualizarVentaLinea: actualizarVentaLinea,
        eliminarVentaLinea: eliminarVentaLinea,
        ventaDebeDevolverStock: ventaDebeDevolverStock,
        ventaDevuelveASucursal: ventaDevuelveASucursal,
        crearVentaLineaManual: crearVentaLineaManual,
        registrarAbonoApartado: registrarAbonoApartado,
        editarAbonoApartado: editarAbonoApartado,
        eliminarAbonosDeApartado: eliminarAbonosDeApartado,
        resumenApartadoParaVenta: resumenApartadoParaVenta,
        buscarFilaInventarioApartado: buscarFilaInventarioApartado,
        recibirPrendaApartadoEnInventario: recibirPrendaApartadoEnInventario,
        entregarPrendaApartadoInventario: entregarPrendaApartadoInventario,
        aplicarStockApartado: aplicarStockApartado,
        ventaCamposDesdeObj: ventaCamposDesdeObj,
        edicionVentasHabilitada: edicionVentasHabilitada,
        actualizarStockFila: actualizarStockFila,
        listarSucursalesInventario: listarSucursalesInventario,
        definicionSucursalInventario: definicionSucursalInventario,
        trasladarInventarioASucursal: trasladarInventarioASucursal,
        trasladarLoteInventarioASucursal: trasladarLoteInventarioASucursal,
        devolverStockAlQuitarLineaSucursal: devolverStockAlQuitarLineaSucursal,
        resolverFilaLineaSucursal: resolverFilaLineaSucursal,
        registrarVentasDesdeSucursal: registrarVentasDesdeSucursal,
        apiAdminScript: apiAdminScript,
        appsScriptConfigurado: appsScriptConfigurado,
        escrituraLocalHabilitada: escrituraLocalHabilitada,
        leerPendienteSync: leerPendienteSync,
        usarSupabase: usarSupabase,
        supabaseListo: supabaseListo,
        migrarDesdeGoogleSheets: migrarDesdeGoogleSheets,
        importarSoloVentasDesdeGoogle: importarSoloVentasDesdeGoogle,
        probarConexionSupabase: probarConexionSupabase,
        fetchTextoHoja: fetchTextoHoja,
        normalizarMarca: normalizarMarca,
        unificarMarcaGymSharkCelda: unificarMarcaGymSharkCelda,
        urlImagenFilaInventario: urlImagenFilaInventario,
        candidatosImagenInventarioAdmin: candidatosImagenInventarioAdmin,
        candidatosUrlImagenAdmin: candidatosUrlImagenAdmin,
        normalizarRutaImagenAdmin: normalizarRutaImagenAdmin,
        INVENTARIO_COLS_VISTA: columnasVistaInventario().length,
        urlsFotosComprasEtiquetadas: urlsFotosComprasEtiquetadas,
        urlsFotosTiendaObebe: urlsFotosTiendaObebe,
        urlsFotosTiendaDesdeRefFila: urlsFotosTiendaDesdeRefFila,
        candidatosSegundaFotoDesdeUrl: candidatosSegundaFotoDesdeUrl,
        refEsEtiquetadaMujer: refEsEtiquetadaMujer,
        segmentoEtiquetadaRef: segmentoEtiquetadaRef,
        filaInventarioDesdeComprasCeldas: filaInventarioDesdeComprasCeldas,
        idsBorrarInventarioPorRefs: idsBorrarInventarioPorRefs,
        combinarInventarioConComprasEarly: combinarInventarioConComprasEarly,
        filtrarFilasSinApartadasMayoreo: filtrarFilasSinApartadasMayoreo,
        repararInventarioObebeApartadosPedidoMayoreo: repararInventarioObebeApartadosPedidoMayoreo,
        sincronizarInventarioConPedidosMayoreo: sincronizarInventarioConPedidosMayoreo,
        asegurarStockCeroRefsSiHayMayoreo: asegurarStockCeroRefsSiHayMayoreo,
        refDeFilaInventario: refDeFilaInventario,
        columnasVistaInventario: columnasVistaInventario,
        idxInventario: idxInventario,
        combinarEncabezadosInventario: combinarEncabezadosInventario,
        encabezadosInventarioActuales: encabezadosInventarioActuales,
        precioPedidoMayoreo: precioPedidoMayoreo,
        precioVistaCatalogoMayoreo: precioVistaCatalogoMayoreo,
        etiquetaTierPedido: etiquetaTierPedido,
        esProductoMayoreo50: esProductoMayoreo50,
        formatoFechaLarga: function (isoOrMs) {
            if (isoOrMs == null || isoOrMs === '') return '—';
            var d;
            if (typeof isoOrMs === 'number') d = new Date(isoOrMs);
            else {
                var p = String(isoOrMs).split('-');
                if (p.length === 3) d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
                else d = new Date(isoOrMs);
            }
            if (isNaN(d.getTime())) return '—';
            return d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        }
    };
})(window);
