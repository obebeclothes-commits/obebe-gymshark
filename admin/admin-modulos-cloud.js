(function (global) {
    'use strict';

    var KEYS = {
        apartados: 'obebe_apartados_v1',
        entregas: 'obebe_entregas_v1',
        sucursales: 'obebe_sucursales_v1',
        compras: 'obebe_compras_v1',
        cotizador: 'obebe_cotizador_config_v1'
    };

    var SUCURSALES_BLOB_ID = 'obebe-sucursales-blob';
    var COMPRAS_BLOB_ID = 'obebe-compras-blob';
    var ENTREGAS_DELETED_BLOB_ID = 'obebe-entregas-deleted-blob';
    var KEY_ENTREGAS_DELETED = 'obebe_entregas_deleted_v1';
    var KEY_SUCURSALES_DELETED = 'obebe_sucursales_deleted_v1';
    var KEY_COMPRAS_DELETED = 'obebe_compras_deleted_v1';
    var KEY_APARTADOS_DELETED = 'obebe_apartados_deleted_v1';
    var APARTADOS_DELETED_ID = 'obebe-apartados-deleted-blob';

    var pushTimers = {};
    var borradasPendientes = {};
    var comprasBorradasPendientes = {};
    var apartadosBorradosPendientes = {};

    function canSync() {
        return !!(global.ObebeAdminBackend &&
            ObebeAdminBackend.supabaseListoAdmin &&
            ObebeAdminBackend.supabaseListoAdmin());
    }

    function leerLocal(key) {
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return [];
            var arr = JSON.parse(raw);
            return Array.isArray(arr) ? arr : [];
        } catch (e) {
            return [];
        }
    }

    function guardarLocal(key, arr) {
        try {
            localStorage.setItem(key, JSON.stringify(arr || []));
            return true;
        } catch (e) {
            return false;
        }
    }

    function tsRegistro(item) {
        if (!item) return 0;
        return item.actualizadoEn || item.completadaEn || item.canceladaEn || item.creadoEn || 0;
    }

    function fusionarPorId(localArr, cloudArr) {
        var map = Object.create(null);
        function poner(item) {
            if (!item || !item.id) return;
            var prev = map[item.id];
            if (!prev || tsRegistro(item) >= tsRegistro(prev)) {
                map[item.id] = item;
            }
        }
        (localArr || []).forEach(poner);
        (cloudArr || []).forEach(poner);
        return Object.keys(map).map(function (id) { return map[id]; });
    }

    function asegurarOk(res) {
        if (!res || res.ok === false) {
            throw new Error((res && res.error) || 'No se pudo sincronizar');
        }
        return res;
    }

    function esBlobSucursales(item) {
        return !!(item && item.id === SUCURSALES_BLOB_ID);
    }

    function esBlobCompras(item) {
        return !!(item && item.id === COMPRAS_BLOB_ID);
    }

    function esBlobEntregasDeleted(item) {
        return !!(item && item.id === ENTREGAS_DELETED_BLOB_ID);
    }

    function esBlobMarcador(item) {
        return esBlobSucursales(item) || esBlobCompras(item) || esBlobEntregasDeleted(item);
    }

    function leerBorradasLocal() {
        try {
            var raw = localStorage.getItem(KEY_ENTREGAS_DELETED);
            if (!raw) return {};
            var o = JSON.parse(raw);
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function guardarBorradasLocal(map) {
        try {
            localStorage.setItem(KEY_ENTREGAS_DELETED, JSON.stringify(map || {}));
        } catch (e) { /* ignore */ }
    }

    function fusionarBorradas() {
        var out = Object.assign({}, leerBorradasLocal(), borradasPendientes);
        var args = Array.prototype.slice.call(arguments);
        args.forEach(function (mapa) {
            if (!mapa || typeof mapa !== 'object') return;
            Object.keys(mapa).forEach(function (id) {
                var ts = Number(mapa[id]) || 0;
                if (!out[id] || ts >= out[id]) out[id] = ts;
            });
        });
        return out;
    }

    function filtrarEntregasBorradas(entregas, borradas) {
        borradas = borradas || {};
        return (entregas || []).filter(function (e) {
            if (!e || !e.id || esBlobMarcador(e)) return false;
            var delAt = Number(borradas[e.id]) || 0;
            if (!delAt) return true;
            return tsRegistro(e) > delAt;
        });
    }

    function leerBorradasSucursalesLocal() {
        try {
            var raw = localStorage.getItem(KEY_SUCURSALES_DELETED);
            if (!raw) return {};
            var o = JSON.parse(raw);
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function guardarBorradasSucursalesLocal(map) {
        try {
            localStorage.setItem(KEY_SUCURSALES_DELETED, JSON.stringify(map || {}));
        } catch (e) { /* ignore */ }
    }

    function fusionarBorradasSucursales() {
        var out = Object.assign({}, leerBorradasSucursalesLocal());
        var args = Array.prototype.slice.call(arguments);
        args.forEach(function (mapa) {
            if (!mapa || typeof mapa !== 'object') return;
            Object.keys(mapa).forEach(function (id) {
                var ts = Number(mapa[id]) || 0;
                if (!out[id] || ts >= out[id]) out[id] = ts;
            });
        });
        return out;
    }

    function filtrarSucursalesBorradas(lineas, borradas) {
        borradas = borradas || {};
        return (lineas || []).filter(function (l) {
            if (!l || !l.id) return false;
            var delAt = Number(borradas[l.id]) || 0;
            if (!delAt) return true;
            return tsRegistro(l) > delAt;
        });
    }

    function lineasSucursalesDesdeLocal() {
        return filtrarSucursalesBorradas(leerLocal(KEYS.sucursales), fusionarBorradasSucursales());
    }

    function leerBorradasComprasLocal() {
        try {
            var raw = localStorage.getItem(KEY_COMPRAS_DELETED);
            if (!raw) return {};
            var o = JSON.parse(raw);
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function guardarBorradasComprasLocal(map) {
        try {
            localStorage.setItem(KEY_COMPRAS_DELETED, JSON.stringify(map || {}));
        } catch (e) { /* ignore */ }
    }

    function fusionarBorradasCompras() {
        var out = Object.assign({}, leerBorradasComprasLocal(), comprasBorradasPendientes);
        var args = Array.prototype.slice.call(arguments);
        args.forEach(function (mapa) {
            if (!mapa || typeof mapa !== 'object') return;
            Object.keys(mapa).forEach(function (id) {
                var ts = Number(mapa[id]) || 0;
                if (!out[id] || ts >= out[id]) out[id] = ts;
            });
        });
        return out;
    }

    function marcarCompraBorrada(id, ts) {
        id = String(id || '').trim();
        if (!id) return;
        var t = Number(ts) || Date.now();
        comprasBorradasPendientes[id] = t;
        var map = fusionarBorradasCompras();
        map[id] = t;
        guardarBorradasComprasLocal(map);
    }

    function partirEntregas(arr) {
        var entregas = [];
        var lineas = [];
        var compras = [];
        var borradas = {};
        var sucursalesBorradas = {};
        var comprasBorradas = {};
        var comprasActualizadoEn = 0;
        (arr || []).forEach(function (item) {
            if (esBlobSucursales(item)) {
                if (Array.isArray(item.lineas)) lineas = lineas.concat(item.lineas);
                if (item.deleted && typeof item.deleted === 'object') {
                    Object.keys(item.deleted).forEach(function (id) {
                        var t = Number(item.deleted[id]) || 0;
                        if (!sucursalesBorradas[id] || t >= sucursalesBorradas[id]) {
                            sucursalesBorradas[id] = t;
                        }
                    });
                }
            } else if (esBlobCompras(item)) {
                if (Array.isArray(item.lineas)) compras = compras.concat(item.lineas);
                if (item.deleted && typeof item.deleted === 'object') {
                    Object.keys(item.deleted).forEach(function (id) {
                        var t = Number(item.deleted[id]) || 0;
                        if (!comprasBorradas[id] || t >= comprasBorradas[id]) {
                            comprasBorradas[id] = t;
                        }
                    });
                }
                var ts = Number(item.actualizadoEn) || 0;
                if (ts > comprasActualizadoEn) comprasActualizadoEn = ts;
            } else if (esBlobEntregasDeleted(item)) {
                if (item.deleted && typeof item.deleted === 'object') {
                    Object.keys(item.deleted).forEach(function (id) {
                        var t = Number(item.deleted[id]) || 0;
                        if (!borradas[id] || t >= borradas[id]) borradas[id] = t;
                    });
                }
            } else if (item && item.id) {
                entregas.push(item);
            }
        });
        return {
            entregas: entregas,
            lineas: lineas,
            compras: compras,
            borradas: borradas,
            sucursalesBorradas: sucursalesBorradas,
            comprasBorradas: comprasBorradas,
            comprasActualizadoEn: comprasActualizadoEn
        };
    }

    function payloadEntregas(entregas, lineas, compras, borradas, sucursalesBorradas, comprasBorradas) {
        var out = (entregas || []).filter(function (item) { return item && !esBlobMarcador(item); });
        sucursalesBorradas = fusionarBorradasSucursales(sucursalesBorradas, leerBorradasSucursalesLocal());
        comprasBorradas = fusionarBorradasCompras(comprasBorradas, leerBorradasComprasLocal());
        out.push({
            id: SUCURSALES_BLOB_ID,
            _modulo: 'sucursales',
            lineas: lineas || [],
            deleted: sucursalesBorradas,
            actualizadoEn: Date.now()
        });
        out.push({
            id: COMPRAS_BLOB_ID,
            _modulo: 'compras',
            lineas: compras || [],
            deleted: comprasBorradas,
            actualizadoEn: Date.now()
        });
        out.push({
            id: ENTREGAS_DELETED_BLOB_ID,
            _modulo: 'entregas-deleted',
            deleted: borradas || {},
            actualizadoEn: Date.now()
        });
        return out;
    }

    function leerEntregasCloud() {
        return ObebeAdminBackend.callAdminApi('getAdminModuloBlob', { moduleKey: 'entregas' })
            .then(asegurarOk)
            .then(function (res) {
                return partirEntregas(Array.isArray(res.payload) ? res.payload : []);
            });
    }

    function guardarEntregasCloud(entregas, lineas, compras, borradas, sucursalesBorradas, comprasBorradas) {
        return ObebeAdminBackend.callAdminApi('setAdminModuloBlob', {
            moduleKey: 'entregas',
            payload: payloadEntregas(entregas, lineas, compras, borradas, sucursalesBorradas, comprasBorradas)
        }).then(asegurarOk);
    }

    function sincronizarEarlyRefsDesdeCompras(compras) {
        if (!global.ObebeComprasEarlyStore) return;
        var refs = [];
        (compras || []).forEach(function (c) {
            if (!c || !c.earlyAccess || c.enTienda) return;
            refs = refs.concat(ObebeComprasEarlyStore.refsDesdeFilas([c]));
        });
        if (refs.length) ObebeComprasEarlyStore.marcarRefs(refs);
    }

    /** Escribe filas early en localStorage compras (NATY / catálogo pedidos). */
    function aplicarComprasEarlyEnLocal(comprasEarly) {
        comprasEarly = Array.isArray(comprasEarly) ? comprasEarly : [];
        if (!comprasEarly.length) {
            return limpiarComprasEarlyEnLocal(Date.now());
        }
        var local = leerLocal(KEYS.compras);
        /* Quita early local viejo; solo quedan las filas del pack actual (p. ej. sin PRUEBA). */
        var sinEarly = local.filter(function (c) {
            return !(c && c.earlyAccess && !c.enTienda);
        });
        var merged = fusionarPorId(sinEarly, comprasEarly);
        guardarLocal(KEYS.compras, merged);
        var ts = Math.max.apply(null, comprasEarly.map(function (c) {
            return Number(c.earlyAccessEn) || Number(c.actualizadoEn) || 0;
        }).concat([Date.now()]));
        guardarTsCompras(ts);
        sincronizarEarlyRefsDesdeCompras(merged);
        try {
            document.dispatchEvent(new CustomEvent('obebe-compras-early-access'));
        } catch (e) { /* ignore */ }
        return { ok: true, early: comprasEarly.length, compras: merged.length };
    }

    /** Quita flags early locales cuando la nube publicó un vaciado (comprasEarlyEn). */
    function limpiarComprasEarlyEnLocal(clearEn) {
        var local = leerLocal(KEYS.compras);
        var n = 0;
        var cleaned = local.map(function (c) {
            if (!c || !c.earlyAccess || c.enTienda) return c;
            n += 1;
            return Object.assign({}, c, {
                earlyAccess: false,
                earlyAccessEn: null,
                earlyAccessSuspendidoPorPedido: false,
                mayoreoPublicarPendiente: false,
                actualizadoEn: Math.max(Number(c.actualizadoEn) || 0, Number(clearEn) || Date.now())
            });
        });
        if (n) {
            guardarLocal(KEYS.compras, cleaned);
            guardarTsCompras(Number(clearEn) || Date.now());
        }
        if (global.ObebeComprasEarlyStore && ObebeComprasEarlyStore.reemplazarRefs) {
            ObebeComprasEarlyStore.reemplazarRefs([]);
        }
        if (n) {
            try {
                document.dispatchEvent(new CustomEvent('obebe-compras-early-access'));
            } catch (e) { /* ignore */ }
        }
        return { ok: true, quitados: n };
    }

    /**
     * NATY: quita de su copia local las filas early "en pausa" (apartadas por un pedido) o pendientes
     * que ya no están en la lista early que publica OBEBE; si no, reaparecían al borrar un pedido.
     */
    function purgarSombrasEarlyMayoreo(vigentes) {
        var ids = {};
        (vigentes || []).forEach(function (c) { if (c && c.id) ids[String(c.id)] = true; });
        var local = leerLocal(KEYS.compras);
        var quitar = 0;
        var resto = local.filter(function (c) {
            if (!c || c.enTienda) return true;
            var sombra = c.earlyAccessSuspendidoPorPedido || c.mayoreoPublicarPendiente;
            if (sombra && !ids[String(c.id)]) {
                quitar += 1;
                return false;
            }
            return true;
        });
        if (quitar) {
            guardarLocal(KEYS.compras, resto);
            try {
                document.dispatchEvent(new CustomEvent('obebe-compras-early-access'));
            } catch (e) { /* ignore */ }
        }
        return { ok: true, quitados: quitar };
    }

    /** NATY (mayoreo): always prefer mayoreo_naty.comprasEarly over entregas (evita early viejo). */
    function syncComprasParaMayoreoCliente() {
        if (!canSync()) return Promise.resolve({ ok: false, offline: true });
        var pullMayoreo = (global.ObebeAdminMayoreoCloud &&
            ObebeAdminMayoreoCloud.pullMayoreoNatyDesdeNube)
            ? ObebeAdminMayoreoCloud.pullMayoreoNatyDesdeNube()
            : Promise.resolve({ ok: true });
        return pullMayoreo.then(function () {
            /* Snapshot early de mayoreo_naty (fuente de verdad) antes de mezclar entregas. */
            var earlySnap = leerLocal(KEYS.compras).filter(function (c) {
                return c && c.earlyAccess && !c.enTienda;
            });
            return leerEntregasCloud().then(function (cloud) {
                return { cloud: cloud, earlySnap: earlySnap };
            });
        }).then(function (pack) {
            var cloud = pack.cloud || {};
            var earlySnap = pack.earlySnap || [];
            var cloudCompras = Array.isArray(cloud.compras) ? cloud.compras : [];
            /* Entregas no debe reintroducir early borrado: mezclar sin flags early. */
            var cloudComprasSinEarly = cloudCompras.map(function (c) {
                if (!c || !c.earlyAccess) return c;
                return Object.assign({}, c, {
                    earlyAccess: false,
                    earlyAccessEn: null,
                    earlyAccessSuspendidoPorPedido: false,
                    mayoreoPublicarPendiente: false
                });
            });
            if (cloud.comprasActualizadoEn) {
                guardarTsCompras(cloud.comprasActualizadoEn);
            }
            var merged;
            if (cloudComprasSinEarly.length) {
                merged = fusionarPorId(leerLocal(KEYS.compras), cloudComprasSinEarly);
                guardarLocal(KEYS.compras, merged);
            } else {
                merged = leerLocal(KEYS.compras);
            }
            if (earlySnap.length) {
                aplicarComprasEarlyEnLocal(earlySnap);
            } else {
                limpiarComprasEarlyEnLocal(Date.now());
            }
            merged = leerLocal(KEYS.compras);
            var earlyFinal = (merged || []).filter(function (c) {
                return c && c.earlyAccess && !c.enTienda;
            }).length;
            return {
                ok: true,
                compras: (merged || []).length,
                early: earlyFinal,
                fuente: 'entregas+mayoreo'
            };
        }).catch(function (err) {
            console.warn('[admin-modulos-cloud] sync compras mayoreo', err);
            return { ok: false, error: (err && err.message) || String(err) };
        });
    }

    /** Solo baja las entregas y compras. No reescribe el blob ni publica early access. */
    function syncEntregasSoloLectura() {
        if (!canSync()) return Promise.resolve(false);
        return leerEntregasCloud().then(function (cloud) {
            var localEntregas = partirEntregas(leerLocal(KEYS.entregas)).entregas;
            var borradas = fusionarBorradas(cloud.borradas);
            var entregas = filtrarEntregasBorradas(
                fusionarPorId(localEntregas, cloud.entregas),
                borradas
            );
            var comprasBorradas = fusionarBorradasCompras(cloud.comprasBorradas, leerBorradasComprasLocal());
            var compras = fusionarCompras(leerLocal(KEYS.compras), cloud.compras, comprasBorradas, cloud.comprasActualizadoEn);
            guardarBorradasLocal(borradas);
            guardarBorradasComprasLocal(comprasBorradas);
            guardarLocal(KEYS.entregas, entregas);
            guardarLocal(KEYS.compras, compras);
            if (cloud.comprasActualizadoEn > tsComprasLocal()) {
                guardarTsCompras(cloud.comprasActualizadoEn);
            }
            return true;
        }).catch(function (err) {
            console.warn('[admin-modulos-cloud] sync entregas lectura', err);
            return false;
        });
    }

    /** Solo baja las líneas de sucursal. No reescribe el blob ni publica early access. */
    function syncSucursalesSoloLectura() {
        if (!canSync()) return Promise.resolve(false);
        return leerEntregasCloud().then(function (cloud) {
            var sucBorradas = fusionarBorradasSucursales(cloud.sucursalesBorradas, leerBorradasSucursalesLocal());
            var lineas = filtrarSucursalesBorradas(
                fusionarPorId(leerLocal(KEYS.sucursales), cloud.lineas),
                sucBorradas
            );
            guardarBorradasSucursalesLocal(sucBorradas);
            guardarLocal(KEYS.sucursales, lineas);
            return true;
        }).catch(function (err) {
            console.warn('[admin-modulos-cloud] sync sucursales lectura', err);
            return false;
        });
    }

    function syncEntregasYSucursales() {
        if (!canSync()) return Promise.resolve(false);
        return leerEntregasCloud().then(function (cloud) {
            var localEntregas = partirEntregas(leerLocal(KEYS.entregas)).entregas;
            var borradas = fusionarBorradas(cloud.borradas);
            var entregas = filtrarEntregasBorradas(
                fusionarPorId(localEntregas, cloud.entregas),
                borradas
            );
            var sucBorradas = fusionarBorradasSucursales(cloud.sucursalesBorradas, leerBorradasSucursalesLocal());
            var lineas = filtrarSucursalesBorradas(
                fusionarPorId(leerLocal(KEYS.sucursales), cloud.lineas),
                sucBorradas
            );
            var comprasBorradas = fusionarBorradasCompras(cloud.comprasBorradas, leerBorradasComprasLocal());
            var compras = fusionarCompras(leerLocal(KEYS.compras), cloud.compras, comprasBorradas, cloud.comprasActualizadoEn);
            guardarBorradasLocal(borradas);
            guardarBorradasSucursalesLocal(sucBorradas);
            guardarBorradasComprasLocal(comprasBorradas);
            guardarLocal(KEYS.entregas, entregas);
            guardarLocal(KEYS.sucursales, lineas);
            guardarLocal(KEYS.compras, compras);
            return guardarEntregasCloud(entregas, lineas, compras, borradas, sucBorradas, comprasBorradas);
        }).then(function () {
            if (global.ObebeAdminMayoreoCloud &&
                ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty) {
                return ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty().then(function () {
                    return true;
                });
            }
            return true;
        }).catch(function (err) {
            console.warn('[admin-modulos-cloud] sync entregas/sucursales', err);
            return false;
        });
    }

    function leerApartadosBorradosLocal() {
        try {
            var raw = localStorage.getItem(KEY_APARTADOS_DELETED);
            if (!raw) return {};
            var o = JSON.parse(raw);
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function guardarApartadosBorradosLocal(map) {
        try {
            localStorage.setItem(KEY_APARTADOS_DELETED, JSON.stringify(map || {}));
        } catch (e) { /* ignore */ }
    }

    function fusionarApartadosBorrados() {
        var out = Object.assign({}, leerApartadosBorradosLocal(), apartadosBorradosPendientes);
        var args = Array.prototype.slice.call(arguments);
        args.forEach(function (mapa) {
            if (!mapa || typeof mapa !== 'object') return;
            Object.keys(mapa).forEach(function (id) {
                if (!id || id === APARTADOS_DELETED_ID) return;
                var ts = Number(mapa[id]) || 0;
                if (!out[id] || ts >= out[id]) out[id] = ts;
            });
        });
        return out;
    }

    function esMarcadorApartadosBorrados(item) {
        return !!(item && item.id === APARTADOS_DELETED_ID);
    }

    function partirApartados(arr) {
        var items = [];
        var deleted = {};
        (arr || []).forEach(function (item) {
            if (!item || !item.id) return;
            if (esMarcadorApartadosBorrados(item)) {
                if (item.deleted && typeof item.deleted === 'object') {
                    deleted = fusionarApartadosBorrados(deleted, item.deleted);
                }
                return;
            }
            items.push(item);
        });
        return { items: items, deleted: deleted };
    }

    function filtrarApartadosBorrados(items, borradas) {
        borradas = borradas || {};
        return (items || []).filter(function (a) {
            if (!a || !a.id || esMarcadorApartadosBorrados(a)) return false;
            var delAt = Number(borradas[a.id]) || 0;
            if (!delAt) return true;
            return tsRegistro(a) > delAt;
        });
    }

    function payloadApartados(items, borradas) {
        var list = filtrarApartadosBorrados(items, borradas);
        list.push({ id: APARTADOS_DELETED_ID, deleted: borradas || {} });
        return list;
    }

    function syncApartados() {
        if (!canSync()) return Promise.resolve(false);
        return ObebeAdminBackend.callAdminApi('getAdminModuloBlob', { moduleKey: 'apartados' })
            .then(asegurarOk)
            .then(function (res) {
                var cloud = partirApartados(Array.isArray(res.payload) ? res.payload : []);
                var local = partirApartados(leerLocal(KEYS.apartados));
                var borradas = fusionarApartadosBorrados(cloud.deleted, local.deleted);
                var merged = filtrarApartadosBorrados(
                    fusionarPorId(local.items, cloud.items),
                    borradas
                );
                borradas = fusionarApartadosBorrados(borradas);
                merged = filtrarApartadosBorrados(merged, borradas);
                var payload = payloadApartados(merged, borradas);
                guardarLocal(KEYS.apartados, payload);
                guardarApartadosBorradosLocal(borradas);
                return ObebeAdminBackend.callAdminApi('setAdminModuloBlob', {
                    moduleKey: 'apartados',
                    payload: payload
                }).then(asegurarOk);
            })
            .then(function () { return true; })
            .catch(function (err) {
                console.warn('[admin-modulos-cloud] sync apartados', err);
                return false;
            });
    }

    function pushApartadosNow() {
        if (!canSync()) return Promise.resolve(false);
        var local = partirApartados(leerLocal(KEYS.apartados));
        var borradas = fusionarApartadosBorrados(local.deleted);
        var payload = payloadApartados(local.items, borradas);
        guardarLocal(KEYS.apartados, payload);
        guardarApartadosBorradosLocal(borradas);
        return ObebeAdminBackend.callAdminApi('setAdminModuloBlob', {
            moduleKey: 'apartados',
            payload: payload
        }).then(asegurarOk).then(function () { return true; }).catch(function (err) {
            console.warn('[admin-modulos-cloud] push apartados', err);
            return false;
        });
    }

    function notifyApartadosSaved() {
        if (!canSync()) return;
        if (pushTimers.apartados) clearTimeout(pushTimers.apartados);
        pushTimers.apartados = setTimeout(function () {
            pushTimers.apartados = null;
            pushApartadosNow();
        }, 250);
    }

    function marcarApartadoBorrado(id) {
        id = String(id || '').trim();
        if (!id || id === APARTADOS_DELETED_ID) return;
        apartadosBorradosPendientes[id] = Date.now();
        var map = fusionarApartadosBorrados();
        map[id] = apartadosBorradosPendientes[id];
        guardarApartadosBorradosLocal(map);
    }

    function syncModulo(moduleKey, localKey) {
        if (!canSync()) return Promise.resolve(false);
        return ObebeAdminBackend.callAdminApi('getAdminModuloBlob', { moduleKey: moduleKey })
            .then(function (res) {
                var cloud = Array.isArray(res.payload) ? res.payload : [];
                var local = leerLocal(localKey);
                var merged = fusionarPorId(local, cloud);
                guardarLocal(localKey, merged);
                return ObebeAdminBackend.callAdminApi('setAdminModuloBlob', {
                    moduleKey: moduleKey,
                    payload: merged
                });
            })
            .then(function () { return true; })
            .catch(function (err) {
                console.warn('[admin-modulos-cloud] sync', moduleKey, err);
                return false;
            });
    }

    function programarPush(moduleKey, localKey) {
        if (!canSync()) return;
        if (pushTimers[moduleKey]) clearTimeout(pushTimers[moduleKey]);
        pushTimers[moduleKey] = setTimeout(function () {
            pushTimers[moduleKey] = null;
            var data = leerLocal(localKey);
            ObebeAdminBackend.callAdminApi('setAdminModuloBlob', {
                moduleKey: moduleKey,
                payload: data
            }).catch(function (err) {
                console.warn('[admin-modulos-cloud] push', moduleKey, err);
            });
        }, 700);
    }

    function programarPushEntregas() {
        if (!canSync()) return;
        if (pushTimers.entregas) clearTimeout(pushTimers.entregas);
        pushTimers.entregas = setTimeout(function () {
            pushTimers.entregas = null;
            var entregas = partirEntregas(leerLocal(KEYS.entregas)).entregas;
            var borradasLocal = fusionarBorradas();
            leerEntregasCloud().then(function (cloud) {
                var borradas = fusionarBorradas(cloud.borradas, borradasLocal);
                entregas = filtrarEntregasBorradas(entregas, borradas);
                var sucBorradas = fusionarBorradasSucursales(cloud.sucursalesBorradas, leerBorradasSucursalesLocal());
                var lineas = lineasSucursalesDesdeLocal();
                var comprasBorradas = fusionarBorradasCompras(cloud.comprasBorradas, leerBorradasComprasLocal());
                var compras = fusionarCompras(leerLocal(KEYS.compras), cloud.compras, comprasBorradas, cloud.comprasActualizadoEn);
                guardarBorradasLocal(borradas);
                guardarBorradasSucursalesLocal(sucBorradas);
                guardarBorradasComprasLocal(comprasBorradas);
                return guardarEntregasCloud(entregas, lineas, compras, borradas, sucBorradas, comprasBorradas);
            }).catch(function (err) {
                console.warn('[admin-modulos-cloud] push entregas', err);
            });
        }, 700);
    }

    function programarPushSucursales() {
        if (!canSync()) return;
        if (pushTimers.sucursales) clearTimeout(pushTimers.sucursales);
        pushTimers.sucursales = setTimeout(function () {
            pushTimers.sucursales = null;
            var sucBorradas = fusionarBorradasSucursales(leerBorradasSucursalesLocal());
            var lineas = lineasSucursalesDesdeLocal();
            leerEntregasCloud().then(function (cloud) {
                var borradas = fusionarBorradas(cloud.borradas);
                sucBorradas = fusionarBorradasSucursales(cloud.sucursalesBorradas, sucBorradas);
                // local manda en entregas para que un borrado no reaparezca
                var entregas = filtrarEntregasBorradas(
                    partirEntregas(leerLocal(KEYS.entregas)).entregas,
                    borradas
                );
                var comprasBorradas = fusionarBorradasCompras(cloud.comprasBorradas, leerBorradasComprasLocal());
                var compras = fusionarCompras(leerLocal(KEYS.compras), cloud.compras, comprasBorradas, cloud.comprasActualizadoEn);
                guardarBorradasSucursalesLocal(sucBorradas);
                guardarBorradasComprasLocal(comprasBorradas);
                return guardarEntregasCloud(entregas, lineas, compras, borradas, sucBorradas, comprasBorradas);
            }).catch(function (err) {
                console.warn('[admin-modulos-cloud] push sucursales', err);
            });
        }, 700);
    }

    function tsComprasLocal() {
        try {
            var n = parseInt(localStorage.getItem('obebe_compras_ts_v1') || '0', 10);
            return isNaN(n) ? 0 : n;
        } catch (e) {
            return 0;
        }
    }

    function guardarTsCompras(n) {
        try { localStorage.setItem('obebe_compras_ts_v1', String(n || 0)); } catch (e) { /* ignore */ }
    }

    function tieneDatosUsuarioCompra(c) {
        if (!c) return false;
        var celdas = Array.isArray(c.celdas) ? c.celdas : [];
        if (String(celdas[25] || '').trim()) return true;
        if (String(celdas[26] || '').trim()) return true;
        if (String(celdas[27] || '').trim()) return true;
        if (c.apartadoManual || c.earlyAccess || c.enTienda) return true;
        return false;
    }

    function elegirFilaCompra(a, b) {
        if (!a) return b;
        if (!b) return a;
        var manA = Number(a.editadoManualEn) || 0;
        var manB = Number(b.editadoManualEn) || 0;
        /* Manda la edición más reciente. Con la misma marca gana la fila que cambió después
           (antes, early access o apartar quedaban igual que la nube y la nube los borraba). */
        if (manA || manB) {
            if (manB !== manA) return manB > manA ? b : a;
            if (tsRegistro(b) !== tsRegistro(a)) return tsRegistro(b) > tsRegistro(a) ? b : a;
        }
        var datA = tieneDatosUsuarioCompra(a);
        var datB = tieneDatosUsuarioCompra(b);
        if (datA && !datB) return a;
        if (datB && !datA) return b;
        return tsRegistro(b) >= tsRegistro(a) ? b : a;
    }

    function filtrarComprasBorradas(lista, borradas) {
        borradas = borradas || {};
        return (lista || []).filter(function (c) {
            if (!c || !c.id) return false;
            var delAt = Number(borradas[c.id]) || 0;
            if (!delAt) return true;
            var ts = Math.max(tsRegistro(c), Number(c.editadoManualEn) || 0);
            return ts > delAt;
        });
    }

    /**
     * Fusiona Compras fila por fila (por id) en vez de reemplazar toda la tabla en bloque.
     * Así una semilla recién cargada en un navegador nuevo nunca borra auditorías o ediciones de Supabase.
     */
    function idsSemillaCompras() {
        var out = Object.create(null);
        (global.OBEBE_COMPRAS_DETECTADAS || []).forEach(function (row) {
            if (row && row.id) out[row.id] = true;
        });
        return out;
    }

    /**
     * cloudTs (opcional): última escritura de Compras en la nube. Una fila que solo existe en local
     * y es más vieja que esa escritura ya fue quitada en la nube: no se resucita
     * (salvo semillas vigentes de compras-detectadas.js).
     */
    function fusionarCompras(localArr, cloudArr, borradas, cloudTs) {
        var map = Object.create(null);
        var orden = [];
        var enNube = Object.create(null);
        var hayNube = Array.isArray(cloudArr) && cloudArr.length > 0;
        var tsNube = Number(cloudTs) || 0;
        var semillas = hayNube && tsNube ? idsSemillaCompras() : null;
        (cloudArr || []).forEach(function (c) { if (c && c.id) enNube[c.id] = true; });
        function poner(item) {
            if (!item || !item.id) return;
            if (semillas && !enNube[item.id] && !semillas[item.id]) {
                var tsFila = Math.max(tsRegistro(item), Number(item.editadoManualEn) || 0);
                if (tsFila <= tsNube) return;
            }
            if (!Object.prototype.hasOwnProperty.call(map, item.id)) {
                orden.push(item.id);
                map[item.id] = item;
            } else {
                map[item.id] = elegirFilaCompra(map[item.id], item);
            }
        }
        (cloudArr || []).forEach(poner);
        (localArr || []).forEach(poner);
        var list = orden.map(function (id) { return map[id]; });
        return filtrarComprasBorradas(list, borradas);
    }

    function emitirEstadoComprasSync(estado, msg) {
        try {
            if (typeof document !== 'undefined' && document.dispatchEvent) {
                document.dispatchEvent(new CustomEvent('obebe-compras-sync-status', {
                    detail: { estado: estado, msg: msg || '', ts: Date.now() }
                }));
            }
        } catch (e) { /* ignore */ }
    }

    function pushComprasAhora() {
        if (!canSync()) {
            emitirEstadoComprasSync('offline', 'Guardado local (sin sesión en nube)');
            return Promise.resolve({ ok: false, offline: true });
        }
        emitirEstadoComprasSync('saving', 'Guardando en nube…');
        return leerEntregasCloud().then(function (cloud) {
            var borradas = fusionarBorradas(cloud.borradas);
            var entregas = filtrarEntregasBorradas(
                partirEntregas(leerLocal(KEYS.entregas)).entregas,
                borradas
            );
            var sucBorradas = fusionarBorradasSucursales(cloud.sucursalesBorradas, leerBorradasSucursalesLocal());
            var lineas = lineasSucursalesDesdeLocal();
            var comprasBorradas = fusionarBorradasCompras(cloud.comprasBorradas, leerBorradasComprasLocal());
            var compras = fusionarCompras(leerLocal(KEYS.compras), cloud.compras, comprasBorradas, cloud.comprasActualizadoEn);
            guardarBorradasSucursalesLocal(sucBorradas);
            guardarBorradasComprasLocal(comprasBorradas);
            guardarLocal(KEYS.compras, compras);
            return guardarEntregasCloud(entregas, lineas, compras, borradas, sucBorradas, comprasBorradas).then(function () {
                guardarTsCompras(Date.now());
                emitirEstadoComprasSync('saved', 'Guardado ✓');
                return { ok: true, compras: (compras || []).length };
            });
        }).catch(function (err) {
            var emsg = (err && err.message) || String(err);
            console.warn('[admin-modulos-cloud] push compras ahora', err);
            emitirEstadoComprasSync('error', 'Error nube: ' + emsg);
            return { ok: false, error: emsg };
        });
    }

    /* Un solo envío a la vez: si llega otro cambio mientras sube, se reenvía al terminar
       (dos envíos en paralelo podían dejar en la nube la versión más vieja). */
    var pushComprasOtraVez = false;

    function ejecutarPushComprasConEarly() {
        if (pushComprasProm) {
            pushComprasOtraVez = true;
            return pushComprasProm;
        }
        pushComprasProm = pushComprasAhora().then(function (res) {
            if (global.ObebeAdminMayoreoCloud &&
                ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty) {
                return ObebeAdminMayoreoCloud.publicarComprasEarlyParaNaty().then(function () {
                    return res;
                });
            }
            return res;
        }).catch(function () { return null; }).then(function (r) {
            pushComprasProm = null;
            if (pushComprasOtraVez) {
                pushComprasOtraVez = false;
                return ejecutarPushComprasConEarly();
            }
            return r;
        });
        return pushComprasProm;
    }

    function programarPushCompras() {
        if (!canSync()) return;
        emitirEstadoComprasSync('pending', 'Guardando…');
        if (pushTimers.compras) clearTimeout(pushTimers.compras);
        pushTimers.compras = setTimeout(function () {
            pushTimers.compras = null;
            ejecutarPushComprasConEarly();
        }, 450);
    }

    var pushComprasProm = null;

    /** Si hay un guardado pendiente en el timer (p. ej. al cerrar o cambiar de pestaña), lo envía ya. */
    function flushPushCompras() {
        if (pushTimers.compras) {
            clearTimeout(pushTimers.compras);
            pushTimers.compras = null;
            return ejecutarPushComprasConEarly();
        }
        return Promise.resolve(pushComprasProm).catch(function () { return null; });
    }

    /** Cancela el guardado diferido de Compras que aún no salió y espera al que ya esté en curso. */
    function cancelarYEsperarPushCompras() {
        if (pushTimers.compras) {
            clearTimeout(pushTimers.compras);
            pushTimers.compras = null;
        }
        return Promise.resolve(pushComprasProm).catch(function () { return null; });
    }

    if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('pagehide', function () {
            flushPushCompras();
        });
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') {
                flushPushCompras();
            }
        });
    }

    function marcarEntregaBorrada(id) {
        if (!id) return;
        borradasPendientes[id] = Date.now();
        var map = fusionarBorradas();
        map[id] = borradasPendientes[id];
        guardarBorradasLocal(map);
    }

    function marcarSucursalLineaBorrada(id) {
        if (!id) return;
        var map = fusionarBorradasSucursales();
        map[id] = Date.now();
        guardarBorradasSucursalesLocal(map);
    }

    function syncCotizadorSoloLectura() {
        if (!canSync()) return Promise.resolve(false);
        var Store = global.ObebeCotizadorStore;
        return ObebeAdminBackend.callAdminApi('getAdminModuloBlob', { moduleKey: 'cotizador' })
            .then(asegurarOk)
            .then(function (res) {
                var cloud = Store ? Store.desdePayloadCloud(res.payload) : null;
                var local = Store ? Store.leer() : null;
                if (!cloud || (local && (cloud.actualizadoEn || 0) <= (local.actualizadoEn || 0))) {
                    return false;
                }
                try {
                    localStorage.setItem(KEYS.cotizador, JSON.stringify(cloud));
                } catch (e) { /* ignore */ }
                return true;
            })
            .catch(function (err) {
                var msg = (err && err.message) ? String(err.message) : String(err);
                if (msg.indexOf('moduleKey no permitido') === -1) {
                    console.warn('[admin-modulos-cloud] sync cotizador lectura', err);
                }
                return false;
            });
    }

    function syncCotizador() {
        if (!canSync()) return Promise.resolve(false);
        var Store = global.ObebeCotizadorStore;
        return ObebeAdminBackend.callAdminApi('getAdminModuloBlob', { moduleKey: 'cotizador' })
            .then(asegurarOk)
            .then(function (res) {
                var cloud = Store ? Store.desdePayloadCloud(res.payload) : null;
                var local = Store ? Store.leer() : null;
                var winner = local;
                if (cloud && (!local || (cloud.actualizadoEn || 0) >= (local.actualizadoEn || 0))) {
                    winner = cloud;
                    try {
                        localStorage.setItem(KEYS.cotizador, JSON.stringify(cloud));
                    } catch (e) { /* ignore */ }
                }
                return ObebeAdminBackend.callAdminApi('setAdminModuloBlob', {
                    moduleKey: 'cotizador',
                    payload: Store ? Store.payloadParaCloud(winner) : (res.payload || [])
                }).then(asegurarOk).then(function () { return true; });
            })
            .catch(function (err) {
                // Sin redeploy de admin-api la clave 'cotizador' aún no existe: se usa solo localStorage
                var msg = (err && err.message) ? String(err.message) : String(err);
                if (msg.indexOf('moduleKey no permitido') === -1) {
                    console.warn('[admin-modulos-cloud] sync cotizador', err);
                }
                return false;
            });
    }

    function pushCotizadorNow() {
        if (!canSync()) return Promise.resolve({ ok: false, offline: true });
        var Store = global.ObebeCotizadorStore;
        return ObebeAdminBackend.callAdminApi('setAdminModuloBlob', {
            moduleKey: 'cotizador',
            payload: Store ? Store.payloadParaCloud(Store.leer()) : []
        }).then(asegurarOk).then(function () { return { ok: true }; }).catch(function (err) {
            var msg = (err && err.message) ? String(err.message) : String(err);
            if (msg.indexOf('moduleKey no permitido') !== -1) {
                msg = 'La API en Supabase no acepta el módulo "cotizador". Ejecuta deploy-admin-api.ps1 (ver DESPLIEGAR-ADMIN-API.md) con tu token de Supabase.';
            }
            if (msg.indexOf('moduleKey no permitido') === -1) {
                console.warn('[admin-modulos-cloud] push cotizador', err);
            }
            return { ok: false, error: msg };
        });
    }

    function notifyCotizadorSaved() {
        if (!canSync()) return;
        if (pushTimers.cotizador) clearTimeout(pushTimers.cotizador);
        pushTimers.cotizador = setTimeout(function () {
            pushTimers.cotizador = null;
            pushCotizadorNow();
        }, 500);
    }

    global.ObebeAdminModulosCloud = {
        canSync: canSync,
        syncApartados: syncApartados,
        syncEntregas: syncEntregasYSucursales,
        syncEntregasSoloLectura: syncEntregasSoloLectura,
        syncSucursales: syncEntregasYSucursales,
        syncSucursalesSoloLectura: syncSucursalesSoloLectura,
        syncCompras: syncEntregasYSucursales,
        syncComprasParaMayoreoCliente: syncComprasParaMayoreoCliente,
        pushComprasAhora: pushComprasAhora,
        flushPushCompras: flushPushCompras,
        fusionarCompras: fusionarCompras,
        marcarCompraBorrada: marcarCompraBorrada,
        cancelarYEsperarPushCompras: cancelarYEsperarPushCompras,
        purgarSombrasEarlyMayoreo: purgarSombrasEarlyMayoreo,
        aplicarComprasEarlyEnLocal: aplicarComprasEarlyEnLocal,
        limpiarComprasEarlyEnLocal: limpiarComprasEarlyEnLocal,
        syncCotizador: syncCotizador,
        syncCotizadorSoloLectura: syncCotizadorSoloLectura,
        pushCotizadorNow: pushCotizadorNow,
        notifyApartadosSaved: notifyApartadosSaved,
        marcarApartadoBorrado: marcarApartadoBorrado,
        notifyEntregasSaved: programarPushEntregas,
        notifySucursalesSaved: programarPushSucursales,
        notifyComprasSaved: programarPushCompras,
        notifyCotizadorSaved: notifyCotizadorSaved,
        marcarEntregaBorrada: marcarEntregaBorrada,
        marcarSucursalLineaBorrada: marcarSucursalLineaBorrada
    };
})(window);
