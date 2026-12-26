(function (global) {
    'use strict';

    /* Un paquete (blob) aislado por cliente de mayoreo: mayoreo_<clave>. NATY = 'naty'. */
    var MODULE_KEY = 'mayoreo_naty';
    var KEY_LINEAS = 'obebe_mayoreo_lineas_v1';
    var KEY_VENTAS = 'obebe_mayoreo_ventas_v1';
    var KEY_PEDIDOS = 'obebe_mayoreo_pedidos_v1';
    var KEY_PEDIDOS_ELIMINADOS = 'obebe_mayoreo_pedidos_eliminados_v1';
    var KEY_META = 'obebe_mayoreo_meta_v1';
    var KEY_CLIENTES_REG = 'obebe_mayoreo_clientes_registrados_v1';
    var CLAVE_RE = /^[a-z0-9]{2,24}$/;

    function normKey(k) {
        return String(k == null ? '' : k).trim().toLowerCase();
    }

    function moduleKeyDe(k) { return 'mayoreo_' + normKey(k); }
    function packIdDe(k) { return 'obebe-mayoreo-pack-' + normKey(k); }
    function keyMetaComprDe(k) { return 'obebe_mayoreo_meta_compradores_' + normKey(k); }

    var pushTimer = null;
    var aplicandoRemoto = 0;
    var colaNubeMayoreo = Promise.resolve();

    function enColaNubeMayoreo(fn) {
        var ejecutar = colaNubeMayoreo.then(function () { return fn(); });
        colaNubeMayoreo = ejecutar.catch(function () { return null; });
        return ejecutar;
    }

    function canSync() {
        return !!(global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.canSync &&
            ObebeAdminModulosCloud.canSync());
    }

    function leerJson(key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return fallback;
            return JSON.parse(raw);
        } catch (e) {
            return fallback;
        }
    }

    function guardarJson(key, data) {
        try {
            localStorage.setItem(key, JSON.stringify(data));
            return true;
        } catch (e) {
            return false;
        }
    }

    function tsItem(item) {
        if (!item) return 0;
        return item.actualizadoEn || item.revisadoEn || item.creadoEn ||
            item.importadoEn || item.ventaRetailRegistradaEn || 0;
    }

    function cuentaItemsPedido(p) {
        return (p && p.items && p.items.length) ? p.items.length : 0;
    }

    var PEDIDO_NATY_2_ID = 'mp-naty-pedido-20261029';
    var PEDIDO_NATY_LEGACY_ID = 'mp-naty-pedido-20261017';
    var FECHA_PEDIDO_NATY_2 = '2026-10-29';

    function normClienteKey(s) {
        return String(s || '').trim().toLowerCase() || 'naty';
    }

    function unidadesPedidoPack(p) {
        if (!p) return 0;
        var u = parseInt(p.unidades, 10);
        if (!isNaN(u) && u > 0) return u;
        return (p.items || []).reduce(function (s, it) {
            return s + (it.cantidad || 1);
        }, 0);
    }

    function fechaPedidoIsoMs(ms) {
        var d = new Date(ms || 0);
        if (isNaN(d.getTime())) return '';
        var y = d.getFullYear();
        var m = d.getMonth() + 1;
        var day = d.getDate();
        return y + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
    }

    /** Misma regla que en pedidos-store: un solo lote 29/10 en el pack de sync. */
    function pedidosSinDuplicadoNaty2910(pedidos) {
        pedidos = Array.isArray(pedidos) ? pedidos.slice() : [];
        var idxCanon = pedidos.findIndex(function (p) { return p.id === PEDIDO_NATY_2_ID; });
        var canon = idxCanon >= 0 ? pedidos[idxCanon] : null;
        var uCanon = unidadesPedidoPack(canon);
        if (!canon || uCanon < 1) return pedidos;
        return pedidos.filter(function (p) {
            if (p.id === PEDIDO_NATY_2_ID || p.id === PEDIDO_NATY_LEGACY_ID) return true;
            if (p.estado === 'combinado') return true;
            if (normClienteKey(p.clienteKey) !== 'naty') return true;
            if (fechaPedidoIsoMs(p.creadoEn) !== FECHA_PEDIDO_NATY_2) return true;
            var u = unidadesPedidoPack(p);
            return !(u >= 12 && u <= 25 && Math.abs(u - uCanon) <= 3);
        });
    }

    function tsPedidoMayoreo(p) {
        if (!p) return 0;
        var t = Math.max(
            Number(p.pedidoActualizadoEn || 0),
            Number(p.clienteEditadoEn || 0),
            Number(p.obebeEditadoEn || 0)
        );
        if (t > 0) return t;
        var leg = Math.max(Number(p.revisadoEn || 0), Number(p.creadoEn || 0));
        if (p.ventaRetailRegistradaEn) {
            leg = Math.max(leg, Number(p.ventaRetailRegistradaEn));
        }
        (p.items || []).forEach(function (it) {
            leg = Math.max(leg, Number(it.actualizadoEn || 0));
        });
        return leg;
    }

    function elegirPedidoMayoreo(prev, next) {
        if (!prev) return next;
        if (!next) return prev;
        /* Venta retail confirmada gana siempre sobre un borrador local más reciente. */
        if (next.ventaRetailRegistradaEn && !prev.ventaRetailRegistradaEn) return next;
        if (prev.ventaRetailRegistradaEn && !next.ventaRetailRegistradaEn) return prev;
        var tPrev = tsPedidoMayoreo(prev);
        var tNext = tsPedidoMayoreo(next);
        if (tNext > tPrev) return next;
        if (tPrev > tNext) return prev;
        /* A igual ts no preferir más unidades (inflaba pedidos con ítems duplicados). */
        return cuentaItemsPedido(next) <= cuentaItemsPedido(prev) ? next : prev;
    }

    function claveItemPedidoMayoreo(it) {
        if (!it) return '';
        var ref = String(parseInt(it.ref, 10) || 0);
        var nom = String(it.nombre || '').trim().toLowerCase();
        var talla = String(it.talla || '').trim().toLowerCase();
        var color = String(it.color || '').trim().toLowerCase();
        var marca = String(it.marca || '').trim().toLowerCase();
        if (ref !== '0' || nom) {
            return ['c', ref, nom, talla, color, marca].join('::');
        }
        if (it.inventarioId) return 'inv::' + it.inventarioId;
        if (it.itemId) return 'id::' + it.itemId;
        return '';
    }

    function fusionarItemsPedidoMayoreo(aItems, bItems) {
        var map = Object.create(null);
        function poner(it) {
            if (!it) return;
            var id = claveItemPedidoMayoreo(it);
            if (!id) id = 'x::' + Math.random().toString(36).slice(2, 9);
            var prev = map[id];
            if (!prev) {
                map[id] = Object.assign({}, it);
                return;
            }
            var out = Object.assign({}, prev, it);
            out.cantidad = Math.max(
                parseInt(prev.cantidad, 10) || 1,
                parseInt(it.cantidad, 10) || 1
            );
            if (prev.disponibilidad === 'si' || it.disponibilidad === 'si') {
                out.disponibilidad = 'si';
            } else if (prev.disponibilidad === 'no' || it.disponibilidad === 'no') {
                out.disponibilidad = 'no';
            }
            if (prev.stockObebeAplicado || it.stockObebeAplicado) out.stockObebeAplicado = true;
            if (prev.itemId && !out.itemId) out.itemId = prev.itemId;
            map[id] = out;
        }
        (aItems || []).forEach(poner);
        (bItems || []).forEach(poner);
        return Object.keys(map).map(function (k) { return map[k]; });
    }

    /** Une dos versiones del mismo pedido sin perder venta/inventario confirmados. */
    function fusionarDosPedidosMayoreo(prev, next) {
        if (!prev) return next;
        if (!next) return prev;
        var base = elegirPedidoMayoreo(prev, next);
        var other = base === prev ? next : prev;
        var out = Object.assign({}, base);
        if (other.ventaRetailRegistradaEn) {
            if (!out.ventaRetailRegistradaEn) {
                out.ventaRetailRegistradaEn = other.ventaRetailRegistradaEn;
            } else {
                out.ventaRetailRegistradaEn = Math.min(
                    Number(out.ventaRetailRegistradaEn),
                    Number(other.ventaRetailRegistradaEn)
                );
            }
        }
        if (other.inventarioAplicado) {
            out.inventarioAplicado = true;
            out.inventarioAplicadoEn = Math.max(
                Number(out.inventarioAplicadoEn || 0),
                Number(other.inventarioAplicadoEn || 0)
            ) || other.inventarioAplicadoEn || Date.now();
        }
        if (other.inventarioUnidadesAplicadas != null) {
            out.inventarioUnidadesAplicadas = Math.max(
                Number(out.inventarioUnidadesAplicadas || 0),
                Number(other.inventarioUnidadesAplicadas || 0)
            );
        }
        if (other.stockInventarioObebeAplicado) out.stockInventarioObebeAplicado = true;
        if (other.estado === 'revisado' && out.estado !== 'cancelado') {
            out.estado = 'revisado';
            out.revisadoEn = Math.max(Number(out.revisadoEn || 0), Number(other.revisadoEn || 0)) ||
                out.revisadoEn || other.revisadoEn;
        }
        /* Artículos quitados por el cliente al editar: no se reponen desde la otra copia. */
        var lapidas = Object.assign({}, other.itemsEliminados || {}, base.itemsEliminados || {});
        out.itemsEliminados = lapidas;
        function sinEliminados(arr) {
            return (arr || []).filter(function (it) {
                return !(it && it.itemId && lapidas[it.itemId]);
            });
        }
        out.items = fusionarItemsPedidoMayoreo(sinEliminados(base.items), sinEliminados(other.items));
        if (out.id === PEDIDO_NATY_LEGACY_ID &&
            global.ObebeMayoreoPedidosStore &&
            typeof ObebeMayoreoPedidosStore.colapsarItemsMismoArticulo === 'function') {
            out.items = ObebeMayoreoPedidosStore.colapsarItemsMismoArticulo(out.items);
        }
        var u = 0;
        (out.items || []).forEach(function (it) {
            u += parseInt(it.cantidad, 10) || 1;
        });
        out.unidades = u;
        out.pedidoActualizadoEn = Math.max(
            Number(out.pedidoActualizadoEn || 0),
            Number(other.pedidoActualizadoEn || 0),
            Number(out.ventaRetailRegistradaEn || 0),
            Number(other.ventaRetailRegistradaEn || 0)
        );
        return out;
    }

    function fusionarPorId(localArr, cloudArr) {
        var map = Object.create(null);
        function poner(item) {
            if (!item || !item.id) return;
            var prev = map[item.id];
            map[item.id] = fusionarDosPedidosMayoreo(prev, item);
        }
        (localArr || []).forEach(poner);
        (cloudArr || []).forEach(poner);
        return Object.keys(map).map(function (id) { return map[id]; });
    }

    /** Timestamp de línea de inventario mayoreo (no usar lógica de pedidos). */
    function tsLineaMayoreo(l) {
        if (!l) return 0;
        return Math.max(
            Number(l.actualizadoEn || 0),
            Number(l.importadoEn || 0)
        );
    }

    function elegirLineaMayoreo(prev, next) {
        if (!prev) return next;
        if (!next) return prev;
        var tPrev = tsLineaMayoreo(prev);
        var tNext = tsLineaMayoreo(next);
        if (tNext > tPrev) return next;
        if (tPrev > tNext) return prev;
        var cPrev = Number(prev.cantidad || 0);
        var cNext = Number(next.cantidad || 0);
        if (cNext !== cPrev) return cNext > cPrev ? next : prev;
        /* Empate: conservar la que ya estaba (local se fusiona primero → no pisar stock nuevo). */
        return prev;
    }

    function fusionarLineasMayoreo(localArr, cloudArr) {
        var map = Object.create(null);
        function poner(item) {
            if (!item || !item.id) return;
            var prev = map[item.id];
            map[item.id] = elegirLineaMayoreo(prev, item);
        }
        (localArr || []).forEach(poner);
        (cloudArr || []).forEach(poner);
        return Object.keys(map).map(function (id) { return map[id]; });
    }

    function fusionarObj(localO, cloudO) {
        var out = Object.assign({}, cloudO || {});
        Object.keys(localO || {}).forEach(function (k) {
            var loc = localO[k];
            var rem = out[k];
            if (k === 'ventasEliminadas' || k === 'ventasEliminadasHuellas' || k === 'lineasEliminadas') return;
            if (!rem || typeof loc !== 'object' || typeof rem !== 'object') {
                out[k] = loc;
                return;
            }
            var tLoc = Number(loc.ultimaActualizacionStock || loc.actualizadoEn || 0);
            var tRem = Number(rem.ultimaActualizacionStock || rem.actualizadoEn || 0);
            out[k] = tLoc >= tRem ? loc : rem;
        });
        return out;
    }

    function fusionarVentasEliminadas(localMap, cloudMap) {
        var out = Object.assign({}, cloudMap || {});
        Object.keys(localMap || {}).forEach(function (id) {
            var tL = Number(localMap[id]) || 0;
            var tC = Number(out[id]) || 0;
            out[id] = Math.max(tL, tC);
        });
        return out;
    }

    function huellaVentaPack(v) {
        if (!v) return '';
        var l0 = (v.lineas && v.lineas[0]) || {};
        function norm(s) { return String(s || '').trim().toLowerCase(); }
        return [
            norm(v.clienteKey || 'naty'),
            String(v.fechaIso || ''),
            norm(v.comprador),
            norm(l0.nombre),
            norm(l0.talla),
            String(l0.cantidad || 1)
        ].join('::');
    }

    function ventaBorradaEnMeta(v, ventasEliminadas, huellasElim) {
        if (!v) return true;
        var tDel = Number((ventasEliminadas || {})[v.id]) || 0;
        if (tDel && tsVentaMayoreo(v) <= tDel) return true;
        var hu = huellaVentaPack(v);
        if (hu && huellasElim && huellasElim[hu]) {
            var tH = Number(huellasElim[hu]) || 0;
            if (tH && tsVentaMayoreo(v) <= tH) return true;
        }
        return false;
    }

    function tsVentaMayoreo(v) {
        if (!v) return 0;
        return Number(v.actualizadoEn || v.editadoEn || v.creadoEn || 0);
    }

    function fusionarVentasMayoreo(localVentas, cloudVentas, ventasEliminadas, huellasElim) {
        ventasEliminadas = ventasEliminadas || {};
        huellasElim = huellasElim || {};
        var map = Object.create(null);
        function poner(v) {
            if (!v || !v.id) return;
            if (ventaBorradaEnMeta(v, ventasEliminadas, huellasElim)) return;
            var prev = map[v.id];
            if (!prev) {
                map[v.id] = v;
                return;
            }
            map[v.id] = tsVentaMayoreo(v) >= tsVentaMayoreo(prev) ? v : prev;
        }
        (localVentas || []).forEach(poner);
        (cloudVentas || []).forEach(poner);
        return Object.keys(map).map(function (id) { return map[id]; });
    }

    /** true cuando la sesión es un cliente de mayoreo (NATY): no es dueño de la lista early. */
    function esSesionMayoreoCliente() {
        try {
            var ses = global.ObebeAdminAuth && ObebeAdminAuth.leerSesion ? ObebeAdminAuth.leerSesion() : null;
            return !!(ses && ses.user && ObebeAdminAuth.esMayoreoCliente &&
                ObebeAdminAuth.esMayoreoCliente(ses.user));
        } catch (e) {
            return false;
        }
    }

    /** Clave del cliente de la sesión de mayoreo ('' si es OBEBE admin). */
    function claveSesionMayoreo() {
        try {
            var ses = global.ObebeAdminAuth && ObebeAdminAuth.leerSesion ? ObebeAdminAuth.leerSesion() : null;
            if (!ses || !ses.user || !ObebeAdminAuth.esMayoreoCliente(ses.user)) return '';
            return normKey(ses.user.clienteMayoreo) || 'naty';
        } catch (e) {
            return '';
        }
    }

    /** Clientes de mayoreo registrados (solo OBEBE los conoce): [{ clave, nombre }]; NATY siempre incluida. */
    function leerClientesRegistradosDetalle() {
        var arr = leerJson(KEY_CLIENTES_REG, []);
        var out = [{ clave: 'naty', nombre: 'NATY' }];
        (Array.isArray(arr) ? arr : []).forEach(function (it) {
            var k = normKey(it && it.clave);
            if (!CLAVE_RE.test(k) || out.some(function (o) { return o.clave === k; })) return;
            out.push({ clave: k, nombre: String(it.nombre || k).trim() || k });
        });
        return out;
    }

    function leerClientesRegistrados() {
        return leerClientesRegistradosDetalle().map(function (c) { return c.clave; });
    }

    function guardarClientesRegistrados(usuarios) {
        var out = [];
        (usuarios || []).forEach(function (u) {
            var k = normKey(u && u.clienteKey);
            if (!CLAVE_RE.test(k) || k === 'naty' || out.some(function (o) { return o.clave === k; })) return;
            out.push({ clave: k, nombre: String(u.nombre || k).trim() || k });
        });
        guardarJson(KEY_CLIENTES_REG, out);
        return leerClientesRegistradosDetalle();
    }
    /** Claves que esta sesión sincroniza: la propia (cliente) o todas las registradas (OBEBE). */
    function clavesObjetivo() {
        var propia = claveSesionMayoreo();
        return propia ? [propia] : leerClientesRegistrados();
    }

    function claveDeLinea(l) {
        return normKey(l && (l.clienteKey || l.cliente)) || 'naty';
    }

    function claveDeVenta(v) {
        return normKey(v && v.clienteKey) || 'naty';
    }

    function claveDePedido(p) {
        return normKey(p && p.clienteKey) || 'naty';
    }

    /** true si el id de tombstone puede pertenecer al cliente k (los ids con nombre llevan su clave al inicio). */
    function idTombstoneDe(id, k) {
        id = String(id || '');
        return id.indexOf('::') < 0 || id.indexOf(k + '::') === 0;
    }

    function filtrarMapaTombstones(map, k, soloPrefijo) {
        var out = {};
        Object.keys(map || {}).forEach(function (id) {
            var ok = soloPrefijo ? (String(id).indexOf(k + '::') === 0) : idTombstoneDe(id, k);
            if (ok) out[id] = map[id];
        });
        return out;
    }

    /** meta del cliente k: su propia entrada + lápidas (sin ids de otros clientes). */
    function metaParaCliente(metaAll, k) {
        metaAll = metaAll && typeof metaAll === 'object' ? metaAll : {};
        var out = {};
        if (metaAll[k] && typeof metaAll[k] === 'object') out[k] = metaAll[k];
        out.ventasEliminadas = Object.assign({}, metaAll.ventasEliminadas || {});
        out.pedidosEliminados = Object.assign({}, metaAll.pedidosEliminados || {});
        out.lineasEliminadas = filtrarMapaTombstones(metaAll.lineasEliminadas, k, false);
        out.ventasEliminadasHuellas = filtrarMapaTombstones(metaAll.ventasEliminadasHuellas, k, true);
        return out;
    }

    function comprasEarlyDesdeStore() {
        var Store = global.ObebeComprasStore;
        if (!Store || !Store.getAll) return [];
        return Store.getAll().filter(function (c) {
            if (!c || !c.earlyAccess || c.enTienda) return false;
            /* Lo apartado en Compras (AA/AB) no se publica en early access. */
            if (c.apartadoManual) return false;
            var celdas = c.celdas || [];
            if (String(celdas[26] || '').trim() || String(celdas[27] || '').trim()) return false;
            return true;
        });
    }

    function tsEarlyClearLocal() {
        try {
            var n = parseInt(localStorage.getItem('obebe_compras_early_clear_ts') || '0', 10);
            return isNaN(n) ? 0 : n;
        } catch (e) {
            return 0;
        }
    }

    function marcarEarlyClearLocal(ts) {
        try {
            localStorage.setItem('obebe_compras_early_clear_ts', String(ts || Date.now()));
        } catch (e) { /* ignore */ }
    }

    function tsEarlyLista(list) {
        var max = 0;
        (list || []).forEach(function (c) {
            if (!c) return;
            var t = Number(c.earlyAccessEn) || Number(c.actualizadoEn) || 0;
            if (t > max) max = t;
        });
        return max;
    }

    function elegirComprasEarly(localE, cloudE, cloudEn, localEn) {
        localE = Array.isArray(localE) ? localE : [];
        cloudE = Array.isArray(cloudE) ? cloudE : [];
        localEn = Number(localEn) || 0;
        cloudEn = Number(cloudEn) || 0;
        /* El timestamp de publicación/vaciado manda; no la longitud de la lista. */
        if (cloudEn > localEn) return { list: cloudE, en: cloudEn };
        if (localEn > cloudEn) return { list: localE, en: localEn };
        if (cloudE.length && !localE.length) return { list: cloudE, en: cloudEn || Date.now() };
        if (localE.length && !cloudE.length) return { list: localE, en: localEn || Date.now() };
        if (cloudE.length >= localE.length) return { list: cloudE, en: cloudEn || localEn || Date.now() };
        return { list: localE, en: localEn || cloudEn || Date.now() };
    }

    function leerPedidosEliminadosLocal() {
        var o = leerJson(KEY_PEDIDOS_ELIMINADOS, {});
        return o && typeof o === 'object' ? o : {};
    }

    function filtrarPedidosEliminados(pedidos, eliminados) {
        eliminados = eliminados || {};
        return (pedidos || []).filter(function (p) {
            return !(p && p.id && eliminados[String(p.id)]);
        });
    }

    function packDesdeLocal(k) {
        k = normKey(k) || 'naty';
        var metaAll = leerJson(KEY_META, {}) || {};
        var meta = metaParaCliente(metaAll, k);
        var eliminados = Object.assign(
            {},
            meta.pedidosEliminados,
            leerPedidosEliminadosLocal()
        );
        meta.pedidosEliminados = eliminados;
        var pack = {
            id: packIdDe(k),
            clienteKey: k,
            lineas: (leerJson(KEY_LINEAS, []) || []).filter(function (l) { return claveDeLinea(l) === k; }),
            ventas: (leerJson(KEY_VENTAS, []) || []).filter(function (v) { return claveDeVenta(v) === k; }),
            pedidos: filtrarPedidosEliminados(
                (leerJson(KEY_PEDIDOS, []) || []).filter(function (p) { return claveDePedido(p) === k; }),
                eliminados
            ),
            meta: meta,
            metaCompradores: leerJson(keyMetaComprDe(k), {}),
            actualizadoEn: Date.now()
        };
        var early = comprasEarlyDesdeStore();
        pack.comprasEarly = early;
        if (early.length) {
            /* No usar Date.now(): hinchaba localEn y bloqueaba early nuevo de la nube (Naty). */
            pack.comprasEarlyEn = tsEarlyLista(early) || 0;
        } else {
            var clearTs = tsEarlyClearLocal();
            if (clearTs) pack.comprasEarlyEn = clearTs;
        }
        return pack;
    }

    function packDesdePayload(arr, k) {
        k = normKey(k) || 'naty';
        if (!Array.isArray(arr)) return null;
        var hit = arr.find(function (x) {
            return x && (x.id === packIdDe(k) || x._modulo === moduleKeyDe(k));
        });
        if (!hit) return null;
        /* Defensa en profundidad: ignora cualquier dato que no sea de este cliente. */
        return {
            id: packIdDe(k),
            clienteKey: k,
            lineas: (Array.isArray(hit.lineas) ? hit.lineas : []).filter(function (l) { return claveDeLinea(l) === k; }),
            ventas: (Array.isArray(hit.ventas) ? hit.ventas : []).filter(function (v) { return claveDeVenta(v) === k; }),
            pedidos: (Array.isArray(hit.pedidos) ? hit.pedidos : []).filter(function (p) { return claveDePedido(p) === k; }),
            meta: hit.meta && typeof hit.meta === 'object' ? hit.meta : {},
            metaCompradores: hit.metaCompradores && typeof hit.metaCompradores === 'object'
                ? hit.metaCompradores : {},
            comprasEarly: Array.isArray(hit.comprasEarly) ? hit.comprasEarly : [],
            comprasEarlyEn: Number(hit.comprasEarlyEn) || 0,
            actualizadoEn: Number(hit.actualizadoEn) || 0
        };
    }

    function payloadParaCloud(pack) {
        pack.actualizadoEn = Date.now();
        return [pack];
    }

    function fusionarPacks(local, cloud) {
        if (!cloud) return local;
        if (!local) return cloud;
        var k = normKey(local.clienteKey || cloud.clienteKey) || 'naty';
        /* NATY nunca manda su lista early: la fuente de verdad es la que publica OBEBE. */
        var pickEarly = esSesionMayoreoCliente()
            ? {
                list: Array.isArray(cloud.comprasEarly) ? cloud.comprasEarly : [],
                en: Number(cloud.comprasEarlyEn) || 0
            }
            : elegirComprasEarly(
                local.comprasEarly,
                cloud.comprasEarly,
                cloud.comprasEarlyEn,
                local.comprasEarlyEn
            );
        var metaFus = fusionarObj(local.meta, cloud.meta);
        var ventasElim = fusionarVentasEliminadas(
            (local.meta && local.meta.ventasEliminadas) || null,
            (cloud.meta && cloud.meta.ventasEliminadas) || null
        );
        var huellasElim = fusionarVentasEliminadas(
            (local.meta && local.meta.ventasEliminadasHuellas) || null,
            (cloud.meta && cloud.meta.ventasEliminadasHuellas) || null
        );
        var lineasElim = fusionarVentasEliminadas(
            (local.meta && local.meta.lineasEliminadas) || null,
            (cloud.meta && cloud.meta.lineasEliminadas) || null
        );
        metaFus.lineasEliminadas = lineasElim;
        metaFus.ventasEliminadas = ventasElim;
        metaFus.ventasEliminadasHuellas = huellasElim;
        metaFus.pedidosEliminados = fusionarVentasEliminadas(
            (local.meta && local.meta.pedidosEliminados) || null,
            (cloud.meta && cloud.meta.pedidosEliminados) || null
        );
        var pedidosFus = pedidosSinDuplicadoNaty2910(fusionarPorId(local.pedidos, cloud.pedidos));
        pedidosFus = filtrarPedidosEliminados(pedidosFus, metaFus.pedidosEliminados);
        return {
            id: packIdDe(k),
            clienteKey: k,
            lineas: fusionarLineasMayoreo(local.lineas, cloud.lineas).filter(function (l) {
                /* Solo se descarta si la marca de borrado es más nueva que la línea (stock nuevo del mismo artículo sí entra). */
                return !(l && l.id && lineasElim[String(l.id)] &&
                    Number(lineasElim[String(l.id)]) >= tsLineaMayoreo(l));
            }),
            ventas: fusionarVentasMayoreo(local.ventas, cloud.ventas, ventasElim, huellasElim),
            pedidos: pedidosFus,
            meta: metaFus,
            metaCompradores: fusionarObj(local.metaCompradores, cloud.metaCompradores),
            comprasEarly: pickEarly.list,
            comprasEarlyEn: pickEarly.en,
            actualizadoEn: Math.max(local.actualizadoEn || 0, cloud.actualizadoEn || 0, Date.now())
        };
    }

    function aplicarPackLocal(pack) {
        if (!pack) return;
        aplicandoRemoto += 1;
        var pedidosAntes = '';
        try {
            pedidosAntes = localStorage.getItem(KEY_PEDIDOS) || '';
        } catch (e) { /* ignore */ }
        try {
            var k = normKey(pack.clienteKey) || 'naty';
            var metaPack = pack.meta || {};
            var eliminadosPack = Object.assign(
                {},
                leerPedidosEliminadosLocal(),
                (metaPack.pedidosEliminados && typeof metaPack.pedidosEliminados === 'object')
                    ? metaPack.pedidosEliminados : {}
            );
            metaPack.pedidosEliminados = eliminadosPack;
            guardarJson(KEY_PEDIDOS_ELIMINADOS, eliminadosPack);
            /* Solo se reemplaza lo de este cliente; lo de otros clientes (OBEBE) queda intacto. */
            var otrasLineas = (leerJson(KEY_LINEAS, []) || []).filter(function (l) { return claveDeLinea(l) !== k; });
            var otrasVentas = (leerJson(KEY_VENTAS, []) || []).filter(function (v) { return claveDeVenta(v) !== k; });
            var otrosPedidos = (leerJson(KEY_PEDIDOS, []) || []).filter(function (p) { return claveDePedido(p) !== k; });
            guardarJson(KEY_LINEAS, otrasLineas.concat(pack.lineas || []));
            guardarJson(KEY_VENTAS, otrasVentas.concat(pack.ventas || []));
            guardarJson(KEY_PEDIDOS, otrosPedidos.concat(
                filtrarPedidosEliminados(pack.pedidos || [], eliminadosPack)
            ));
            var metaLocalAll = leerJson(KEY_META, {}) || {};
            var metaNueva = Object.assign({}, metaLocalAll);
            if (metaPack[k]) metaNueva[k] = metaPack[k];
            ['ventasEliminadas', 'ventasEliminadasHuellas', 'lineasEliminadas', 'pedidosEliminados'].forEach(function (mk) {
                metaNueva[mk] = fusionarVentasEliminadas(metaLocalAll[mk] || null, metaPack[mk] || null);
            });
            guardarJson(KEY_META, metaNueva);
            guardarJson(keyMetaComprDe(k), pack.metaCompradores || {});
            if (esSesionMayoreoCliente() && global.ObebeAdminModulosCloud &&
                ObebeAdminModulosCloud.aplicarComprasEarlyEnLocal) {
                if (pack.comprasEarly && pack.comprasEarly.length) {
                    ObebeAdminModulosCloud.aplicarComprasEarlyEnLocal(pack.comprasEarly);
                    try { localStorage.removeItem('obebe_compras_early_clear_ts'); } catch (eClr) { /* */ }
                } else if (ObebeAdminModulosCloud.limpiarComprasEarlyEnLocal) {
                    ObebeAdminModulosCloud.limpiarComprasEarlyEnLocal(pack.comprasEarlyEn || Date.now());
                }
                /* NATY: borra copias viejas de early que ya no existen en la lista de OBEBE. */
                if (ObebeAdminModulosCloud.purgarSombrasEarlyMayoreo) {
                    ObebeAdminModulosCloud.purgarSombrasEarlyMayoreo(pack.comprasEarly || []);
                }
            }
            var pedidosDespues = '';
            try {
                pedidosDespues = localStorage.getItem(KEY_PEDIDOS) || '';
            } catch (e2) { /* ignore */ }
            if (typeof document !== 'undefined' && pedidosAntes !== pedidosDespues) {
                try {
                    document.dispatchEvent(new CustomEvent('obebe-mayoreo-pedidos-sync'));
                } catch (e3) { /* ignore */ }
            }
        } finally {
            aplicandoRemoto -= 1;
        }
        /* Pedidos al día con la nube: desaparta en inventario lo que ya no tenga pedido. */
        try {
            if (global.ObebeAdminData && ObebeAdminData.programarLiberarApartadosMayoreo) {
                ObebeAdminData.programarLiberarApartadosMayoreo({ desdeNube: true });
            }
        } catch (eLib) { /* no bloquear sync */ }
    }

    function repararInventarioTrasPack() {
        if (!global.ObebeMayoreoStore ||
            typeof ObebeMayoreoStore.asegurarInventarioDesdePedidosConfirmados !== 'function') {
            return { ok: true, reparados: 0 };
        }
        try {
            return ObebeMayoreoStore.asegurarInventarioDesdePedidosConfirmados() || { ok: true, reparados: 0 };
        } catch (e) {
            return { ok: false, reparados: 0 };
        }
    }

  function preservarEarlyEnPackSubida(merged, cloudSnap) {
        merged = Object.assign({}, merged || {});
        if (esSesionMayoreoCliente() && cloudSnap) {
            merged.comprasEarly = Array.isArray(cloudSnap.comprasEarly) ? cloudSnap.comprasEarly : [];
            merged.comprasEarlyEn = Number(cloudSnap.comprasEarlyEn) || 0;
            return merged;
        }
        var earlyOb = comprasEarlyDesdeStore();
        var clearTs = tsEarlyClearLocal();
        var localEn = earlyOb.length
            ? (tsEarlyLista(earlyOb) || 0)
            : (clearTs || Number(merged.comprasEarlyEn) || 0);
        var pick = elegirComprasEarly(
            earlyOb.length ? earlyOb : (merged.comprasEarly || []),
            cloudSnap && cloudSnap.comprasEarly,
            cloudSnap && cloudSnap.comprasEarlyEn,
            localEn
        );
        /* Si la nube es más nueva, no pisarla con early local viejo al hacer push. */
        if ((Number(cloudSnap && cloudSnap.comprasEarlyEn) || 0) > localEn) {
            merged.comprasEarly = Array.isArray(cloudSnap.comprasEarly) ? cloudSnap.comprasEarly : [];
            merged.comprasEarlyEn = cloudSnap.comprasEarlyEn;
            return merged;
        }
        if (earlyOb.length) {
            merged.comprasEarly = earlyOb;
            merged.comprasEarlyEn = Math.max(localEn, Date.now());
        } else if (clearTs && clearTs >= (pick.en || 0)) {
            merged.comprasEarly = [];
            merged.comprasEarlyEn = clearTs;
        } else if (pick.list.length) {
            merged.comprasEarly = pick.list;
            merged.comprasEarlyEn = pick.en;
        } else {
            merged.comprasEarly = [];
            merged.comprasEarlyEn = Math.max(clearTs, pick.en || 0, Date.now());
        }
        return merged;
    }

    function leerPackNubeMayoreo(k) {
        k = normKey(k) || 'naty';
        return global.ObebeAdminBackend.callAdminApi('getAdminModuloBlob', { moduleKey: moduleKeyDe(k) })
            .then(function (res) { return packDesdePayload(res && res.payload, k); });
    }

    function subirPackMayoreo(pack, k) {
        k = normKey(k) || 'naty';
        return global.ObebeAdminBackend.callAdminApi('setAdminModuloBlob', {
            moduleKey: moduleKeyDe(k),
            payload: payloadParaCloud(pack)
        });
    }

    /** Ejecuta fn(clave) para cada cliente de esta sesión, sin que el fallo de uno frene a los demás. */
    function porCadaClave(fn) {
        var errores = [];
        var resultados = [];
        var chain = Promise.resolve();
        clavesObjetivo().forEach(function (k) {
            chain = chain.then(function () {
                return Promise.resolve().then(function () { return fn(k); }).then(function (r) {
                    resultados.push(r);
                }, function (err) {
                    errores.push(err);
                });
            });
        });
        return chain.then(function () { return { errores: errores, resultados: resultados }; });
    }

    function publicarEarlyUno(k, early, ts, opts) {
        return leerPackNubeMayoreo(k).then(function (cloud) {
            if (!early.length && !opts.forzarVacio) {
                /* Sin early aquí: solo vacía la lista del cliente si en la nube quedó algo viejo. */
                var enNube = cloud && Array.isArray(cloud.comprasEarly) ? cloud.comprasEarly.length : 0;
                if (!enNube) return { ok: true, early: 0, omitido: true };
            }
            if (!early.length) marcarEarlyClearLocal(ts);
            var local = packDesdeLocal(k);
            var merged = cloud ? fusionarPacks(local, cloud) : local;
            merged.comprasEarly = early;
            merged.comprasEarlyEn = ts;
            return subirPackMayoreo(merged, k).then(function () {
                return { ok: true, early: early.length, vaciado: !early.length };
            });
        });
    }

    function publicarComprasEarlyParaNaty(opts) {
        opts = opts || {};
        if (!canSync()) return Promise.resolve({ ok: false, offline: true });
        /* Solo OBEBE decide qué early access ven los clientes; ellos nunca publican esa lista. */
        if (esSesionMayoreoCliente()) return Promise.resolve({ ok: true, early: 0, omitido: true });
        var early = comprasEarlyDesdeStore();
        var ts = Date.now();
        return enColaNubeMayoreo(function () {
            return porCadaClave(function (k) {
                return publicarEarlyUno(k, early, ts, opts);
            }).then(function (r) {
                if (r.errores.length && !r.resultados.length) throw r.errores[0];
                var vaciado = !early.length;
                return { ok: true, early: early.length, vaciado: vaciado };
            });
        }).catch(function (err) {
            console.warn('[admin-mayoreo-cloud] publicar early', err);
            return { ok: false, error: (err && err.message) || String(err) };
        });
    }

    function syncUno(k) {
        var local = packDesdeLocal(k);
        var cloudPackRef = null;
        var merged = null;
        return leerPackNubeMayoreo(k)
            .then(function (cloud) {
                cloudPackRef = cloud;
                merged = fusionarPacks(local, cloudPackRef);
                aplicarPackLocal(merged);
                merged = fusionarPacks(packDesdeLocal(k), cloudPackRef);
                return leerPackNubeMayoreo(k);
            })
            .then(function (cloudOtraVez) {
                repararInventarioTrasPack();
                merged = fusionarPacks(packDesdeLocal(k), cloudOtraVez || cloudPackRef);
                var aSubir = preservarEarlyEnPackSubida(merged, cloudOtraVez || cloudPackRef);
                return subirPackMayoreo(aSubir, k);
            });
    }

    function mensajeErrorSync(err) {
        var msg = (err && err.message) ? String(err.message) : String(err);
        if (msg.indexOf('moduleKey no permitido') !== -1) {
            msg = 'La API de Supabase no acepta este módulo de mayoreo. Ejecuta deploy-admin-api.ps1 (ver DESPLIEGAR-ADMIN-API.md).';
        }
        return msg;
    }

    function syncMayoreoNaty() {
        if (!canSync()) return Promise.resolve({ ok: false, offline: true });
        return enColaNubeMayoreo(function () {
            return porCadaClave(syncUno).then(function (r) {
                if (r.errores.length) throw r.errores[0];
                return { ok: true };
            });
        }).catch(function (err) {
            var msg = mensajeErrorSync(err);
            if (String((err && err.message) || '').indexOf('moduleKey no permitido') === -1) {
                console.warn('[admin-mayoreo-cloud] sync', err);
            }
            return { ok: false, error: msg };
        });
    }

    function pullUno(k) {
        var local = packDesdeLocal(k);
        return leerPackNubeMayoreo(k).then(function (cloud) {
            if (!cloud) return { vacio: true };
            aplicarPackLocal(fusionarPacks(local, cloud));
            return { ok: true };
        });
    }

    /** Solo descarga el paquete de mayoreo (early, pedidos) sin subir — no bloquea la UI ni pisa la nube. */
    function pullMayoreoNatyDesdeNube() {
        if (!canSync()) return Promise.resolve({ ok: false, offline: true });
        return porCadaClave(pullUno).then(function (r) {
            if (r.errores.length && !r.resultados.length) throw r.errores[0];
            var r0 = repararInventarioTrasPack();
            if (r0 && r0.reparados > 0) {
                return pushMayoreoNatyNow().then(function () { return { ok: true, reparado: true }; });
            }
            var todosVacios = r.resultados.length && r.resultados.every(function (x) { return x && x.vacio; });
            return todosVacios ? { ok: true, vacio: true } : { ok: true };
        }).catch(function (err) {
            console.warn('[admin-mayoreo-cloud] pull', err);
            return { ok: false, error: (err && err.message) || String(err) };
        });
    }

    function pushUno(k) {
        var local = packDesdeLocal(k);
        return leerPackNubeMayoreo(k).then(function (cloud) {
            var merged = fusionarPacks(local, cloud);
            var aSubir = preservarEarlyEnPackSubida(merged, cloud);
            return subirPackMayoreo(aSubir, k);
        });
    }

    function pushMayoreoNatyNow() {
        if (!canSync()) return Promise.resolve({ ok: false, offline: true });
        return enColaNubeMayoreo(function () {
            return porCadaClave(pushUno).then(function (r) {
                if (r.errores.length && !r.resultados.length) throw r.errores[0];
                return { ok: true };
            });
        }).catch(function (err) {
            console.warn('[admin-mayoreo-cloud] push', err);
            return { ok: false, error: (err && err.message) || String(err) };
        });
    }

    /** OBEBE: descarga la lista de clientes de mayoreo registrados (para saber qué paquetes sincronizar). */
    function refrescarClientesRegistrados() {
        if (!canSync() || claveSesionMayoreo()) return Promise.resolve(leerClientesRegistrados());
        return global.ObebeAdminBackend.callAdminApi('listMayoreoUsers', {}).then(function (res) {
            return guardarClientesRegistrados((res && res.usuarios) || []);
        }).catch(function () {
            return leerClientesRegistrados();
        });
    }

    function notifyMayoreoNatySaved() {
        if (aplicandoRemoto > 0) return;
        if (!canSync()) return;
        if (pushTimer) clearTimeout(pushTimer);
        pushTimer = setTimeout(function () {
            pushTimer = null;
            pushDiferidoProm = pushMayoreoNatyNow().then(function (r) {
                pushDiferidoProm = null;
                return r;
            });
        }, 800);
    }

    var pushDiferidoProm = null;

    /** Cancela el guardado diferido que aún no salió y espera al que ya esté en curso. */
    function cancelarYEsperarPushPendiente() {
        if (pushTimer) {
            clearTimeout(pushTimer);
            pushTimer = null;
        }
        return Promise.resolve(pushDiferidoProm).catch(function () { return null; });
    }

    global.ObebeAdminMayoreoCloud = {
        MODULE_KEY: MODULE_KEY,
        cancelarYEsperarPushPendiente: cancelarYEsperarPushPendiente,
        canSync: canSync,
        syncMayoreoNaty: syncMayoreoNaty,
        pullMayoreoNatyDesdeNube: pullMayoreoNatyDesdeNube,
        pushMayoreoNatyNow: pushMayoreoNatyNow,
        notifyMayoreoNatySaved: notifyMayoreoNatySaved,
        publicarComprasEarlyParaNaty: publicarComprasEarlyParaNaty,
        refrescarClientesRegistrados: refrescarClientesRegistrados,
        clientesRegistrados: leerClientesRegistradosDetalle,
        claveSesionMayoreo: claveSesionMayoreo,
        marcarEarlyClearLocal: marcarEarlyClearLocal,
        tsEarlyClearLocal: tsEarlyClearLocal
    };
})(window);