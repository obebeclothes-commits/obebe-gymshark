(function (global) {
    'use strict';

    var KEY_LINEAS = 'obebe_mayoreo_lineas_v1';
    var KEY_VENTAS = 'obebe_mayoreo_ventas_v1';
    var KEY_META = 'obebe_mayoreo_meta_v1';
    /** Stock actual NATY (lote inicial) */
    var FECHA_STOCK_LEGACY = '2026-10-17';

    function norm(s) {
        return String(s || '').trim().toLowerCase();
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
            console.warn('[mayoreo-store]', e);
            return false;
        }
    }

    function idLineaDesdeSheet(r) {
        return [
            norm(r.cliente) || 'naty',
            String(r.filaSheet || ''),
            norm(r.nombre),
            norm(r.talla),
            norm(r.color),
            norm(r.tipo),
            norm(r.marca),
            String(r.precioMayoreo || 0)
        ].join('::');
    }

    function claveCliente(nombre) {
        return norm(nombre) || 'naty';
    }

    function migrarFechasLineas(lineas) {
        var dirty = false;
        (lineas || []).forEach(function (l) {
            if (!l.fechaStockIso) {
                l.fechaStockIso = FECHA_STOCK_LEGACY;
                dirty = true;
            }
        });
        return dirty;
    }

    function getLineas() {
        var arr = leerJson(KEY_LINEAS, []);
        if (!Array.isArray(arr)) arr = [];
        if (migrarFechasLineas(arr)) setLineas(arr);
        return arr;
    }

    function setLineas(arr) {
        var ok = guardarJson(KEY_LINEAS, arr || []);
        if (ok && global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.notifyMayoreoNatySaved) {
            ObebeAdminMayoreoCloud.notifyMayoreoNatySaved();
        }
        return ok;
    }

    function getVentas() {
        return leerJson(KEY_VENTAS, []);
    }

    function setVentas(arr) {
        var ok = guardarJson(KEY_VENTAS, arr || []);
        if (ok && global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.notifyMayoreoNatySaved) {
            ObebeAdminMayoreoCloud.notifyMayoreoNatySaved();
        }
        return ok;
    }

    function huellaVentaMayoreo(v) {
        if (!v) return '';
        var l0 = (v.lineas && v.lineas[0]) || {};
        return [
            claveCliente(v.clienteKey),
            String(v.fechaIso || ''),
            norm(v.comprador),
            norm(l0.nombre),
            norm(l0.talla),
            String(l0.cantidad || 1)
        ].join('::');
    }

    /** Evita que la nube vuelva a meter ventas ya borradas al sincronizar. */
    function marcarVentaEliminadaEnMeta(venta) {
        if (!venta || !venta.id) return;
        var meta = leerJson(KEY_META, {});
        if (!meta.ventasEliminadas || typeof meta.ventasEliminadas !== 'object') {
            meta.ventasEliminadas = {};
        }
        if (!meta.ventasEliminadasHuellas || typeof meta.ventasEliminadasHuellas !== 'object') {
            meta.ventasEliminadasHuellas = {};
        }
        var ts = Date.now();
        meta.ventasEliminadas[venta.id] = ts;
        var hu = huellaVentaMayoreo(venta);
        if (hu) meta.ventasEliminadasHuellas[hu] = ts;
        guardarJson(KEY_META, meta);
    }

    function cantidadVendidaLinea(lineaId) {
        var total = 0;
        getVentas().forEach(function (v) {
            (v.lineas || []).forEach(function (l) {
                if (l.lineaId === lineaId) total += l.cantidad || 0;
            });
        });
        return total;
    }

    function recalcDisponible(linea) {
        var vendido = cantidadVendidaLinea(linea.id);
        linea.cantidadVendida = vendido;
        linea.cantidadDisponible = Math.max(0, (linea.cantidad || 0) - vendido);
    }

    function lineaFromSheet(r, imagenUrl) {
        var id = idLineaDesdeSheet(r);
        return {
            id: id,
            clienteKey: claveCliente(r.cliente),
            cliente: r.cliente || 'NATY',
            nombreSheet: r.nombre || '',
            nombreMostrar: r.nombre || '',
            cantidad: r.cantidad || 1,
            talla: r.talla || '',
            color: r.color || '',
            tipo: r.tipo || '',
            marca: r.marca || '',
            precioMayoreo: r.precioMayoreo || 0,
            precioRetail: r.precioRetail || 0,
            precioVentaPlaneado: r.precioVentaNatyManual ? (r.precioVentaPlaneado || 0) : 0,
            precioVentaNatyManual: !!r.precioVentaNatyManual,
            imagenUrl: imagenUrl || r.imagenUrl || '',
            filaSheet: r.filaSheet || 0,
            fechaStockIso: r.fechaStockIso || FECHA_STOCK_LEGACY,
            importadoEn: Date.now()
        };
    }

    function idLineaDesdePedidoItem(it, clienteKey) {
        if (it.inventarioId) return String(it.inventarioId);
        return [
            claveCliente(clienteKey),
            'ped',
            norm(it.nombre),
            norm(it.talla),
            norm(it.color),
            norm(it.marca),
            String(it.precioCliente || 0)
        ].join('::');
    }

    function unidadesSiPedido(pedido) {
        return (pedido && pedido.items || []).reduce(function (s, it) {
            if (!it || it.disponibilidad !== 'si') return s;
            return s + (it.cantidad || 1);
        }, 0);
    }

    /** Borrada a propósito DESPUÉS de la venta del pedido (si la venta es más nueva, el stock se repone). */
    function lineaEliminadaAProposito(id, pedido) {
        var meta = leerJson(KEY_META, {});
        var tomb = Number(meta && meta.lineasEliminadas && meta.lineasEliminadas[String(id)]) || 0;
        if (!tomb) return false;
        var tVenta = Number(pedido && pedido.ventaRetailRegistradaEn) || 0;
        /* Ventas confirmadas desde el 12/12/2026 00:50 siempre reponen su stock (el borrado pedido fue del stock anterior). */
        if (tVenta >= new Date(2026, 11, 12, 0, 50, 0).getTime()) return false;
        return tomb >= tVenta;
    }

    function itemsSiPedidoSinLinea(pedido) {
        var k = claveCliente(pedido && pedido.clienteKey);
        var lineas = getLineas();
        var faltan = [];
        (pedido && pedido.items || []).forEach(function (it) {
            if (!it || it.disponibilidad !== 'si') return;
            var id = idLineaDesdePedidoItem(it, k);
            if (lineaEliminadaAProposito(id, pedido)) return;
            var hit = lineas.find(function (l) {
                return l.id === id && l.clienteKey === k;
            });
            if (!hit) faltan.push(it);
        });
        return faltan;
    }

    function resolverImagenPedidoItem(it) {
        if (!it) return '';
        if (it.imagenUrl) return it.imagenUrl;
        if (global.ObebeAdminData && ObebeAdminData.imagenParaLineaMayoreo) {
            var filas = (global.ObebeAdminData.getEstado && ObebeAdminData.getEstado().filas) || [];
            return ObebeAdminData.imagenParaLineaMayoreo({
                ref: it.ref,
                nombre: it.nombre,
                talla: it.talla,
                color: it.color,
                tipo: it.tipo,
                marca: it.marca
            }, filas) || '';
        }
        return '';
    }

    function ingresarInventarioDesdePedido(pedido, opts) {
        opts = opts || {};
        if (!pedido || pedido.estado !== 'revisado') {
            return { ok: false, error: 'Pedido no confirmado.' };
        }
        var esperadas = unidadesSiPedido(pedido);
        var aplicadasPrev = Number(pedido.inventarioUnidadesAplicadas || 0);
        var soloFaltantes = false;
        if (pedido.inventarioAplicado && !opts.forzar) {
            var faltanPrev = itemsSiPedidoSinLinea(pedido);
            if (!faltanPrev.length) {
                return { ok: true, omitido: true, stampUnidades: aplicadasPrev < esperadas ? esperadas : 0 };
            }
            /* Venta confirmada pero líneas perdidas en sync: solo reponer faltantes. */
            soloFaltantes = true;
        }
        var k = claveCliente(pedido.clienteKey);
        var fecha = fechaLocalIso(new Date(pedido.revisadoEn || pedido.ventaRetailRegistradaEn || Date.now()));
        var lineas = getLineas();
        var nuevas = 0;
        var unidadesSumadas = 0;
        var ahora = Date.now();
        (pedido.items || []).forEach(function (it) {
            if (it.disponibilidad !== 'si') return;
            var id = idLineaDesdePedidoItem(it, k);
            if (soloFaltantes && lineaEliminadaAProposito(id, pedido)) return;
            var qty = it.cantidad || 1;
            var img = resolverImagenPedidoItem(it);
            var hit = lineas.find(function (l) {
                return l.id === id && l.clienteKey === k;
            });
            if (hit) {
                if (soloFaltantes) return;
                hit.cantidad = (hit.cantidad || 0) + qty;
                hit.fechaStockIso = fecha;
                hit.actualizadoEn = ahora;
                if (img) hit.imagenUrl = img;
                else if (it.imagenUrl) hit.imagenUrl = it.imagenUrl;
                if (it.precioCliente != null) hit.precioMayoreo = it.precioCliente;
                if (it.precioRetail != null) hit.precioRetail = it.precioRetail;
                unidadesSumadas += qty;
            } else {
                lineas.push({
                    id: id,
                    clienteKey: k,
                    cliente: pedido.clienteNombre || 'NATY',
                    nombreSheet: it.nombre || '',
                    nombreMostrar: it.nombre || '',
                    cantidad: qty,
                    talla: it.talla || '',
                    color: it.color || '',
                    tipo: it.tipo || '',
                    marca: it.marca || '',
                    precioMayoreo: it.precioCliente || 0,
                    precioRetail: it.precioRetail || 0,
                    precioVentaPlaneado: 0,
                    precioVentaNatyManual: false,
                    imagenUrl: img || '',
                    filaSheet: 0,
                    fechaStockIso: fecha,
                    importadoEn: ahora,
                    actualizadoEn: ahora,
                    pedidoOrigenId: pedido.id || ''
                });
                nuevas += 1;
                unidadesSumadas += qty;
            }
        });
        lineas.forEach(function (l) {
            recalcDisponible(l);
        });
        setLineas(lineas);
        registrarMetaImportStock(lineas.filter(function (l) { return l.clienteKey === k; }));

        var todos = leerJson('obebe_mayoreo_pedidos_v1', []);
        if (Array.isArray(todos)) {
            var pi = todos.findIndex(function (p) { return p.id === pedido.id; });
            if (pi >= 0) {
                todos[pi].inventarioAplicado = true;
                todos[pi].inventarioAplicadoEn = ahora;
                todos[pi].inventarioUnidadesAplicadas = Math.max(
                    aplicadasPrev + unidadesSumadas,
                    esperadas
                );
                guardarJson('obebe_mayoreo_pedidos_v1', todos);
                if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.notifyMayoreoNatySaved) {
                    ObebeAdminMayoreoCloud.notifyMayoreoNatySaved();
                }
            }
        }
        return { ok: true, nuevas: nuevas, unidades: unidadesSumadas, reparado: soloFaltantes };
    }

    /** Reaplica stock mayoreo de pedidos con venta confirmada si faltan líneas (p. ej. sync viejo). */
    /**
     * Las líneas creadas por pedidos con venta confirmada deben coincidir con los pedidos que existen.
     * Si el pedido se borró (o sobran piezas), se quita/ajusta la línea y se deja marca de borrado
     * para que NATY y la nube no la vuelvan a traer.
     */
    function reconciliarLineasConPedidos() {
        var pedidos = leerJson('obebe_mayoreo_pedidos_v1', []);
        if (!Array.isArray(pedidos)) pedidos = [];
        var esperado = {};
        pedidos.forEach(function (p) {
            if (!p || !p.ventaRetailRegistradaEn || p.estado !== 'revisado') return;
            var k = claveCliente(p.clienteKey);
            (p.items || []).forEach(function (it) {
                if (!it || it.disponibilidad !== 'si') return;
                var key = k + '|' + idLineaDesdePedidoItem(it, k);
                esperado[key] = (esperado[key] || 0) + (it.cantidad || 1);
            });
        });
        var lineas = getLineas();
        var tocadas = 0;
        var quitadas = [];
        var ahora = Date.now();
        var kept = lineas.filter(function (l) {
            if (!l || !l.pedidoOrigenId) return true;
            var exp = esperado[l.clienteKey + '|' + l.id] || 0;
            recalcDisponible(l);
            var vendidas = l.cantidadVendida || 0;
            if (exp <= 0) {
                if (vendidas > 0) return true;
                quitadas.push(l.id);
                tocadas += 1;
                return false;
            }
            if ((l.cantidad || 0) > exp) {
                l.cantidad = Math.max(exp, vendidas);
                l.actualizadoEn = ahora;
                recalcDisponible(l);
                tocadas += 1;
            }
            return true;
        });
        if (!tocadas) return { ok: true, tocadas: 0 };
        if (quitadas.length) {
            var meta = leerJson(KEY_META, {});
            if (!meta.lineasEliminadas || typeof meta.lineasEliminadas !== 'object') meta.lineasEliminadas = {};
            quitadas.forEach(function (id) { meta.lineasEliminadas[String(id)] = ahora; });
            guardarJson(KEY_META, meta);
        }
        setLineas(kept);
        return { ok: true, tocadas: tocadas, quitadas: quitadas.length };
    }
    function asegurarInventarioDesdePedidosConfirmados() {
        var todos = leerJson('obebe_mayoreo_pedidos_v1', []);
        try { reconciliarLineasConPedidos(); } catch (eRec) { /* no bloquear */ }
        if (!Array.isArray(todos) || !todos.length) {
            return { ok: true, reparados: 0 };
        }
        var reparados = 0;
        todos.forEach(function (p) {
            if (!p || !p.ventaRetailRegistradaEn) return;
            if (p.estado !== 'revisado') return;
            if (!itemsSiPedidoSinLinea(p).length) return;
            var r = ingresarInventarioDesdePedido(p);
            if (r && r.ok && !r.omitido) reparados += 1;
        });
        todos = leerJson('obebe_mayoreo_pedidos_v1', []);
        var dirtyFlags = false;
        if (Array.isArray(todos)) {
            todos.forEach(function (p) {
                if (!p || !p.ventaRetailRegistradaEn || p.estado !== 'revisado') return;
                var esperadas = unidadesSiPedido(p);
                var aplicadas = Number(p.inventarioUnidadesAplicadas || 0);
                if (p.inventarioAplicado && aplicadas >= esperadas && esperadas > 0) return;
                if (itemsSiPedidoSinLinea(p).length) return;
                p.inventarioAplicado = true;
                p.inventarioAplicadoEn = p.inventarioAplicadoEn || Date.now();
                if (esperadas > 0 && aplicadas < esperadas) {
                    p.inventarioUnidadesAplicadas = esperadas;
                }
                dirtyFlags = true;
                reparados += 1;
            });
            if (dirtyFlags) {
                guardarJson('obebe_mayoreo_pedidos_v1', todos);
                if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.notifyMayoreoNatySaved) {
                    ObebeAdminMayoreoCloud.notifyMayoreoNatySaved();
                }
            }
        }
        return { ok: true, reparados: reparados };
    }

    function revertirInventarioDesdePedido(pedido, opts) {
        opts = opts || {};
        if (!pedido) {
            return { ok: false, error: 'Pedido inválido.' };
        }
        if (!opts.forzar && !pedido.inventarioAplicado) {
            return { ok: true, omitido: true };
        }
        var k = claveCliente(pedido.clienteKey);
        var lineas = getLineas();
        var quitadas = [];
        (pedido.items || []).forEach(function (it) {
            if (it.disponibilidad !== 'si') return;
            var id = idLineaDesdePedidoItem(it, k);
            var qty = it.cantidad || 1;
            var idx = lineas.findIndex(function (l) {
                return l.id === id && l.clienteKey === k;
            });
            if (idx < 0) return;
            lineas[idx].cantidad = Math.max(0, (lineas[idx].cantidad || 0) - qty);
            lineas[idx].actualizadoEn = Date.now();
            if (lineas[idx].cantidad <= 0) {
                quitadas.push(lineas[idx].id);
                lineas.splice(idx, 1);
            }
        });
        /* Marca de borrado: sin ella la nube (o el usuario NATY) volvía a traer la línea quitada. */
        if (quitadas.length) {
            var metaQ = leerJson(KEY_META, {});
            if (!metaQ.lineasEliminadas || typeof metaQ.lineasEliminadas !== 'object') metaQ.lineasEliminadas = {};
            var tsQ = Date.now();
            quitadas.forEach(function (idQ) { metaQ.lineasEliminadas[String(idQ)] = tsQ; });
            guardarJson(KEY_META, metaQ);
        }
        lineas.forEach(function (l) {
            recalcDisponible(l);
        });
        setLineas(lineas);
        registrarMetaImportStock(lineas.filter(function (l) { return l.clienteKey === k; }));

        var todos = leerJson('obebe_mayoreo_pedidos_v1', []);
        if (Array.isArray(todos)) {
            var pi = todos.findIndex(function (p) { return p.id === pedido.id; });
            if (pi >= 0) {
                todos[pi].inventarioAplicado = false;
                todos[pi].inventarioAplicadoEn = null;
                guardarJson('obebe_mayoreo_pedidos_v1', todos);
                if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.notifyMayoreoNatySaved) {
                    ObebeAdminMayoreoCloud.notifyMayoreoNatySaved();
                }
            }
        }
        return { ok: true };
    }

    function importFromSheet(lineasSheet, opts) {
        opts = opts || {};
        var existentes = getLineas();
        var map = {};
        existentes.forEach(function (l) { map[l.id] = l; });

        (lineasSheet || []).forEach(function (r) {
            var id = idLineaDesdeSheet(r);
            var prev = map[id];
            if (prev) {
                prev.cantidad = r.cantidad || prev.cantidad;
                prev.precioMayoreo = r.precioMayoreo != null ? r.precioMayoreo : prev.precioMayoreo;
                prev.precioRetail = r.precioRetail != null ? r.precioRetail : prev.precioRetail;
                if (r.imagenUrl) prev.imagenUrl = r.imagenUrl;
                if (!prev.nombreMostrar || prev.nombreMostrar === prev.nombreSheet) {
                    prev.nombreSheet = r.nombre || prev.nombreSheet;
                }
            } else {
                map[id] = lineaFromSheet(r, r.imagenUrl);
            }
        });

        var lista = Object.keys(map).map(function (k) {
            var l = map[k];
            recalcDisponible(l);
            return l;
        });
        setLineas(lista);
        registrarMetaImportStock(lista);
        return lista;
    }

    function getMetaMap() {
        return leerJson(KEY_META, {});
    }

    function setMetaMap(map) {
        guardarJson(KEY_META, map || {});
        if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.notifyMayoreoNatySaved) {
            ObebeAdminMayoreoCloud.notifyMayoreoNatySaved();
        }
    }

    function registrarMetaImportStock(lineas) {
        var map = getMetaMap();
        var now = Date.now();
        var vistos = {};
        (lineas || []).forEach(function (l) {
            var k = l.clienteKey || claveCliente(l.cliente);
            if (vistos[k]) return;
            vistos[k] = true;
            if (!map[k]) map[k] = {};
            if (!map[k].fechaStockDesde) map[k].fechaStockDesde = now;
            map[k].ultimaActualizacionStock = now;
            map[k].unidadesStock = getLineasForCliente(k).reduce(function (s, x) {
                return s + (x.cantidad || 0);
            }, 0);
        });
        setMetaMap(map);
    }

    function metaCliente(clienteKey) {
        var k = claveCliente(clienteKey);
        return getMetaMap()[k] || {};
    }

    function hasLineas(clienteKey) {
        var k = claveCliente(clienteKey);
        return getLineas().some(function (l) { return l.clienteKey === k; });
    }

    function getLineasForCliente(clienteKey) {
        var k = claveCliente(clienteKey);
        return getLineas()
            .filter(function (l) { return l.clienteKey === k; })
            .map(function (l) {
                recalcDisponible(l);
                return l;
            });
    }

    function getAllLineasEnriched() {
        return getLineas().map(function (l) {
            recalcDisponible(l);
            return l;
        });
    }

    function updateLinea(id, patch) {
        var lista = getLineas();
        var idx = lista.findIndex(function (l) { return l.id === id; });
        if (idx < 0) return null;
        var l = lista[idx];
        if (patch.nombreMostrar != null) l.nombreMostrar = String(patch.nombreMostrar).trim() || l.nombreSheet;
        if (patch.precioVentaPlaneado != null) {
            var n = parseFloat(String(patch.precioVentaPlaneado).replace(/[^\d.-]/g, ''));
            l.precioVentaPlaneado = isNaN(n) ? 0 : n;
            l.precioVentaNatyManual = true;
        }
        if (patch.imagenUrl != null) l.imagenUrl = patch.imagenUrl;
        if (patch.fechaStockIso != null) l.fechaStockIso = patch.fechaStockIso;
        if (patch.cantidad != null) {
            var cq = parseInt(patch.cantidad, 10);
            if (!isNaN(cq) && cq >= 0) l.cantidad = cq;
        }
        l.actualizadoEn = Date.now();
        recalcDisponible(l);
        lista[idx] = l;
        if (!setLineas(lista)) return null;
        return l;
    }

    /** Ajusta stock disponible sin tocar ventas ya registradas (cantidad = vendido + nuevo disponible). */
    function ajustarStockDisponibleLinea(id, stockDisponible) {
        var lista = getLineas();
        var idx = lista.findIndex(function (l) { return l.id === id; });
        if (idx < 0) return { ok: false, error: 'Línea no encontrada.' };
        var l = lista[idx];
        recalcDisponible(l);
        var vendido = l.cantidadVendida || 0;
        var disp = parseInt(stockDisponible, 10);
        if (isNaN(disp) || disp < 1) return { ok: false, error: 'El stock debe ser al menos 1.' };
        l.cantidad = vendido + disp;
        l.actualizadoEn = Date.now();
        recalcDisponible(l);
        lista[idx] = l;
        if (!setLineas(lista)) return { ok: false, error: 'No se pudo guardar en el navegador.' };
        return { ok: true, linea: l };
    }

    function lineaToMayoreoRow(l) {
        return {
            id: l.id,
            cliente: l.cliente,
            nombre: l.nombreMostrar || l.nombreSheet,
            nombreSheet: l.nombreSheet,
            cantidad: l.cantidad,
            cantidadDisponible: l.cantidadDisponible,
            cantidadVendida: l.cantidadVendida,
            talla: l.talla,
            color: l.color,
            tipo: l.tipo,
            marca: l.marca,
            precioMayoreo: l.precioMayoreo,
            precioRetail: l.precioRetail,
            precioVentaPlaneado: l.precioVentaPlaneado,
            imagenUrl: l.imagenUrl,
            filaSheet: l.filaSheet,
            fechaStockIso: l.fechaStockIso || FECHA_STOCK_LEGACY
        };
    }

    function resumenGananciaCliente(clienteKey) {
        var k = claveCliente(clienteKey);
        var ventas = ventasForCliente(k);
        var map = {};
        getLineas().forEach(function (l) {
            if (l.clienteKey === k) map[l.id] = l;
        });
        var totalVendido = 0;
        var utilidadTotal = 0;
        var piezasVendidas = 0;
        ventas.forEach(function (v) {
            totalVendido += v.total || 0;
            (v.lineas || []).forEach(function (vl) {
                var q = vl.cantidad || 0;
                piezasVendidas += q;
                var ln = map[vl.lineaId];
                var costo = ln ? (ln.precioMayoreo || 0) : 0;
                var precio = vl.precioUnitario || 0;
                utilidadTotal += (precio - costo) * q;
            });
        });
        return {
            totalVendido: totalVendido,
            utilidadTotal: utilidadTotal,
            piezasVendidas: piezasVendidas
        };
    }

    function filtrarLineasStore(lineas, query) {
        query = norm(query);
        if (!query) return lineas;
        return lineas.filter(function (r) {
            var blob = [
                r.nombre, r.nombreMostrar, r.nombreSheet, r.talla, r.color, r.tipo, r.marca
            ].join(' ').toLowerCase();
            return blob.indexOf(query) >= 0;
        });
    }

    function fechaLocalIso(d) {
        d = d || new Date();
        var y = d.getFullYear();
        var m = d.getMonth() + 1;
        var day = d.getDate();
        return y + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
    }

    function normalizarFechaStockIso(fecha) {
        var s = String(fecha || '').trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
        var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (m) {
            return m[3] + '-' + (m[2].length < 2 ? '0' : '') + m[2] +
                '-' + (m[1].length < 2 ? '0' : '') + m[1];
        }
        return s;
    }

    /** Quita líneas de inventario mayoreo con esa fecha de stock (p. ej. pedido revertido). */
    function eliminarLineasPorFechaStock(clienteKey, fechaIso) {
        var k = claveCliente(clienteKey);
        fechaIso = normalizarFechaStockIso(fechaIso);
        if (!fechaIso) return { ok: false, error: 'Fecha inválida.' };
        var lineas = getLineas();
        var removed = 0;
        var skipped = 0;
        var kept = lineas.filter(function (l) {
            if (l.clienteKey !== k || l.fechaStockIso !== fechaIso) return true;
            recalcDisponible(l);
            if ((l.cantidadVendida || 0) > 0) {
                skipped += 1;
                return true;
            }
            removed += 1;
            return false;
        });
        setLineas(kept);
        registrarMetaImportStock(kept.filter(function (l) { return l.clienteKey === k; }));
        return { ok: true, removed: removed, skipped: skipped, fechaIso: fechaIso, clienteKey: k };
    }

    /** Borra líneas de inventario mayoreo por id y evita que la nube las vuelva a traer. */
    function eliminarLineasMayoreo(clienteKey, ids) {
        var k = claveCliente(clienteKey);
        var set = {};
        (ids || []).forEach(function (id) { if (id) set[String(id)] = true; });
        if (!Object.keys(set).length) return { ok: false, error: 'Sin artículos.' };
        var lineas = getLineas();
        var removed = 0;
        var kept = lineas.filter(function (l) {
            if (!l || l.clienteKey !== k || !set[String(l.id)]) return true;
            removed += 1;
            return false;
        });
        if (!removed) return { ok: false, error: 'No se encontraron esos artículos.' };
        var meta = leerJson(KEY_META, {});
        if (!meta.lineasEliminadas || typeof meta.lineasEliminadas !== 'object') meta.lineasEliminadas = {};
        var ts = Date.now();
        Object.keys(set).forEach(function (id) { meta.lineasEliminadas[id] = ts; });
        guardarJson(KEY_META, meta);
        setLineas(kept);
        registrarMetaImportStock(kept.filter(function (l) { return l.clienteKey === k; }));
        return { ok: true, removed: removed, clienteKey: k };
    }
    var KEY_LIMPIEZA_NATY_INV_2910 = 'obebe_naty_quitar_inv_20261029_v1';

    function ejecutarLimpiezaProgramadaMayoreo() {
        var chain = Promise.resolve();
        if (global.ObebeMayoreoPedidosStore) {
            if (ObebeMayoreoPedidosStore.revertirInventarioNatyPedidosSinVentaConfirmada) {
                chain = chain.then(function () {
                    return ObebeMayoreoPedidosStore.revertirInventarioNatyPedidosSinVentaConfirmada();
                });
            }
            if (ObebeMayoreoPedidosStore.quitarInventarioNatySegundoPedido2910) {
                chain = chain.then(function () {
                    return ObebeMayoreoPedidosStore.quitarInventarioNatySegundoPedido2910();
                });
            }
        }
        chain.then(function (r) {
            if (r && (r.revertido || r.migracion) && global.ObebeAdminData && ObebeAdminData.cargarInventario) {
                ObebeAdminData.cargarInventario(true);
            }
        }).catch(function () { /* ignore */ });
        return { ok: true };
    }

    function registrarVenta(payload) {
        payload = payload || {};
        var clienteKey = claveCliente(payload.clienteKey || 'naty');
        var items = payload.items || [];
        if (!nombreCompradorValido(payload.comprador)) {
            return { ok: false, error: 'Escribe el nombre del cliente.' };
        }
        if (!items.length) return { ok: false, error: 'Agrega al menos un artículo.' };

        var lineas = getLineas();
        var ventaLineas = [];
        var total = 0;

        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var linea = lineas.find(function (l) { return l.id === it.lineaId && l.clienteKey === clienteKey; });
            if (!linea) return { ok: false, error: 'Artículo no encontrado.' };
            recalcDisponible(linea);
            var qty = parseInt(it.cantidad, 10);
            if (isNaN(qty) || qty <= 0) return { ok: false, error: 'Cantidad inválida.' };
            if (qty > linea.cantidadDisponible) {
                return { ok: false, error: 'Stock insuficiente para ' + (linea.nombreMostrar || linea.nombreSheet) + '.' };
            }
            var precio = parseFloat(String(it.precioUnitario).replace(/[^\d.-]/g, ''));
            if (isNaN(precio) || precio < 0) return { ok: false, error: 'Precio inválido.' };
            var sub = precio * qty;
            total += sub;
            var precioOrigU = parseFloat(String(it.precioOriginal != null ? it.precioOriginal : precio).replace(/[^\d.-]/g, ''));
            if (isNaN(precioOrigU) || precioOrigU < 0) precioOrigU = precio;
            ventaLineas.push({
                lineaId: linea.id,
                nombre: linea.nombreMostrar || linea.nombreSheet,
                cantidad: qty,
                precioUnitario: precio,
                precioOriginal: precioOrigU,
                subtotal: sub,
                imagenUrl: linea.imagenUrl || '',
                talla: String(it.talla != null ? it.talla : linea.talla || '').trim(),
                color: String(it.color != null ? it.color : linea.color || '').trim(),
                tipo: String(it.tipo != null ? it.tipo : linea.tipo || '').trim(),
                marca: String(it.marca != null ? it.marca : linea.marca || '').trim(),
                segmento: String(it.segmento != null ? it.segmento : '').trim()
            });
        }

        var venta = {
            id: 'v_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
            fechaIso: payload.fechaIso || fechaLocalIso(),
            comprador: String(payload.comprador || '').trim(),
            metodoPago: normalizarMetodoPago(payload.metodoPago || 'efectivo'),
            clienteKey: clienteKey,
            total: total,
            lineas: ventaLineas,
            creadoEn: Date.now()
        };

        var ventas = getVentas();
        ventas.unshift(venta);
        setVentas(ventas);
        setLineas(lineas.map(function (l) {
            recalcDisponible(l);
            return l;
        }));

        return { ok: true, venta: venta };
    }

    function ventasForCliente(clienteKey) {
        var k = claveCliente(clienteKey);
        return getVentas().filter(function (v) { return v.clienteKey === k; });
    }

    function nombreCompradorValido(nombre) {
        var t = String(nombre || '').trim();
        if (!t) return false;
        return norm(t) !== 'sin nombre';
    }

    function calcularRankingClientes(clienteKey) {
        var ventas = ventasForCliente(clienteKey);
        var map = {};
        ventas.forEach(function (v) {
            var nombre = String(v.comprador || '').trim();
            if (!nombreCompradorValido(nombre)) return;
            var key = 'nom:' + norm(nombre);
            if (!map[key]) {
                map[key] = {
                    id: key,
                    nombre: nombre,
                    gasto: 0,
                    numVentas: 0,
                    articulos: 0,
                    ultimaCompraIso: '',
                    ultimaCompraTs: 0
                };
            }
            var c = map[key];
            c.gasto += v.total || 0;
            c.numVentas += 1;
            (v.lineas || []).forEach(function (l) {
                c.articulos += l.cantidad || 0;
            });
            var ts = v.creadoEn || 0;
            if (!ts && v.fechaIso) {
                var p = Date.parse(v.fechaIso);
                ts = isNaN(p) ? 0 : p;
            }
            if (ts >= c.ultimaCompraTs) {
                c.ultimaCompraTs = ts;
                c.ultimaCompraIso = v.fechaIso || c.ultimaCompraIso;
            }
            if (nombre.length >= c.nombre.length) c.nombre = nombre;
        });
        var lista = Object.keys(map).map(function (k) { return map[k]; });
        lista.sort(function (a, b) {
            if (b.gasto !== a.gasto) return b.gasto - a.gasto;
            if (b.numVentas !== a.numVentas) return b.numVentas - a.numVentas;
            return b.articulos - a.articulos;
        });
        lista.forEach(function (c, i) { c.ranking = i + 1; });
        return lista;
    }

    function filtrarRankingClientes(lista, query) {
        query = norm(query);
        if (!query) return lista || [];
        return (lista || []).filter(function (c) {
            var blob = [c.nombre, String(c.ranking)].join(' ').toLowerCase();
            return blob.indexOf(query) >= 0;
        });
    }

    function resumenActividadVenta(clienteKey) {
        var ventas = ventasForCliente(clienteKey);
        var articulosVendidos = 0;
        var totalVendido = 0;
        ventas.forEach(function (v) {
            totalVendido += v.total || 0;
            (v.lineas || []).forEach(function (l) {
                articulosVendidos += l.cantidad || 0;
            });
        });
        return {
            numVentas: ventas.length,
            articulosVendidos: articulosVendidos,
            totalVendido: totalVendido
        };
    }

    function resumenVentas(clienteKey) {
        var ventas = ventasForCliente(clienteKey);
        var hoy = fechaLocalIso();
        var ahora = new Date();
        var mes = ahora.getFullYear() + '-' + (ahora.getMonth() + 1 < 10 ? '0' : '') + (ahora.getMonth() + 1);
        var porDia = {};
        var porMes = {};
        var totalHoy = 0;
        var totalMes = 0;
        var countHoy = 0;
        var countMes = 0;

        ventas.forEach(function (v) {
            var d = v.fechaIso || '';
            var m = d.slice(0, 7);
            porDia[d] = (porDia[d] || 0) + (v.total || 0);
            porMes[m] = (porMes[m] || 0) + (v.total || 0);
            if (d === hoy) {
                totalHoy += v.total || 0;
                countHoy++;
            }
            if (m === mes) {
                totalMes += v.total || 0;
                countMes++;
            }
        });

        return {
            totalHoy: totalHoy,
            countHoy: countHoy,
            totalMes: totalMes,
            countMes: countMes,
            porDia: porDia,
            porMes: porMes,
            ventas: ventas
        };
    }

    function exportBackup() {
        return {
            lineas: getLineas(),
            ventas: getVentas(),
            exportadoEn: new Date().toISOString()
        };
    }

    function normalizarMetodoPago(mp) {
        var n = norm(mp);
        if (!n) return 'efectivo';
        if (n.indexOf('tarjeta') >= 0 || n.indexOf('credito') >= 0 || n.indexOf('crédito') >= 0) return 'tarjeta';
        if (n.indexOf('transfer') >= 0) return 'transferencia';
        if (n === 'efectivo') return 'efectivo';
        return 'efectivo';
    }

    function actualizarVenta(ventaId, clienteKey, patch) {
        patch = patch || {};
        var k = claveCliente(clienteKey);
        var ventas = getVentas();
        var idx = ventas.findIndex(function (v) {
            return v.id === ventaId && claveCliente(v.clienteKey) === k;
        });
        if (idx < 0) return { ok: false, error: 'Venta no encontrada.' };
        var v = ventas[idx];
        if (patch.comprador != null) {
            if (!nombreCompradorValido(patch.comprador)) {
                return { ok: false, error: 'Escribe un nombre de cliente válido.' };
            }
            v.comprador = String(patch.comprador).trim();
        }
        if (patch.fechaIso != null) {
            var f = String(patch.fechaIso).trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) {
                return { ok: false, error: 'Fecha inválida.' };
            }
            v.fechaIso = f;
        }
        if (patch.metodoPago != null) {
            v.metodoPago = normalizarMetodoPago(patch.metodoPago);
        }
        ventas[idx] = v;
        setVentas(ventas);
        return { ok: true, venta: v };
    }

    function actualizarLineaEnVenta(ventaId, clienteKey, lineaIdx, patch) {
        patch = patch || {};
        var k = claveCliente(clienteKey);
        var ventas = getVentas();
        var idx = ventas.findIndex(function (v) {
            return v.id === ventaId && claveCliente(v.clienteKey) === k;
        });
        if (idx < 0) return { ok: false, error: 'Venta no encontrada.' };
        var v = ventas[idx];
        var lineas = v.lineas || [];
        var li = parseInt(lineaIdx, 10);
        if (isNaN(li) || li < 0 || li >= lineas.length) {
            return { ok: false, error: 'Línea de venta no encontrada.' };
        }
        var ln = lineas[li];
        if (patch.nombre != null) ln.nombre = String(patch.nombre || '').trim();
        if (patch.tipo != null) ln.tipo = String(patch.tipo || '').trim();
        if (patch.talla != null) ln.talla = String(patch.talla || '').trim();
        if (patch.color != null) ln.color = String(patch.color || '').trim();
        if (patch.marca != null) ln.marca = String(patch.marca || '').trim();
        if (patch.segmento != null) ln.segmento = String(patch.segmento || '').trim();
        if (patch.subtotal != null || patch.precio != null) {
            var sub = parseFloat(String(patch.subtotal != null ? patch.subtotal : patch.precio).replace(/[^\d.-]/g, ''));
            if (isNaN(sub) || sub < 0) return { ok: false, error: 'Precio inválido.' };
            var qty = ln.cantidad || 1;
            ln.subtotal = sub;
            ln.precioUnitario = sub / qty;
        }
        v.total = lineas.reduce(function (acc, l) {
            return acc + (l.subtotal != null ? l.subtotal : (l.precioUnitario || 0) * (l.cantidad || 1));
        }, 0);
        ventas[idx] = v;
        setVentas(ventas);
        return { ok: true, venta: v };
    }

    function eliminarLineaDeVenta(ventaId, clienteKey, lineaIdx) {
        var k = claveCliente(clienteKey);
        var ventas = getVentas();
        var idx = ventas.findIndex(function (v) {
            return v.id === ventaId && claveCliente(v.clienteKey) === k;
        });
        if (idx < 0) return { ok: false, error: 'Venta no encontrada.' };
        var v = ventas[idx];
        var lineas = v.lineas || [];
        var li = parseInt(lineaIdx, 10);
        if (isNaN(li) || li < 0 || li >= lineas.length) {
            return { ok: false, error: 'Línea de venta no encontrada.' };
        }
        if (lineas.length <= 1) return eliminarVenta(ventaId, clienteKey);
        lineas.splice(li, 1);
        v.lineas = lineas;
        v.total = lineas.reduce(function (acc, l) {
            return acc + (l.subtotal != null ? l.subtotal : (l.precioUnitario || 0) * (l.cantidad || 1));
        }, 0);
        ventas[idx] = v;
        setVentas(ventas);
        setLineas(getLineas().map(function (l) {
            recalcDisponible(l);
            return l;
        }));
        return { ok: true };
    }

    function metaCompradoresKey(clienteKey) {
        return 'obebe_mayoreo_meta_compradores_' + claveCliente(clienteKey);
    }

    function leerMetaCompradores(clienteKey) {
        try {
            var raw = localStorage.getItem(metaCompradoresKey(clienteKey));
            return raw ? JSON.parse(raw) : {};
        } catch (e) {
            return {};
        }
    }

    function guardarMetaCompradores(clienteKey, map) {
        try {
            localStorage.setItem(metaCompradoresKey(clienteKey), JSON.stringify(map || {}));
            if (claveCliente(clienteKey) === 'naty' && global.ObebeAdminMayoreoCloud &&
                ObebeAdminMayoreoCloud.notifyMayoreoNatySaved) {
                ObebeAdminMayoreoCloud.notifyMayoreoNatySaved();
            }
        } catch (e) { /* ignore */ }
    }

    function idComprador(nombre) {
        return 'nom:' + norm(nombre);
    }

    function metaComprador(clienteKey, nombre) {
        var map = leerMetaCompradores(clienteKey);
        return map[idComprador(nombre)] || {};
    }

    function actualizarContactoComprador(clienteKey, compradorId, campos) {
        campos = campos || {};
        var nuevoNombre = String(campos.nombre || '').trim();
        if (!nuevoNombre) return { ok: false, error: 'Indica el nombre del cliente.' };
        var k = claveCliente(clienteKey);
        var ventas = getVentas();
        ventas.forEach(function (v) {
            if (claveCliente(v.clienteKey) !== k) return;
            if (idComprador(v.comprador) === compradorId) {
                v.comprador = nuevoNombre;
            }
        });
        setVentas(ventas);
        var map = leerMetaCompradores(clienteKey);
        var meta = map[compradorId] || {};
        meta.telefono = String(campos.telefono || '').trim();
        meta.link = String(campos.link || '').trim();
        meta.redPrincipal = String(campos.redPrincipal || '').trim();
        var nuevaId = idComprador(nuevoNombre);
        map[nuevaId] = meta;
        if (nuevaId !== compradorId) delete map[compradorId];
        guardarMetaCompradores(clienteKey, map);
        return { ok: true };
    }

    function eliminarVenta(ventaId, clienteKey) {
        var k = claveCliente(clienteKey);
        var ventas = getVentas();
        var idx = ventas.findIndex(function (v) {
            return v.id === ventaId && claveCliente(v.clienteKey) === k;
        });
        if (idx < 0) return { ok: false, error: 'Venta no encontrada.' };
        marcarVentaEliminadaEnMeta(ventas[idx]);
        ventas.splice(idx, 1);
        setVentas(ventas);
        setLineas(getLineas().map(function (l) {
            recalcDisponible(l);
            return l;
        }));
        return { ok: true };
    }

    global.ObebeMayoreoStore = {
        importFromSheet: importFromSheet,
        hasLineas: hasLineas,
        getLineasForCliente: getLineasForCliente,
        getAllLineasEnriched: getAllLineasEnriched,
        updateLinea: updateLinea,
        ajustarStockDisponibleLinea: ajustarStockDisponibleLinea,
        lineaToMayoreoRow: lineaToMayoreoRow,
        filtrarLineasStore: filtrarLineasStore,
        registrarVenta: registrarVenta,
        ventasForCliente: ventasForCliente,
        resumenVentas: resumenVentas,
        actualizarVenta: actualizarVenta,
        actualizarLineaEnVenta: actualizarLineaEnVenta,
        eliminarLineaDeVenta: eliminarLineaDeVenta,
        eliminarVenta: eliminarVenta,
        normalizarMetodoPago: normalizarMetodoPago,
        resumenActividadVenta: resumenActividadVenta,
        calcularRankingClientes: calcularRankingClientes,
        filtrarRankingClientes: filtrarRankingClientes,
        metaComprador: metaComprador,
        actualizarContactoComprador: actualizarContactoComprador,
        exportBackup: exportBackup,
        claveCliente: claveCliente,
        metaCliente: metaCliente,
        ingresarInventarioDesdePedido: ingresarInventarioDesdePedido,
        asegurarInventarioDesdePedidosConfirmados: asegurarInventarioDesdePedidosConfirmados,
        revertirInventarioDesdePedido: revertirInventarioDesdePedido,
        eliminarLineasPorFechaStock: eliminarLineasPorFechaStock,
        eliminarLineasMayoreo: eliminarLineasMayoreo,
        reconciliarLineasConPedidos: reconciliarLineasConPedidos,
        ejecutarLimpiezaProgramadaMayoreo: ejecutarLimpiezaProgramadaMayoreo,
        resumenGananciaCliente: resumenGananciaCliente,
        FECHA_STOCK_LEGACY: FECHA_STOCK_LEGACY
    };
})(window);
