(function () {
    'use strict';

    var NAV_ADMIN = [
        {
            type: 'group',
            id: 'nav_grp_principal',
            label: 'Principal',
            children: [
                { id: 'dashboard', label: 'Dashboard', live: true },
                { id: 'registrar_venta', label: 'Registrar venta', live: true },
                { id: 'pedidos_online', label: 'Pedidos online', live: true },
                { id: 'entregas', label: 'Entregas', live: true }
            ]
        },
        {
            type: 'group',
            id: 'nav_grp_ventas',
            label: 'Ventas',
            children: [
                { id: 'ventas', label: 'Ventas', live: true },
                { id: 'apartados', label: 'Apartados', live: true },
                { id: 'cotizador', label: 'Cotizador', live: true },
                { id: 'clientes', label: 'Clientes', live: true }
            ]
        },
        {
            type: 'group',
            id: 'nav_grp_inventario',
            label: 'Inventario',
            children: [
                { id: 'inventario', label: 'Inventario', live: true },
                { id: 'sucursales', label: 'Sucursales', live: true },
                { id: 'compras', label: 'Compras', live: true },
                { id: 'historico', label: 'Histórico', live: true }
            ]
        },
        {
            type: 'group',
            id: 'nav_grp_mayoreo',
            label: 'Mayoreo',
            children: [
                { id: 'mayoreo', label: 'Mayoreo', live: true },
                { id: 'pedidos_mayoreo', label: 'Pedidos mayoreo', live: true },
                { id: 'usuarios_mayoreo', label: 'Usuarios', live: true }
            ]
        }
    ];

    var MODULOS_MAYOREO_CLIENTE = [
        { id: 'dashboard_mayoreo', label: 'Dashboard', live: true },
        { id: 'mayoreo', label: 'Inventario', live: true },
        { id: 'pedidos_mayoreo', label: 'Pedidos', live: true },
        { id: 'registrar_venta_mayoreo', label: 'Registrar venta', live: true },
        { id: 'ventas_mayoreo', label: 'Ventas', live: true },
        { id: 'clientes_mayoreo', label: 'Clientes', live: true }
    ];

    var navGruposAbiertos = {
        nav_grp_principal: true,
        nav_grp_ventas: false,
        nav_grp_inventario: false,
        nav_grp_mayoreo: false
    };

    function navEstructura(user) {
        if (user && ObebeAdminAuth.esMayoreoCliente(user)) {
            return MODULOS_MAYOREO_CLIENTE.map(function (m) {
                return { type: 'link', id: m.id, label: m.label, live: m.live };
            });
        }
        return NAV_ADMIN;
    }

    function navModulosFlat(user) {
        var out = [];
        navEstructura(user).forEach(function (entry) {
            if (entry.type === 'link') out.push(entry);
            else if (entry.children) {
                entry.children.forEach(function (c) { out.push(c); });
            }
        });
        return out;
    }

    function moduloPermitido(id) {
        return navModulosFlat(userActual).some(function (m) { return m.id === id; });
    }

    function navBadgeHtml(live) {
        if (live === false) return ' <span class="badge-soon">Próximo</span>';
        if (live === 'partial') return ' <span class="badge-soon">Parcial</span>';
        return '';
    }

    function navGrupoContieneModulo(grupo, modId) {
        return (grupo.children || []).some(function (c) { return c.id === modId; });
    }

    function idsGruposNav(user) {
        var ids = [];
        navEstructura(user).forEach(function (entry) {
            if (entry.type === 'group') ids.push(entry.id);
        });
        return ids;
    }

    /** Solo un grupo abierto; exceptoId = null cierra todos. */
    function sincronizarGruposNavAbiertos(exceptoId) {
        idsGruposNav(userActual).forEach(function (gid) {
            navGruposAbiertos[gid] = exceptoId != null && gid === exceptoId;
        });
    }

    function asegurarGrupoAbiertoParaVista() {
        var abierto = null;
        navEstructura(userActual).forEach(function (entry) {
            if (entry.type === 'group' && navGrupoContieneModulo(entry, vistaActual)) {
                abierto = entry.id;
            }
        });
        sincronizarGruposNavAbiertos(abierto);
    }

    function errorMayoreoVisible(msg) {
        var t = String(msg || '').trim();
        if (!t) return null;
        if (/cannot read properties|is not a function|undefined|null/i.test(t)) return null;
        return t;
    }

    function importarMayoreoSheetAlStore(clienteKeyOpcional) {
        if (!datosCache) datosCache = { filas: [], lineasMayoreo: [], errorMayoreo: null };
        var filasInv = datosCache.filas || [];
        var sheet = datosCache.lineasMayoreo || [];
        if (clienteKeyOpcional) {
            sheet = ObebeAdminData.filtrarLineasPorClienteMayoreo(sheet, clienteKeyOpcional);
        }
        if (!sheet.length) return;
        var enriquecidas = ObebeAdminData.enriquecerLineasMayoreoImagenes(sheet, filasInv);
        ObebeMayoreoStore.importFromSheet(enriquecidas);
    }

    function lineasDesdeStoreParaCalculo(clienteKey) {
        if (!datosCache) datosCache = { filas: [], lineasMayoreo: [], errorMayoreo: null };
        var filasInv = datosCache.filas || [];
        var raw = clienteKey
            ? ObebeMayoreoStore.getLineasForCliente(clienteKey)
            : ObebeMayoreoStore.getAllLineasEnriched();
        return raw.map(function (l) {
            var row = ObebeMayoreoStore.lineaToMayoreoRow(l);
            if (!row.imagenUrl) {
                row.imagenUrl = ObebeAdminData.imagenParaLineaMayoreo({
                    nombre: l.nombreSheet,
                    talla: l.talla,
                    color: l.color,
                    tipo: l.tipo,
                    marca: l.marca
                }, filasInv);
                if (row.imagenUrl) ObebeMayoreoStore.updateLinea(l.id, { imagenUrl: row.imagenUrl });
            }
            row.utilidadLinea = (row.precioRetail || 0) - (row.precioMayoreo || 0);
            return row;
        });
    }

    function datosMayoreoParaVista() {
        if (!datosCache) {
            datosCache = { filas: [], lineasMayoreo: [], errorMayoreo: null };
        }
        var vistaCliente = ObebeAdminAuth.esMayoreoCliente(userActual);
        var clienteKey = vistaCliente && userActual.clienteMayoreo ? userActual.clienteMayoreo : '';
        if ((datosCache.lineasMayoreo || []).length) {
            importarMayoreoSheetAlStore(vistaCliente ? clienteKey : null);
        }
        var lineas = vistaCliente
            ? lineasDesdeStoreParaCalculo(clienteKey)
            : lineasDesdeStoreParaCalculo(null);
        var clientes = ObebeAdminData.calcularClientesMayoreo(lineas);
        var resumen = ObebeAdminData.calcularResumenMayoreo(clientes, lineas);
        return {
            lineasMayoreo: lineas,
            clientesMayoreo: clientes,
            resumenMayoreo: resumen,
            errorMayoreo: errorMayoreoVisible(datosCache.errorMayoreo),
            vistaCliente: vistaCliente,
            usarStoreLocal: true,
            filasInv: datosCache.filas || [],
            clienteKey: vistaCliente && userActual.clienteMayoreo ? userActual.clienteMayoreo : ''
        };
    }

    var vistaActual = 'dashboard';
    var datosCache = null;
    var userActual = null;

    var elLogin = document.getElementById('adminLoginView');
    var elApp = document.getElementById('adminAppView');
    var elContent = document.getElementById('adminModuleContent');
    var elTitle = document.getElementById('adminPageTitle');
    var elNav = document.getElementById('adminNav');
    var elSidebar = document.getElementById('adminSidebar');
    var elBackdrop = document.getElementById('adminSidebarBackdrop');
    var elUserChip = document.getElementById('adminUserChip');

    function esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/"/g, '&quot;');
    }

    function tagStock(stock) {
        if (stock <= 0) return '<span class="admin-tag admin-tag-danger">Agotado</span>';
        if (stock <= 2) return '<span class="admin-tag admin-tag-warn">Bajo (' + stock + ')</span>';
        return '<span class="admin-tag admin-tag-ok">' + stock + '</span>';
    }

    function renderNav() {
        var html = navEstructura(userActual).map(function (entry) {
            if (entry.type === 'link') {
                return '<button type="button" data-module="' + esc(entry.id) + '" class="' +
                    (entry.id === vistaActual ? 'active' : '') + '">' +
                    esc(entry.label) + navBadgeHtml(entry.live) + '</button>';
            }
            var abierto = !!navGruposAbiertos[entry.id];
            var hijoActivo = navGrupoContieneModulo(entry, vistaActual);
            var items = (entry.children || []).map(function (c) {
                return '<button type="button" data-module="' + esc(c.id) + '" class="admin-nav-sub' +
                    (c.id === vistaActual ? ' active' : '') + '">' +
                    esc(c.label) + navBadgeHtml(c.live) + '</button>';
            }).join('');
            return '<div class="admin-nav-group' + (abierto ? ' is-open' : '') + '" data-nav-group="' + esc(entry.id) + '">' +
                '<button type="button" class="admin-nav-group-toggle' + (hijoActivo ? ' has-active' : '') +
                '" data-nav-toggle="' + esc(entry.id) + '" aria-expanded="' + (abierto ? 'true' : 'false') + '">' +
                '<span class="admin-nav-group-label">' + esc(entry.label) + '</span>' +
                '<span class="admin-nav-chevron" aria-hidden="true">' + (abierto ? '▾' : '▸') + '</span></button>' +
                '<div class="admin-nav-group-items">' + items + '</div></div>';
        }).join('');
        elNav.innerHTML = html;

        elNav.querySelectorAll('[data-nav-toggle]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var gid = btn.getAttribute('data-nav-toggle');
                if (navGruposAbiertos[gid]) {
                    sincronizarGruposNavAbiertos(null);
                } else {
                    sincronizarGruposNavAbiertos(gid);
                }
                renderNav();
            });
        });
        elNav.querySelectorAll('[data-module]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                irModulo(btn.getAttribute('data-module'));
                cerrarSidebarMovil();
            });
        });
    }

    function esVistaTelefonoAdmin() {
        return window.matchMedia('(max-width: 899px)').matches;
    }

    function textoTituloPagina(label) {
        return label || 'Admin';
    }

    function actualizarTituloPagina(label) {
        if (elTitle) elTitle.textContent = textoTituloPagina(label);
    }

    function irModulo(id) {
        var flat = navModulosFlat(userActual);
        if (userActual && !moduloPermitido(id)) {
            id = flat.length ? flat[0].id : 'dashboard';
        }
        vistaActual = id;
        var mod = flat.find(function (m) { return m.id === id; });
        actualizarTituloPagina(mod ? mod.label : 'Admin');
        asegurarGrupoAbiertoParaVista();
        renderNav();
        renderModulo(id);
    }

    function cerrarSidebarMovil() {
        elSidebar.classList.remove('open');
        elBackdrop.classList.add('admin-hidden');
    }

    function abrirSidebarMovil() {
        elSidebar.classList.add('open');
        elBackdrop.classList.remove('admin-hidden');
    }

    function resumenInventarioVacio() {
        return {
            unidades: 0, articulosUnicos: 0, agotados: 0, valorEstimado: 0,
            porMarca: {}, porSegmento: { Hombre: 0, Mujer: 0 }
        };
    }

    function promesaConTimeout(prom, ms) {
        return new Promise(function (resolve) {
            var listo = false;
            function fin(val) {
                if (listo) return;
                listo = true;
                resolve(val);
            }
            prom.then(function (v) { fin(v); }).catch(function (e) { fin({ __error: e }); });
            setTimeout(function () { fin({ __timeout: true }); }, ms);
        });
    }

    function baseDatosMayoreoCliente(inv) {
        inv = inv || {};
        return {
            filas: inv.filas || [],
            resumen: inv.resumen || resumenInventarioVacio(),
            encabezadosFila2: inv.encabezadosFila2 || [],
            errorInventario: inv.errorInventario || null,
            ventas: [],
            resumenVentas: ObebeAdminData.calcularResumenVentas([]),
            errorVentas: null,
            clientes: [],
            lineasMayoreo: [],
            clientesMayoreo: [],
            resumenMayoreo: ObebeAdminData.calcularResumenMayoreo([], []),
            errorMayoreo: null
        };
    }

    function cargarDatosMayoreoCliente(forzar) {
        var key = userActual && userActual.clienteMayoreo ? userActual.clienteMayoreo : 'naty';
        var tieneLocal = ObebeMayoreoStore.hasLineas(key);
        var necesitaSheet = !!forzar || !tieneLocal;

        if (tieneLocal && !forzar) {
            return Promise.resolve(baseDatosMayoreoCliente({ filas: [] }));
        }

        var invProm = promesaConTimeout(
            ObebeAdminData.cargarInventario(!!forzar).catch(function (err) {
                return {
                    filas: [],
                    resumen: resumenInventarioVacio(),
                    encabezadosFila2: [],
                    errorInventario: err.message || String(err)
                };
            }),
            12000
        );

        return invProm.then(function (inv) {
            if (inv && inv.__timeout) {
                inv = { filas: [], resumen: resumenInventarioVacio(), encabezadosFila2: [] };
            } else if (inv && inv.__error) {
                inv = {
                    filas: [],
                    resumen: resumenInventarioVacio(),
                    encabezadosFila2: [],
                    errorInventario: inv.__error.message || String(inv.__error)
                };
            }
            var base = baseDatosMayoreoCliente(inv);
            if (!necesitaSheet) return base;
            if (typeof ObebeAdminData.cargarMayoreo !== 'function') {
                return base;
            }
            return promesaConTimeout(ObebeAdminData.cargarMayoreo(!!forzar), 20000).then(function (m) {
                if (m && m.__timeout) {
                    base.errorMayoreo = 'No se pudo conectar a MAYOREO a tiempo. Si ya importaste, usa los datos locales.';
                    return base;
                }
                if (m && m.__error) {
                    base.errorMayoreo = m.__error.message || String(m.__error);
                    return base;
                }
                base.lineasMayoreo = m.lineasMayoreo;
                base.clientesMayoreo = m.clientesMayoreo;
                base.resumenMayoreo = m.resumenMayoreo;
                base.errorMayoreo = m.error || null;
                if ((m.lineasMayoreo || []).length) {
                    importarMayoreoSheetAlStore(key);
                }
                return base;
            });
        });
    }

    function enriquecerInventarioNatyEnFondo() {
        if (!userActual || !ObebeAdminAuth.esMayoreoCliente(userActual)) return;
        ObebeAdminData.cargarInventario(false).then(function (inv) {
            if (!datosCache) datosCache = baseDatosMayoreoCliente(inv);
            else datosCache.filas = inv.filas || [];
            if (vistaActual === 'ventas_mayoreo' || vistaActual === 'registrar_venta_mayoreo' ||
                vistaActual === 'dashboard_mayoreo' || vistaActual === 'pedidos_mayoreo' ||
                vistaActual === 'mayoreo') {
                renderModulo(vistaActual);
            }
        }).catch(function () { /* fotos opcionales */ });
    }

    function armarDatosParcialesDesdeInventario(inv) {
        inv = inv || {};
        return {
            filas: inv.filas || [],
            resumen: inv.resumen || resumenInventarioVacio(),
            encabezadosFila2: inv.encabezadosFila2 || [],
            ventas: (datosCache && datosCache.ventas) || [],
            resumenVentas: (datosCache && datosCache.resumenVentas) || ObebeAdminData.calcularResumenVentas([]),
            errorVentas: null,
            clientes: (datosCache && datosCache.clientes) || [],
            lineasMayoreo: (datosCache && datosCache.lineasMayoreo) || [],
            clientesMayoreo: (datosCache && datosCache.clientesMayoreo) || [],
            resumenMayoreo: (datosCache && datosCache.resumenMayoreo) ||
                ObebeAdminData.calcularResumenMayoreo([], []),
            errorMayoreo: null
        };
    }

    function cargarDatos(forzar) {
        var soloMayoreo = userActual && ObebeAdminAuth.esMayoreoCliente(userActual);
        var pintadoRapido = false;
        if (!soloMayoreo && !forzar && ObebeAdminData.snapshotInventarioCacheLocal) {
            var rapido = ObebeAdminData.snapshotInventarioCacheLocal();
            if (rapido && rapido.filas && rapido.filas.length) {
                datosCache = armarDatosParcialesDesdeInventario(rapido);
                renderModulo(vistaActual);
                pintadoRapido = true;
            }
        }
        if (!soloMayoreo && !pintadoRapido) {
            elContent.innerHTML = '<div class="admin-loading">Cargando INVENTARIO…</div>';
        } else if (soloMayoreo) {
            var keyNaty = userActual && userActual.clienteMayoreo ? userActual.clienteMayoreo : 'naty';
            if (!ObebeMayoreoStore.hasLineas(keyNaty)) {
                elContent.innerHTML = '<div class="admin-loading">Importando compras (solo la primera vez)…</div>';
            }
        }
        var prom;
        if (soloMayoreo) {
            prom = cargarDatosMayoreoCliente(!!forzar);
        } else {
            prom = ObebeAdminData.cargarTodo(!!forzar);
        }
        return prom.then(function (d) {
            datosCache = d;
            if (!soloMayoreo && pintadoRapido) {
                renderModulo(vistaActual);
            }
            if (soloMayoreo) {
                enriquecerInventarioNatyEnFondo();
            }
            if (!soloMayoreo && (d.lineasMayoreo || []).length) {
                importarMayoreoSheetAlStore(null);
            }
            /* No limpiar/revertir ofertas semanales al abrir admin: borraba la columna Y
               en cualquier navegador sin la marca localStorage y quitaba las promos de la web. */
            return d;
        }).catch(function (err) {
            if (soloMayoreo) {
                datosCache = datosCache || baseDatosMayoreoCliente({ filas: [] });
                enriquecerInventarioNatyEnFondo();
                return datosCache;
            }
            throw err;
        });
    }

    function bannerFase() {
        return '<div class="admin-banner info">Inventario, ventas y tienda en <strong>Supabase</strong>. ' +
            'Actualiza <code>obebe-data-config.js</code> con el mismo proyecto.</div>';
    }

    function graficoBarrasVentas(buckets, titulo, meta, ariaLabel, optsChart) {
        optsChart = optsChart || {};
        var scrollMovil = !!optsChart.scrollMovil;
        buckets = buckets || [];
        var max = 0;
        buckets.forEach(function (b) {
            if (b.monto > max) max = b.monto;
        });
        var cols = buckets.map(function (b) {
            var pct = max > 0 ? Math.round((b.monto / max) * 100) : 0;
            if (b.monto > 0 && pct < 4) pct = 4;
            var valFull = b.monto > 0 ? ObebeAdminData.formatoMoney(b.monto) : '—';
            var val = valFull;
            var cnt = b.count || 0;
            var inBar = cnt > 0
                ? '<span class="admin-bar-infill">' + cnt + '</span>'
                : '';
            var tip = b.label + ': ' + valFull + (cnt ? ' · ' + cnt + ' artículos' : '');
            return '<div class="admin-bar-col" title="' + esc(tip) + '">' +
                '<span class="admin-bar-val">' + (b.monto > 0 ? esc(val) : '') + '</span>' +
                '<div class="admin-bar-track"><div class="admin-bar-fill" style="height:' + pct + '%">' +
                inBar + '</div></div>' +
                '<span class="admin-bar-lbl">' + esc(b.label) + '</span></div>';
        }).join('');
        var chartInner;
        if (!cols) {
            chartInner = '<p class="admin-muted-text">Sin datos de ventas</p>';
        } else if (scrollMovil) {
            chartInner = '<div class="admin-bar-chart-scroll"><div class="admin-bar-chart admin-bar-chart--mobile-scroll" style="--bar-cols:' +
                buckets.length + '" role="img" aria-label="' + esc(ariaLabel) + '">' + cols + '</div></div>';
        } else {
            chartInner = '<div class="admin-bar-chart" role="img" aria-label="' + esc(ariaLabel) + '">' + cols + '</div>';
        }
        return '<div class="admin-panel admin-panel-chart">' +
            '<div class="admin-panel-head"><h3>' + esc(titulo) + '</h3>' +
            '<span class="admin-panel-head-meta">' + esc(meta) + '</span></div>' +
            chartInner + '</div>';
    }

    function optsChartVentasMovil() {
        return { scrollMovil: esVistaTelefonoAdmin() };
    }

    function graficoBarrasVentasPorMes(ventas) {
        return graficoBarrasVentas(
            ObebeAdminData.ventasPorMes(ventas, 12),
            'Ventas por mes',
            'Últimos 12 meses',
            'Gráfico de ventas por mes',
            optsChartVentasMovil()
        );
    }

    function graficoBarrasVentasPorAnio(ventas) {
        return graficoBarrasVentas(
            ObebeAdminData.ventasPorAnio(ventas, 5),
            'Ventas por año',
            'Por año calendario',
            'Gráfico de ventas por año',
            optsChartVentasMovil()
        );
    }

    function graficoBarrasVentasPorSemana(ventas) {
        return graficoBarrasVentas(
            ObebeAdminData.ventasPorSemana(ventas, 12),
            'Ventas por semana',
            'Últimas 12 semanas',
            'Gráfico de ventas por semana',
            optsChartVentasMovil()
        );
    }

    function panelVentasDashboardKpis(sv, titulo) {
        if (!sv) sv = { hoy: {}, semana: {}, mes: {} };
        var errV = null;
        if (datosCache && datosCache.errorVentas != null && ObebeAdminData.errorVentasParaUi) {
            errV = ObebeAdminData.errorVentasParaUi(datosCache.errorVentas);
        } else if (datosCache && typeof datosCache.errorVentas === 'string') {
            errV = datosCache.errorVentas.trim() || null;
        }
        var aviso = errV
            ? '<p class="admin-ventas-aviso">' + esc(errV) + '</p>' : '';
        return '<div class="admin-panel admin-panel-ventas admin-panel-ventas--focus">' +
            '<div class="admin-panel-head"><h3>' + esc(titulo || 'Ventas') + '</h3></div>' +
            '<div class="admin-panel-ventas-body">' + aviso +
            '<div class="admin-kpi-grid admin-kpi-grid--ventas-focus">' +
            kpiDestacado('Hoy', ObebeAdminData.formatoMoney(sv.hoy.monto || 0),
                (sv.hoy.count || 0) + ' artículos · ' + ObebeAdminData.etiquetaDia()) +
            kpiDestacado('Semana', ObebeAdminData.formatoMoney(sv.semana.monto || 0),
                (sv.semana.count || 0) + ' artículos · ' + ObebeAdminData.etiquetaRangoSemana()) +
            kpiDestacado('Mes actual', ObebeAdminData.formatoMoney(sv.mes.monto || 0),
                (sv.mes.count || 0) + ' artículos · ' + ObebeAdminData.etiquetaMesActual()) +
            '</div></div></div>';
    }

    function panelVentasDashboard(sv, ventas) {
        return panelVentasDashboardKpis(sv, 'General') + graficoBarrasVentasPorMes(ventas || []);
    }

    function kpiDestacado(label, value, hint) {
        return '<div class="admin-kpi admin-kpi--destacado">' +
            '<div class="label">' + esc(label) + '</div>' +
            '<div class="value">' + esc(String(value)) + '</div>' +
            (hint ? '<div class="hint">' + esc(hint) + '</div>' : '') + '</div>';
    }

    function clienteMayoreoKey() {
        return userActual && userActual.clienteMayoreo ? userActual.clienteMayoreo : 'naty';
    }

    function ventasLineasNatyCache() {
        var filasInv = datosCache && datosCache.filas ? datosCache.filas : [];
        return ObebeAdminMayoreoVentas.ventasMayoreoLineasRetail(clienteMayoreoKey(), filasInv);
    }

    function clientesMayoreoConRegistrados(lista) {
        var out = (lista || []).slice();
        try {
            var reg = (window.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.clientesRegistrados)
                ? ObebeAdminMayoreoCloud.clientesRegistrados() : [];
            reg.forEach(function (c) {
                if (!out.some(function (x) { return String(x.id || '').toLowerCase() === c.clave; })) {
                    out.push({ id: c.clave, nombre: c.nombre });
                }
            });
        } catch (e) { /* ignore */ }
        return out;
    }

    function nombreVendedorMayoreo() {
        return (userActual && (userActual.nombre || userActual.usuario)) || 'NATY';
    }

    function opcionesEdicionVentasMayoreo() {
        var key = clienteMayoreoKey();
        return {
            vendedor: nombreVendedorMayoreo(),
            guardarEdicion: function (venta, campos) {
                return ObebeAdminMayoreoVentas.guardarEdicionVentaMayoreoRetail(key, venta, campos);
            },
            eliminarLinea: function (venta) {
                return ObebeAdminMayoreoVentas.eliminarLineaVentaMayoreoRetail(key, venta);
            },
            clientesNombres: function () {
                return ObebeAdminMayoreoVentas.clientesPerfilDesdeMayoreo
                    ? ObebeAdminMayoreoVentas.clientesPerfilDesdeMayoreo(key).map(function (c) { return c.nombre; })
                    : [];
            }
        };
    }

    function opcionesMountRetailMayoreo() {
        var key = clienteMayoreoKey();
        var filasInv = datosCache ? (datosCache.filas || []) : [];
        var clientesRank = ObebeAdminMayoreoVentas.clientesRetailDesdeRanking(key);
        return {
            filas: [],
            clientes: clientesRank,
            vendedor: nombreVendedorMayoreo(),
            mayoreo: {
                clienteKey: key,
                clientes: clientesRank,
                getFilas: function () {
                    return ObebeAdminMayoreoVentas.filasRetailDesdeInventarioMayoreo(key, filasInv);
                }
            },
            getFilas: function () {
                return ObebeAdminMayoreoVentas.filasRetailDesdeInventarioMayoreo(key, filasInv);
            },
            onVentaRegistrada: function () {
                onVentaRegistradaMayoreoDesdeRetail();
            }
        };
    }

    function onVentaRegistradaMayoreoDesdeRetail() {
        pintarTablaVentasUltimasMayoreo();
        remountRetailRegistrarVentaMayoreo();
        if (vistaActual === 'mayoreo') renderModulo('mayoreo');
        if (vistaActual === 'dashboard_mayoreo') renderDashboardMayoreo();
        if (vistaActual === 'ventas_mayoreo') renderVentasMayoreo();
        if (vistaActual === 'clientes_mayoreo') renderModulo('clientes_mayoreo');
    }

    function remountRetailRegistrarVentaMayoreo() {
        if (vistaActual !== 'registrar_venta_mayoreo') return;
        var mount = document.getElementById('adminVentaRetailMount');
        if (mount && window.ObebeAdminVentasRetail) {
            ObebeAdminVentasRetail.mount(mount, opcionesMountRetailMayoreo());
        }
    }

    function pintarTablaVentasUltimasMayoreo() {
        var el = document.getElementById('adminVentasUltimasTable');
        if (!el) return;
        var recientes = ventasOrdenRecientes(ventasLineasNatyCache()).slice(0, 5);
        ObebeAdminVentasRegistro.renderInto(el, recientes, {
            editable: true,
            edicionMayoreo: opcionesEdicionVentasMayoreo(),
            limite: 5,
            getVentas: function () {
                return ventasOrdenRecientes(ventasLineasNatyCache()).slice(0, 5);
            },
            onChanged: onVentaRegistradaMayoreoDesdeRetail
        });
    }

    function pintarTablaVentasRegistroMayoreo() {
        var el = document.getElementById('adminVentasTable');
        if (!el) return;
        var q = (document.getElementById('adminSearchVentas') || {}).value || '';
        var f = ObebeAdminData.filtrarVentas(ventasLineasNatyCache(), q);
        ObebeAdminVentasRegistro.renderInto(el, f, {
            editable: true,
            seleccionAlEditar: true,
            editarEnBuscador: true,
            edicionMayoreo: opcionesEdicionVentasMayoreo(),
            limite: 500,
            getVentas: function () {
                var qq = (document.getElementById('adminSearchVentas') || {}).value || '';
                return ObebeAdminData.filtrarVentas(ventasLineasNatyCache(), qq);
            },
            onChanged: onVentaRegistradaMayoreoDesdeRetail
        });
    }

    function renderVentasMayoreo() {
        var lineas = ventasLineasNatyCache();
        var sv = ObebeAdminData.calcularResumenVentas(lineas);
        var cuentasSemHtml = ObebeAdminData.topEntries(sv.porCuentaSemana, 8).map(function (x) {
            return '<tr><td>' + esc(x.key) + '</td><td>' + ObebeAdminData.formatoMoney(x.val) + '</td></tr>';
        }).join('');
        var cuentasMesHtml = ObebeAdminData.topEntries(sv.porCuentaMes, 8).map(function (x) {
            return '<tr><td>' + esc(x.key) + '</td><td>' + ObebeAdminData.formatoMoney(x.val) + '</td></tr>';
        }).join('');
        elContent.innerHTML =
            panelVentasDashboard(sv, lineas) +
            '<div class="admin-ventas-cuentas-grid">' +
            '<div class="admin-panel"><div class="admin-panel-head"><h3>Dinero por cuenta (semana)</h3></div>' +
            '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Cuenta</th><th>Total</th></tr></thead><tbody>' +
            (cuentasSemHtml || '<tr><td colspan="2">Sin datos</td></tr>') + '</tbody></table></div></div>' +
            '<div class="admin-panel"><div class="admin-panel-head"><h3>Dinero por cuenta (mes)</h3></div>' +
            '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Cuenta</th><th>Total</th></tr></thead><tbody>' +
            (cuentasMesHtml || '<tr><td colspan="2">Sin datos</td></tr>') + '</tbody></table></div></div></div>' +
            graficoBarrasVentasPorSemana(lineas) +
            graficoBarrasVentasPorAnio(lineas) +
            '<div class="admin-panel">' +
            '<div class="admin-panel-head admin-panel-head--ventas-reg">' +
            '<h3>Registro de ventas</h3>' +
            '<div class="admin-panel-head-actions">' +
            '<button type="button" class="admin-btn admin-btn-primary admin-vr-edit-buscador" id="adminVrModoEditar">Editar</button>' +
            '<input type="search" class="admin-search" id="adminSearchVentas" placeholder="Buscar artículo, cliente, vendedor…">' +
            '</div></div>' +
            '<div id="adminVentasTable"></div></div>';
        pintarTablaVentasRegistroMayoreo();
        bindSearch('adminSearchVentas', pintarTablaVentasRegistroMayoreo);
    }

    function renderRegistrarVentaMayoreo() {
        elContent.innerHTML =
            '<div id="adminVentaRetailMount"></div>' +
            '<div class="admin-panel admin-panel-ventas-ultimas">' +
            '<div class="admin-panel-head admin-panel-head--ventas-reg">' +
            '<h3>Últimas 5 ventas</h3>' +
            '<div class="admin-panel-head-actions">' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-module="ventas_mayoreo">Ver registro completo</button>' +
            '</div></div>' +
            '<div id="adminVentasUltimasTable"></div></div>';
        if (window.ObebeAdminVentasRetail) {
            ObebeAdminVentasRetail.mount(document.getElementById('adminVentaRetailMount'), opcionesMountRetailMayoreo());
        }
        pintarTablaVentasUltimasMayoreo();
        var ir = elContent.querySelector('[data-module="ventas_mayoreo"]');
        if (ir) ir.addEventListener('click', function () { irModulo('ventas_mayoreo'); });
    }

    function renderDashboardMayoreo() {
        var key = clienteMayoreoKey();
        var filasInv = datosCache ? (datosCache.filas || []) : [];
        var filasNaty = ObebeAdminMayoreoVentas.filasInventarioDesdeMayoreoCliente(key, filasInv);
        var r = ObebeAdminData.calcularResumen(filasNaty);
        var ventasLineas = ObebeAdminMayoreoVentas.lineasVentasMayoreoParaResumen(key);
        var sv = ObebeAdminData.calcularResumenVentas(ventasLineas);
        var marcasOrden = Object.keys(r.porMarca).map(function (k) {
            return { key: k, val: r.porMarca[k] };
        }).sort(function (a, b) { return b.val - a.val; });
        var marcasHtml = marcasOrden.map(function (x) {
            return '<tr><td>' + esc(x.key) + '</td><td>' + x.val + '</td></tr>';
        }).join('');
        var marcasPanel =
            '<div class="admin-panel admin-panel-marcas admin-panel-marcas--focus"><div class="admin-panel-head"><h3>Stock por marca</h3></div>' +
            '<div class="admin-panel-marcas-table"><table class="admin-table admin-table-compact admin-table-marcas"><thead><tr><th>Marca</th><th>Stock</th></tr></thead><tbody>' +
            (marcasHtml || '<tr><td colspan="2">Sin datos</td></tr>') +
            '</tbody></table></div></div>';
        var invKpiGrid =
            '<div class="admin-kpi-grid admin-kpi-grid--dashboard admin-kpi-grid--dashboard-focus">' +
            kpiDestacado('Stock total', r.unidades, '') +
            kpiDestacado('Stock Hombre / Mujer', r.porSegmento.Hombre + ' / ' + r.porSegmento.Mujer, '') +
            kpiDestacado('Valor stock', ObebeAdminData.formatoMoney(r.valorEstimado), '') +
            '</div>';
        elContent.innerHTML =
            '<div class="admin-dashboard-layout">' +
            '<div class="admin-dashboard-slot admin-dashboard-slot--ventas">' +
            panelVentasDashboardKpis(sv) + '</div>' +
            '<div class="admin-dashboard-slot admin-dashboard-slot--marcas">' + marcasPanel + '</div>' +
            '<div class="admin-dashboard-slot admin-dashboard-slot--inv-kpi">' + invKpiGrid + '</div>' +
            '<div class="admin-dashboard-slot admin-dashboard-slot--chart-mes">' +
            graficoBarrasVentasPorMes(ventasLineas) + '</div></div>';
    }

    /* Una sola vez: quita el artículo 246 del inventario de NATY (solicitado). */
    function quitarRef246Naty(key, filasInvX) {
        var KEY_246 = 'obebe_naty_borrar_ref246_20261212';
        if (String(key || '').trim().toLowerCase() !== 'naty') return;
        try {
            if (localStorage.getItem(KEY_246)) return;
            if (!(filasInvX || []).length || !window.ObebeMayoreoStore ||
                !ObebeMayoreoStore.eliminarLineasMayoreo) return;
            /* Solo líneas anteriores a esta solicitud: el stock nuevo del 246 (ventas confirmadas después) se respeta. */
            var CORTE_246 = new Date(2026, 11, 12, 0, 50, 0).getTime();
            var viejas = {};
            ObebeMayoreoStore.getLineasForCliente(key).forEach(function (l) {
                var tsL = Math.max(Number(l.importadoEn) || 0, Number(l.actualizadoEn) || 0);
                if (!tsL || tsL < CORTE_246) viejas[String(l.id)] = true;
            });
            var cand = ObebeAdminMayoreoVentas.filasInventarioDesdeMayoreoCliente(key, filasInvX)
                .filter(function (f) { return parseInt(f.ref, 10) === 246 && f.mayoreoLineaId && viejas[String(f.mayoreoLineaId)]; })
                .map(function (f) { return f.mayoreoLineaId; });
            if (!cand.length) return;
            var r246 = ObebeMayoreoStore.eliminarLineasMayoreo(key, cand);
            if (r246 && r246.ok) localStorage.setItem(KEY_246, String(Date.now()));
        } catch (e246) { /* ignore */ }
    }

    function renderInventarioMayoreoCliente() {
        var key = clienteMayoreoKey();
        if (window.ObebeMayoreoStore &&
            ObebeMayoreoStore.asegurarInventarioDesdePedidosConfirmados) {
            try { ObebeMayoreoStore.asegurarInventarioDesdePedidosConfirmados(); } catch (eA) { /* ignore */ }
        }
        var dm = datosMayoreoParaVista();
        var rm = dm.resumenMayoreo || {};
        var gan = ObebeMayoreoStore.resumenGananciaCliente(key);
        var pzas = gan.piezasVendidas || 0;
        var kpis =
            '<div class="admin-kpi-grid" id="adminMayoreoKpisInv" style="margin-bottom:1rem">' +
            kpi('Unidades', rm.articulos || 0) +
            kpi('Total invertido', ObebeAdminData.formatoMoney(rm.totalCobrado || 0)) +
            kpi('Lo vendido', ObebeAdminData.formatoMoney(gan.totalVendido || 0), pzas + ' pzas.') +
            kpi('Utilidad total', ObebeAdminData.formatoMoney(gan.utilidadTotal || 0), pzas + ' pzas.') +
            '</div>';
        quitarRef246Naty(key, datosCache.filas || []);
        var filasInv = datosCache.filas || [];
        var filas = ObebeAdminMayoreoVentas.filasInventarioDesdeMayoreoCliente(key, filasInv);
        var enc = datosCache.encabezadosFila2 || [];
        function pintarInv() {
            dm = datosMayoreoParaVista();
            rm = dm.resumenMayoreo || {};
            gan = ObebeMayoreoStore.resumenGananciaCliente(key);
            pzas = gan.piezasVendidas || 0;
            kpis =
                '<div class="admin-kpi-grid" id="adminMayoreoKpisInv" style="margin-bottom:1rem">' +
                kpi('Unidades', rm.articulos || 0) +
                kpi('Total invertido', ObebeAdminData.formatoMoney(rm.totalCobrado || 0)) +
                kpi('Lo vendido', ObebeAdminData.formatoMoney(gan.totalVendido || 0), pzas + ' pzas.') +
                kpi('Utilidad total', ObebeAdminData.formatoMoney(gan.utilidadTotal || 0), pzas + ' pzas.') +
                '</div>';
            filasInv = datosCache.filas || [];
            quitarRef246Naty(key, filasInv);
            filas = ObebeAdminMayoreoVentas.filasInventarioDesdeMayoreoCliente(key, filasInv);
            enc = datosCache.encabezadosFila2 || [];
            elContent.innerHTML = kpis + '<div id="adminInvMount"></div>';
            ObebeAdminInventario.mount(
                document.getElementById('adminInvMount'),
                filas,
                onReloadInvMayoreo,
                enc,
                {
                    soloLectura: false,
                    mayoreoInventario: { clienteKey: key },
                    columnasOcultas: ObebeAdminMayoreoVentas.COLS_INV_OCULTAS_MAYOREO
                }
            );
        }
        function onReloadInvMayoreo() {
            filasInv = datosCache ? (datosCache.filas || []) : [];
            filas = ObebeAdminMayoreoVentas.filasInventarioDesdeMayoreoCliente(key, filasInv);
            var mount = document.getElementById('adminInvMount');
            if (mount && global.ObebeAdminInventario) {
                ObebeAdminInventario.mount(
                    mount,
                    filas,
                    onReloadInvMayoreo,
                    datosCache.encabezadosFila2 || [],
                    {
                        soloLectura: false,
                        mayoreoInventario: { clienteKey: key },
                        columnasOcultas: ObebeAdminMayoreoVentas.COLS_INV_OCULTAS_MAYOREO
                    }
                );
            }
            return Promise.resolve();
        }
        pintarInv();
        if (!(filasInv || []).length) {
            ObebeAdminData.cargarInventario(false).then(function (inv) {
                if (!datosCache) datosCache = baseDatosMayoreoCliente(inv);
                else {
                    datosCache.filas = inv.filas || [];
                    datosCache.encabezadosFila2 = inv.encabezadosFila2 || datosCache.encabezadosFila2;
                }
                if (vistaActual === 'mayoreo') pintarInv();
            }).catch(function () { /* fotos opcionales */ });
        }
    }

    function renderDashboard() {
        if (!datosCache || !datosCache.resumen) {
            elContent.innerHTML = '<div class="admin-loading">Cargando dashboard…</div>';
            return;
        }
        var r = datosCache.resumen;
        var sv = datosCache.resumenVentas || {};
        if (!r.porMarca) r.porMarca = {};
        if (!r.porSegmento) r.porSegmento = { Hombre: 0, Mujer: 0 };
        var marcasOrden = Object.keys(r.porMarca).map(function (k) {
            return { key: k, val: r.porMarca[k] };
        }).sort(function (a, b) { return b.val - a.val; });
        var marcasHtml = marcasOrden.map(function (x) {
            return '<tr><td>' + esc(x.key) + '</td><td>' + x.val + '</td></tr>';
        }).join('');

        var marcasPanel =
            '<div class="admin-panel admin-panel-marcas admin-panel-marcas--focus"><div class="admin-panel-head"><h3>Stock por marca</h3></div>' +
            '<div class="admin-panel-marcas-table"><table class="admin-table admin-table-compact admin-table-marcas"><thead><tr><th>Marca</th><th>Stock</th></tr></thead><tbody>' +
            (marcasHtml || '<tr><td colspan="2">Sin datos</td></tr>') +
            '</tbody></table></div></div>';
        var invKpiGrid =
            '<div class="admin-kpi-grid admin-kpi-grid--dashboard admin-kpi-grid--dashboard-focus">' +
            kpiDestacado('Stock total', r.unidades, '') +
            kpiDestacado('Stock Hombre / Mujer', r.porSegmento.Hombre + ' / ' + r.porSegmento.Mujer, '') +
            kpiDestacado('Valor stock', ObebeAdminData.formatoMoney(r.valorEstimado), '') +
            '</div>';

        elContent.innerHTML =
            '<div class="admin-dashboard-layout">' +
            '<div class="admin-dashboard-slot admin-dashboard-slot--ventas">' +
            panelVentasDashboardKpis(sv) + '</div>' +
            '<div class="admin-dashboard-slot admin-dashboard-slot--marcas">' + marcasPanel + '</div>' +
            '<div class="admin-dashboard-slot admin-dashboard-slot--inv-kpi">' + invKpiGrid + '</div>' +
            '<div class="admin-dashboard-slot admin-dashboard-slot--chart-mes">' +
            graficoBarrasVentasPorMes(datosCache.ventas || []) + '</div></div>';
    }

    function kpi(label, value, hint) {
        return '<div class="admin-kpi"><div class="label">' + esc(label) + '</div>' +
            '<div class="value">' + esc(String(value)) + '</div>' +
            (hint ? '<div class="hint">' + esc(hint) + '</div>' : '') + '</div>';
    }

    function renderTablaBajoStock(filas, limite) {
        var bajos = filas.filter(function (r) { return r.stock > 0 && r.stock <= 2; })
            .sort(function (a, b) { return a.stock - b.stock; })
            .slice(0, limite);
        var rows = bajos.map(function (r) {
            return '<tr><td>#' + r.ref + '</td><td>' + esc(r.nombre) + '</td><td>' + esc(r.talla) + '</td>' +
                '<td>' + tagStock(r.stock) + '</td><td>' + esc(r.marca) + '</td></tr>';
        }).join('');
        return '<div class="admin-panel" style="margin-top:1rem"><div class="admin-panel-head"><h3>Existencias bajas</h3></div>' +
            '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Ref</th><th>Nombre</th><th>Talla</th><th>Stock</th><th>Marca</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="5">Ninguno con stock 1–2</td></tr>') + '</tbody></table></div></div>';
    }

    function tablaInventario(filas, limite) {
        limite = limite || 400;
        var rows = filas.slice(0, limite).map(function (r) {
            var link = ObebeAdminData.urlProductoWeb(r);
            return '<tr><td>' + r.ref + '</td><td>' + esc(r.nombre) + '</td><td>' + esc(r.marca) + '</td>' +
                '<td>' + esc(r.tipo) + '</td><td>' + esc(r.talla) + '</td><td>' + esc(r.color) + '</td>' +
                '<td>' + tagStock(r.stock) + '</td><td>' + ObebeAdminData.formatoMoney(r.precio) + '</td>' +
                '<td>' + esc(r.segmento) + '</td>' +
                '<td><a href="' + esc(link) + '" target="_blank" rel="noopener">Ver web</a></td></tr>';
        }).join('');
        var extra = filas.length > limite
            ? '<p style="padding:0.5rem 1rem;font-size:0.75rem;color:var(--admin-muted)">Mostrando ' + limite + ' de ' + filas.length + '. Usa la búsqueda para acotar.</p>' : '';
        return extra + '<div class="admin-table-wrap"><table class="admin-table"><thead><tr>' +
            '<th>Ref</th><th>Nombre</th><th>Marca</th><th>Tipo</th><th>Talla</th><th>Color</th><th>Stock</th><th>Precio</th><th>Cat.</th><th></th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="10">Sin resultados</td></tr>') + '</tbody></table></div>';
    }

    function bindSearch(inputId, renderFn) {
        var input = document.getElementById(inputId);
        if (!input) return;
        input.addEventListener('input', function () {
            renderFn(input.value);
        });
    }

    function bannerAvisoSupabase() {
        var st = ObebeAdminData.getEstado();
        var msg = st && st.avisoSupabase ? String(st.avisoSupabase).trim() : '';
        if (!msg) return '';
        return '<div class="admin-banner warn" style="margin-bottom:1rem">' + esc(msg) + '</div>';
    }

    function renderInventario() {
        function pintarInv() {
            elContent.innerHTML = '<div id="adminInvMount"></div>';
            ObebeAdminInventario.mount(
                document.getElementById('adminInvMount'),
                datosCache.filas,
                onReloadInventario,
                datosCache.encabezadosFila2
            );
        }
        function onReloadInventario() {
            return cargarDatos(true).then(function (d) {
                datosCache = d;
                if (vistaActual === 'inventario') pintarInv();
            });
        }
        pintarInv();
        ObebeAdminData.aplicarBajaStockMayoreoCollegiateHoodie().then(function (r) {
            if (r && r.aplicados > 0 && vistaActual === 'inventario') {
                return onReloadInventario();
            }
        }).catch(function () { /* ignore */ });
    }

    function renderSucursales() {
        elContent.innerHTML = '<div id="adminSucursalesMount" class="admin-sucursales-page"></div>';
        ObebeAdminSucursales.mount(document.getElementById('adminSucursalesMount'), {
            getFilas: function () {
                var st = ObebeAdminData.getEstado();
                return (st.filas && st.filas.length) ? st.filas : (datosCache.filas || []);
            },
            getClientes: function () { return datosCache.clientes || []; },
            onInventarioChanged: function () {
                function aplicarInv(inv) {
                    datosCache.filas = (inv && inv.filas) || datosCache.filas || [];
                    datosCache.resumen = (inv && inv.resumen) ||
                        ObebeAdminData.calcularResumen(datosCache.filas);
                }
                function aplicarVentas(p) {
                    if (!p) return;
                    datosCache.ventas = p.ventas || datosCache.ventas;
                    datosCache.resumenVentas = p.resumenVentas || datosCache.resumenVentas;
                    datosCache.clientes = p.clientes || datosCache.clientes;
                }
                return ObebeAdminData.cargarInventario(true).then(function (inv) {
                    aplicarInv(inv);
                    return ObebeAdminData.cargarVentas(true).then(function (p) {
                        aplicarVentas(p);
                    });
                }).catch(function () {
                    var st = ObebeAdminData.getEstado();
                    aplicarInv({ filas: st.filas });
                });
            }
        });
    }

    function linkCortoVentas(url) {
        var u = String(url || '').trim();
        if (!u) return '—';
        var href = u.indexOf('http') === 0 ? u : 'https://' + u.replace(/^\/+/, '');
        var txt = u.length > 28 ? u.slice(0, 26) + '…' : u;
        return '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(txt) + '</a>';
    }

    function ventasOrdenRecientes(list) {
        var retail = ObebeAdminData.filtrarVentas(list || [], '');
        return retail.slice().sort(function (a, b) {
            var ia = String(a.fechaIso || '');
            var ib = String(b.fechaIso || '');
            if (ia !== ib) return ia > ib ? -1 : 1;
            return (parseInt(b.filaSheet, 10) || 0) - (parseInt(a.filaSheet, 10) || 0);
        });
    }

    function bannerVentasSync() {
        if (ObebeAdminData.usarSupabase && ObebeAdminData.usarSupabase()) {
            return '<div class="admin-banner info">Ventas y stock en <strong>Supabase</strong>. La tienda debe usar <code>obebe-data-config.js</code> con el mismo origen.</div>';
        }
        if (ObebeAdminData.escrituraLocalHabilitada && ObebeAdminData.escrituraLocalHabilitada()) {
            return '<div class="admin-banner warn">Modo <strong>solo admin (local)</strong>: los cambios no se suben a Supabase ni a la tienda.</div>';
        }
        return '<div class="admin-banner warn">Configura <code>admin-config.js</code> con <strong>dataSource: supabase</strong>.</div>';
    }

    function onVentaRegistradaDesdeRetail(res) {
        var st = ObebeAdminData.getEstado();
        datosCache.filas = st.filas || datosCache.filas;
        datosCache.ventas = st.ventas || datosCache.ventas;
        datosCache.resumenVentas = ObebeAdminData.calcularResumenVentas(datosCache.ventas);
        datosCache.clientes = res.clientes || ObebeAdminData.calcularPerfilesClientes(datosCache.ventas);
        datosCache.resumen = ObebeAdminData.calcularResumen(datosCache.filas);
        if (vistaActual === 'registrar_venta') {
            pintarTablaVentasUltimas();
            remountRetailRegistrarVenta();
        }
        if (vistaActual === 'ventas') pintarTablaVentasRegistro();
    }

    function opcionesMountRetail() {
        return {
            filas: datosCache.filas || [],
            clientes: datosCache.clientes || [],
            vendedor: (userActual && userActual.nombre) ? userActual.nombre : 'OBEBE',
            getFilas: function () { return datosCache.filas || []; },
            onVentaRegistrada: onVentaRegistradaDesdeRetail
        };
    }

    function remountRetailRegistrarVenta() {
        if (vistaActual !== 'registrar_venta') return;
        var mount = document.getElementById('adminVentaRetailMount');
        if (mount && window.ObebeAdminVentasRetail) {
            ObebeAdminVentasRetail.mount(mount, opcionesMountRetail());
        }
    }

    function refrescarDatosTrasEditarVenta() {
        var st = ObebeAdminData.getEstado();
        /* Primero pintar con lo ya guardado en memoria (evita que un reload lento/fallido borre el cambio). */
        datosCache.ventas = st.ventas || datosCache.ventas;
        datosCache.resumenVentas = ObebeAdminData.calcularResumenVentas(datosCache.ventas);
        datosCache.clientes = ObebeAdminData.calcularPerfilesClientes(datosCache.ventas);
        function repintarTablasVentas() {
            if (vistaActual === 'registrar_venta') pintarTablaVentasUltimas();
            if (vistaActual === 'ventas') pintarTablaVentasRegistro();
            if (vistaActual === 'inventario' && typeof pintarInv === 'function') pintarInv();
            remountRetailRegistrarVenta();
        }
        repintarTablasVentas();
        if (ObebeAdminData.usarSupabase && ObebeAdminData.usarSupabase()) {
            return ObebeAdminData.cargarVentas(true).then(function (p) {
                if (p && Array.isArray(p.ventas)) {
                    datosCache.ventas = p.ventas;
                    datosCache.resumenVentas = p.resumenVentas || ObebeAdminData.calcularResumenVentas(p.ventas);
                    datosCache.clientes = p.clientes || datosCache.clientes;
                }
                repintarTablasVentas();
                return ObebeAdminData.cargarInventario(true).then(function (inv) {
                    if (inv && inv.filas) {
                        datosCache.filas = inv.filas;
                        datosCache.resumen = ObebeAdminData.calcularResumen(inv.filas);
                    }
                }).catch(function () { /* ignore */ });
            }).catch(function () {
                /* Si falla red/CORS, se mantienen los cambios locales ya pintados. */
            });
        }
        return Promise.resolve();
    }

    function pintarTablaVentasRegistro() {
        var el = document.getElementById('adminVentasTable');
        if (!el) return;
        var q = (document.getElementById('adminSearchVentas') || {}).value || '';
        var f = ObebeAdminData.filtrarVentas(datosCache.ventas || [], q);
        ObebeAdminVentasRegistro.renderInto(el, f, {
            editable: ObebeAdminData.edicionVentasHabilitada(),
            seleccionAlEditar: true,
            editarEnBuscador: true,
            limite: 500,
            getVentas: function () { return f; },
            onChanged: refrescarDatosTrasEditarVenta
        });
    }

    function pintarTablaVentasUltimas() {
        var el = document.getElementById('adminVentasUltimasTable');
        if (!el) return;
        var recientes = ventasOrdenRecientes(datosCache.ventas || []).slice(0, 5);
        ObebeAdminVentasRegistro.renderInto(el, recientes, {
            editable: ObebeAdminData.edicionVentasHabilitada(),
            limite: 5,
            getVentas: function () { return recientes; },
            onChanged: refrescarDatosTrasEditarVenta
        });
    }

    function renderEntregas() {
        elContent.innerHTML = '<div id="adminEntregasMount"></div>';
        ObebeAdminEntregas.mount(document.getElementById('adminEntregasMount'), {
            filas: datosCache.filas || [],
            clientes: datosCache.clientes || [],
            vendedor: (userActual && userActual.nombre) ? userActual.nombre : 'OBEBE',
            getFilas: function () { return datosCache.filas || []; },
            onInventarioActualizado: function () {
                var st = ObebeAdminData.getEstado();
                datosCache.filas = st.filas || datosCache.filas;
                datosCache.resumen = ObebeAdminData.calcularResumen(datosCache.filas);
            },
            onVentasActualizada: function () {
                return ObebeAdminData.cargarVentas(true).then(function (p) {
                    datosCache.ventas = p.ventas || datosCache.ventas;
                    datosCache.resumenVentas = p.resumenVentas || datosCache.resumenVentas;
                    datosCache.clientes = p.clientes || datosCache.clientes;
                });
            }
        });
    }

    function renderRegistrarVenta() {
        elContent.innerHTML =
            '<div id="adminVentaRetailMount"></div>' +
            '<div class="admin-panel admin-panel-ventas-ultimas">' +
            '<div class="admin-panel-head admin-panel-head--ventas-reg">' +
            '<h3>Últimas 5 ventas</h3>' +
            '<div class="admin-panel-head-actions">' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-module="ventas">Ver registro completo</button>' +
            '</div></div>' +
            '<div id="adminVentasUltimasTable"></div></div>';

        ObebeAdminVentasRetail.mount(document.getElementById('adminVentaRetailMount'), opcionesMountRetail());
        pintarTablaVentasUltimas();
        var irVentas = elContent.querySelector('[data-module="ventas"]');
        if (irVentas) {
            irVentas.addEventListener('click', function () { irModulo('ventas'); });
        }
    }

    function renderVentas() {
        var sv = datosCache.resumenVentas || {};
        var cuentasSemHtml = ObebeAdminData.topEntries(sv.porCuentaSemana, 8).map(function (x) {
            return '<tr><td>' + esc(x.key) + '</td><td>' + ObebeAdminData.formatoMoney(x.val) + '</td></tr>';
        }).join('');
        var cuentasMesHtml = ObebeAdminData.topEntries(sv.porCuentaMes, 8).map(function (x) {
            return '<tr><td>' + esc(x.key) + '</td><td>' + ObebeAdminData.formatoMoney(x.val) + '</td></tr>';
        }).join('');
        elContent.innerHTML =
            panelVentasDashboard(sv, datosCache.ventas) +
            '<div class="admin-ventas-cuentas-grid">' +
            '<div class="admin-panel"><div class="admin-panel-head"><h3>Dinero por cuenta (semana)</h3></div>' +
            '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Cuenta</th><th>Total</th></tr></thead><tbody>' +
            (cuentasSemHtml || '<tr><td colspan="2">Sin datos</td></tr>') + '</tbody></table></div></div>' +
            '<div class="admin-panel"><div class="admin-panel-head"><h3>Dinero por cuenta (mes)</h3></div>' +
            '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Cuenta</th><th>Total</th></tr></thead><tbody>' +
            (cuentasMesHtml || '<tr><td colspan="2">Sin datos</td></tr>') + '</tbody></table></div></div></div>' +
            graficoBarrasVentasPorSemana(datosCache.ventas || []) +
            graficoBarrasVentasPorAnio(datosCache.ventas || []) +
            '<div class="admin-panel">' +
            '<div class="admin-panel-head admin-panel-head--ventas-reg">' +
            '<h3>Registro de ventas</h3>' +
            '<div class="admin-panel-head-actions">' +
            '<button type="button" class="admin-btn admin-btn-primary admin-vr-edit-buscador" id="adminVrModoEditar">Editar</button>' +
            '<input type="search" class="admin-search" id="adminSearchVentas" placeholder="Buscar artículo, cliente, vendedor…">' +
            '</div></div>' +
            '<div id="adminVentasTable"></div></div>';

        pintarTablaVentasRegistro();
        bindSearch('adminSearchVentas', pintarTablaVentasRegistro);
    }

    function renderHistoricoInventario() {
        ObebeAdminInventarioHistorico.mount(elContent, {
            filas: datosCache.filas || [],
            ventas: datosCache.ventas || []
        });
    }

    function renderPlaceholder(titulo, texto, items) {
        var lis = (items || []).map(function (t) {
            return '<li><span class="num">·</span><span>' + esc(t) + '</span></li>';
        }).join('');
        elContent.innerHTML = bannerFase() +
            '<div class="admin-banner">' + esc(texto) + '</div>' +
            '<div class="admin-panel"><div class="admin-panel-head"><h3>' + esc(titulo) + '</h3></div>' +
            (lis ? '<ul class="admin-placeholder-steps">' + lis + '</ul>' : '<div style="padding:1rem;color:var(--admin-muted);font-size:0.85rem">Sin datos conectados.</div>') +
            '</div>';
    }

    function limpiarModuloAnterior() {
        if (window.ObebeAdminModulosCloud && typeof ObebeAdminModulosCloud.flushPushCompras === 'function') {
            ObebeAdminModulosCloud.flushPushCompras();
        }
        if (elContent && typeof elContent._pedidosPullCleanup === 'function') {
            elContent._pedidosPullCleanup();
            elContent._pedidosPullCleanup = null;
        }
    }

    function renderModulo(id) {
        limpiarModuloAnterior();
        if (elContent) elContent.setAttribute('data-admin-modulo', id);
        if (!datosCache && id !== 'ventas_mayoreo' && id !== 'registrar_venta_mayoreo' &&
            id !== 'dashboard_mayoreo' && id !== 'mayoreo' &&
            id !== 'clientes_mayoreo' && id !== 'pedidos_mayoreo' && id !== 'usuarios_mayoreo' &&
            id !== 'compras' && id !== 'cotizador' && id !== 'apartados') {
            elContent.innerHTML = '<div class="admin-loading">Cargando…</div>';
            cargarDatos(false).then(function () { renderModulo(id); }).catch(function (err) {
                elContent.innerHTML = '<div class="admin-banner">' + esc(err.message) + '. Verifica que el Sheet sea público para lectura.</div>';
            });
            return;
        }
        if (!datosCache && (id === 'mayoreo' || id === 'ventas_mayoreo' || id === 'registrar_venta_mayoreo' ||
            id === 'dashboard_mayoreo' || id === 'clientes_mayoreo' ||
            id === 'pedidos_mayoreo' || id === 'usuarios_mayoreo')) {
            datosCache = { filas: [], lineasMayoreo: [], errorMayoreo: null };
        }
        switch (id) {
            case 'dashboard': renderDashboard(); break;
            case 'dashboard_mayoreo': renderDashboardMayoreo(); break;
            case 'inventario': renderInventario(); break;
            case 'sucursales': renderSucursales(); break;
            case 'historico': renderHistoricoInventario(); break;
            case 'registrar_venta': renderRegistrarVenta(); break;
            case 'entregas': renderEntregas(); break;
            case 'ventas': renderVentas(); break;
            case 'cotizador':
                elContent.innerHTML = '<div id="adminCotizadorMount"></div>';
                if (window.ObebeAdminCotizador) {
                    ObebeAdminCotizador.mount(document.getElementById('adminCotizadorMount'));
                } else {
                    elContent.innerHTML = '<p class="admin-apartados-hint">No se cargó el módulo Cotizador.</p>';
                }
                break;
            case 'apartados':
                if (!datosCache) {
                    datosCache = { filas: [], ventas: [], clientes: [], resumen: null, resumenVentas: null };
                }
                elContent.innerHTML = '<div id="adminApartadosMount"></div>';
                ObebeAdminApartados.mount(document.getElementById('adminApartadosMount'), {
                    vendedor: (userActual && userActual.nombre) ? userActual.nombre : 'OBEBE',
                    clientes: datosCache.clientes || [],
                    filas: datosCache.filas || [],
                    getFilas: function () {
                        var f = datosCache.filas || [];
                        return ObebeAdminData.combinarInventarioConComprasEarly
                            ? ObebeAdminData.combinarInventarioConComprasEarly(f)
                            : f;
                    },
                    onInventarioActualizado: function () {
                        return ObebeAdminData.cargarInventario(true).then(function (inv) {
                            datosCache.filas = inv.filas || datosCache.filas;
                            datosCache.resumen = ObebeAdminData.calcularResumen(datosCache.filas);
                        }).catch(function () {
                            var st = ObebeAdminData.getEstado();
                            datosCache.filas = st.filas || datosCache.filas;
                            datosCache.resumen = ObebeAdminData.calcularResumen(datosCache.filas);
                        });
                    },
                    onVentasActualizada: function () {
                        function aplicarVentas() {
                            var st = ObebeAdminData.getEstado();
                            datosCache.ventas = st.ventas || datosCache.ventas;
                            datosCache.resumenVentas = ObebeAdminData.calcularResumenVentas(datosCache.ventas);
                            datosCache.clientes = ObebeAdminData.calcularPerfilesClientes(datosCache.ventas);
                            if (vistaActual === 'ventas') renderVentas();
                            if (vistaActual === 'dashboard') renderDashboard();
                        }
                        return ObebeAdminData.cargarVentas(true).then(function (p) {
                            if (p && p.ventas) datosCache.ventas = p.ventas;
                            if (p && p.resumenVentas) datosCache.resumenVentas = p.resumenVentas;
                            if (p && p.clientes) datosCache.clientes = p.clientes;
                            aplicarVentas();
                        }).catch(function () { aplicarVentas(); });
                    }
                });
                break;
            case 'pedidos':
                ObebeAdminPedidos.mount(elContent);
                break;
            case 'pedidos_online':
                if (typeof ObebeAdminPedidosOnline !== 'undefined' && ObebeAdminPedidosOnline.mount) {
                    ObebeAdminPedidosOnline.mount(elContent, {
                        onVentaRegistrada: function () { refrescarDatosTrasEditarVenta(); }
                    });
                } else {
                    elContent.innerHTML = '<p class="admin-msg admin-msg-error">Falta admin-pedidos-online.js</p>';
                }
                break;
            case 'clientes':
                ObebeAdminClientes.mount(elContent, datosCache.clientes || [], {
                    onChanged: function () {
                        var st = ObebeAdminData.getEstado();
                        datosCache.ventas = st.ventas || datosCache.ventas;
                        datosCache.clientes = ObebeAdminData.calcularPerfilesClientes(datosCache.ventas);
                    },
                    ventasDeCliente: function (c) {
                        return (datosCache.ventas || []).filter(function (v) {
                            return v && ('nom:' + String(v.cliente || '').trim().toLowerCase()) === c.id;
                        });
                    }
                });
                break;
            case 'mayoreo':
                if (ObebeAdminAuth.esMayoreoCliente(userActual)) {
                    renderInventarioMayoreoCliente();
                } else {
                    quitarRef246Naty('naty', (datosCache && datosCache.filas) || []);
                    ObebeAdminMayoreo.mount(elContent, datosMayoreoParaVista());
                }
                break;
            case 'registrar_venta_mayoreo':
                if (!datosCache) datosCache = { filas: [], lineasMayoreo: [], errorMayoreo: null };
                renderRegistrarVentaMayoreo();
                break;
            case 'ventas_mayoreo':
                if (!datosCache) datosCache = { filas: [], lineasMayoreo: [], errorMayoreo: null };
                renderVentasMayoreo();
                break;
            case 'clientes_mayoreo':
                (function () {
                    var ck = clienteMayoreoKey();
                    ObebeAdminClientes.mount(elContent, ObebeAdminMayoreoVentas.clientesPerfilDesdeMayoreo(ck), {
                        refrescarClientes: function () {
                            return ObebeAdminMayoreoVentas.clientesPerfilDesdeMayoreo(ck);
                        },
                        persistirCliente: function (id, campos) {
                            return ObebeMayoreoStore.actualizarContactoComprador(ck, id, campos);
                        },
                        ventasSoloLectura: true,
                        ventasDeCliente: function (c) {
                            var lineas = ObebeAdminMayoreoVentas.ventasMayoreoLineasRetail
                                ? ObebeAdminMayoreoVentas.ventasMayoreoLineasRetail(ck)
                                : [];
                            return (lineas || []).filter(function (v) {
                                return v && ('nom:' + String(v.cliente || '').trim().toLowerCase()) === c.id;
                            });
                        },
                        onChanged: function () {
                            if (vistaActual === 'registrar_venta_mayoreo') remountRetailRegistrarVentaMayoreo();
                        }
                    });
                })();
                break;
            case 'pedidos_mayoreo':
                if (ObebeAdminAuth.esMayoreoCliente(userActual)) {
                    var cargarPedNaty = function () {
                        ObebeAdminMayoreoPedidos.mount(elContent, {
                            clienteKey: userActual.clienteMayoreo || 'naty',
                            clienteNombre: userActual.nombre || 'NATY',
                            filasInv: ObebeAdminData.combinarInventarioConComprasEarly
                                ? ObebeAdminData.combinarInventarioConComprasEarly(datosCache.filas || [])
                                : (datosCache.filas || [])
                        });
                    };
                    var syncEarlyPed = (window.ObebeAdminModulosCloud &&
                        ObebeAdminModulosCloud.syncComprasParaMayoreoCliente)
                        ? ObebeAdminModulosCloud.syncComprasParaMayoreoCliente()
                        : Promise.resolve({ ok: false });
                    var listoPed = function () {
                        if (!(datosCache.filas || []).length) {
                            elContent.innerHTML = '<div class="admin-loading">Cargando catálogo de tienda…</div>';
                            ObebeAdminData.cargarInventario(false).then(function (inv) {
                                datosCache.filas = inv.filas || [];
                                cargarPedNaty();
                            }).catch(function () { cargarPedNaty(); });
                        } else {
                            cargarPedNaty();
                        }
                    };
                    listoPed();
                    syncEarlyPed.then(function () {
                        if (vistaActual !== 'pedidos_mayoreo') return;
                        if (ObebeAdminData.combinarInventarioConComprasEarly) {
                            datosCache.filas = ObebeAdminData.combinarInventarioConComprasEarly(datosCache.filas || []);
                        }
                        if (ObebeAdminMayoreoPedidos.refrescarCatalogoDesdeCache) {
                            ObebeAdminMayoreoPedidos.refrescarCatalogoDesdeCache(datosCache.filas || []);
                        }
                    }).catch(function () { /* catálogo ya visible */ });
                } else {
                    var dmPed = datosMayoreoParaVista();
                    ObebeAdminMayoreoPedidos.mount(elContent, {
                        modoObebe: true,
                        filasInv: datosCache.filas || [],
                        clientesMayoreo: clientesMayoreoConRegistrados(dmPed.clientesMayoreo || []),
                        onInventarioActualizado: function () {
                            var st = ObebeAdminData.getEstado();
                            datosCache.filas = st.filas || datosCache.filas;
                            datosCache.resumen = ObebeAdminData.calcularResumen(datosCache.filas);
                        },
                        onVentasActualizada: function () {
                            return ObebeAdminData.cargarVentas(true).then(function (p) {
                                datosCache.ventas = p.ventas || datosCache.ventas;
                                datosCache.resumenVentas = p.resumenVentas || datosCache.resumenVentas;
                                datosCache.clientes = p.clientes || datosCache.clientes;
                            });
                        }
                    });
                }
                break;
            case 'usuarios_mayoreo':
                if (ObebeAdminAuth.esMayoreoCliente(userActual)) {
                    elContent.innerHTML = '<p>Módulo no encontrado</p>';
                } else if (window.ObebeAdminMayoreoUsuarios) {
                    ObebeAdminMayoreoUsuarios.mount(elContent);
                } else {
                    elContent.innerHTML = '<p class="admin-msg admin-msg-error">Falta admin-mayoreo-usuarios.js</p>';
                }
                break;
            case 'compras':
                elContent.innerHTML = '<div id="adminComprasMount"></div>';
                if (window.ObebeAdminCompras) {
                    ObebeAdminCompras.mount(document.getElementById('adminComprasMount'));
                }
                break;
            default: elContent.innerHTML = '<p>Módulo no encontrado</p>';
        }
    }

    function actualizarMarcaPanel(user) {
        var title = document.getElementById('adminBrandTitle');
        var sub = document.getElementById('adminBrandSub');
        if (ObebeAdminAuth.esMayoreoCliente(user)) {
            var nom = user.nombre || user.usuario || 'NATY';
            if (title) title.textContent = nom + ' · Panel de control';
            if (sub) sub.textContent = 'Mayoreo Obebe';
            document.title = nom + ' · Panel';
        } else {
            if (title) title.textContent = 'OBEBE ADMIN';
            if (sub) sub.textContent = 'ERP · Fase MVP';
            document.title = 'Obebe Admin';
        }
    }

    /** Los arreglos históricos de NATY no deben correr en la sesión de otro cliente de mayoreo. */
    function mantenimientoEsDeOtroClienteMayoreo() {
        return !!(userActual && ObebeAdminAuth.esMayoreoCliente(userActual) &&
            String(userActual.clienteMayoreo || 'naty').trim().toLowerCase() !== 'naty');
    }

    function mantenimientoMayoreoLocal() {
        if (mantenimientoEsDeOtroClienteMayoreo()) return;
        try {
            if (window.ObebeMayoreoPedidosStore) {
                var reparoHecho = false;
                try {
                    reparoHecho = !!localStorage.getItem('obebe_reparo_pedidos_v20261319d');
                } catch (e) { /* ignore */ }
                if (!reparoHecho && ObebeMayoreoPedidosStore.repararPedidosNatyDuplicados) {
                    ObebeMayoreoPedidosStore.repararPedidosNatyDuplicados();
                    try {
                        localStorage.setItem('obebe_reparo_pedidos_v20261319d', String(Date.now()));
                    } catch (e2) { /* ignore */ }
                }
                if (ObebeMayoreoPedidosStore.asegurarPedidoNatyLegacy20261017) {
                    ObebeMayoreoPedidosStore.asegurarPedidoNatyLegacy20261017();
                }
            }
            if (window.ObebeMayoreoStore && ObebeMayoreoStore.ejecutarLimpiezaProgramadaMayoreo) {
                ObebeMayoreoStore.ejecutarLimpiezaProgramadaMayoreo();
            }
        } catch (e) {
            console.warn('[admin-app] mantenimiento mayoreo', e);
        }
    }

    function ocultarCargaLogin() {
        if (window.ObebeAdminDialog && ObebeAdminDialog.forzarOcultarOcupado) {
            ObebeAdminDialog.forzarOcultarOcupado();
        }
    }

    function iniciarAppTrasLogin(user) {
        var inicio = ObebeAdminAuth.esMayoreoCliente(user) ? 'dashboard_mayoreo' : 'dashboard';
        if (ObebeAdminAuth.esMayoreoCliente(user)) {
            datosCache = baseDatosMayoreoCliente({ filas: [] });
            irModulo(inicio);
            var syncMay = (window.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.syncMayoreoNaty)
                ? ObebeAdminMayoreoCloud.syncMayoreoNaty()
                : Promise.resolve({ ok: false });
            var syncEarly = (window.ObebeAdminModulosCloud &&
                ObebeAdminModulosCloud.syncComprasParaMayoreoCliente)
                ? ObebeAdminModulosCloud.syncComprasParaMayoreoCliente()
                : Promise.resolve({ ok: false });
            Promise.all([cargarDatos(false), syncMay, syncEarly]).then(function () {
                /* Sync primero; luego mantenimiento y reparación de stock de ventas confirmadas. */
                mantenimientoMayoreoLocal();
                var reparo = { reparados: 0 };
                if (window.ObebeMayoreoStore &&
                    ObebeMayoreoStore.asegurarInventarioDesdePedidosConfirmados) {
                    reparo = ObebeMayoreoStore.asegurarInventarioDesdePedidosConfirmados() || reparo;
                }
                var pushP = (reparo.reparados > 0 && window.ObebeAdminMayoreoCloud &&
                    ObebeAdminMayoreoCloud.pushMayoreoNatyNow)
                    ? ObebeAdminMayoreoCloud.pushMayoreoNatyNow()
                    : Promise.resolve({ ok: true });
                return pushP.then(function () {
                    renderModulo(vistaActual);
                });
            }).catch(function () {
                mantenimientoMayoreoLocal();
                renderModulo(vistaActual);
            }).then(ocultarCargaLogin, ocultarCargaLogin);
            return;
        }
        mantenimientoMayoreoLocal();
        cargarDatos(true).then(function (d) {
            if (window.ObebeAdminModulosCloud) {
                ObebeAdminModulosCloud.syncApartados().catch(function () { /* ignore */ });
                var syncEnt = ObebeAdminModulosCloud.syncEntregasSoloLectura ||
                    ObebeAdminModulosCloud.syncEntregas;
                syncEnt().catch(function () { /* ignore */ });
                if (ObebeAdminModulosCloud.syncCotizador) {
                    ObebeAdminModulosCloud.syncCotizador().catch(function () { /* ignore */ });
                }
            }
            if (window.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.syncMayoreoNaty) {
                ObebeAdminMayoreoCloud.syncMayoreoNaty().then(function () {
                    if (!window.ObebeMayoreoStore ||
                        !ObebeMayoreoStore.asegurarInventarioDesdePedidosConfirmados) {
                        return;
                    }
                    var reparoAdm = ObebeMayoreoStore.asegurarInventarioDesdePedidosConfirmados();
                    if (reparoAdm && reparoAdm.reparados > 0 &&
                        ObebeAdminMayoreoCloud.pushMayoreoNatyNow) {
                        return ObebeAdminMayoreoCloud.pushMayoreoNatyNow();
                    }
                }).catch(function () { /* ignore */ });
            }
            irModulo(inicio);
            if (!d || !(d.filas || []).length) {
                elContent.insertAdjacentHTML('afterbegin',
                    '<div class="admin-banner">' +
                    'No se cargó inventario desde Supabase. Comprueba internet, que el proyecto Supabase no esté pausado ' +
                    'y recarga (Ctrl+F5). Si sigue vacío, abre la consola del navegador (F12).</div>');
            }
        }).catch(function (err) {
            datosCache = armarDatosParcialesDesdeInventario({ filas: [] });
            irModulo('dashboard');
            elContent.insertAdjacentHTML('afterbegin',
                '<div class="admin-banner">' + esc((err && err.message) || 'No se pudieron cargar los datos.') +
                ' · Verifica conexión y recarga la página.</div>');
        }).then(ocultarCargaLogin, ocultarCargaLogin);
    }

    function mostrarApp(user) {
        userActual = user;
        elLogin.classList.add('admin-hidden');
        elApp.classList.remove('admin-hidden');
        var nombreUser = user.nombre || user.usuario;
        elUserChip.textContent = nombreUser;
        var chipSide = document.getElementById('adminUserChipSidebar');
        if (chipSide) {
            chipSide.textContent = nombreUser;
            chipSide.classList.toggle('admin-hidden', !nombreUser || nombreUser === 'OBEBE');
        }
        actualizarMarcaPanel(user);
        renderNav();
        var esAdminObebe = !ObebeAdminAuth.esMayoreoCliente(user);
        var regProm = (esAdminObebe && window.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.refrescarClientesRegistrados)
            ? ObebeAdminMayoreoCloud.refrescarClientesRegistrados().catch(function () { return []; })
            : Promise.resolve([]);
        var pullInicial = regProm.then(function () {
            return (window.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.pullMayoreoNatyDesdeNube)
                ? ObebeAdminMayoreoCloud.pullMayoreoNatyDesdeNube()
                : { ok: false };
        });
        pullInicial.finally(function () {
            iniciarAppTrasLogin(user);
        });
    }

    function mostrarLogin() {
        elApp.classList.add('admin-hidden');
        elLogin.classList.remove('admin-hidden');
    }

    function initLogin() {
        var form = document.getElementById('adminLoginForm');
        var err = document.getElementById('adminLoginError');
        var passInp = document.getElementById('adminPassword');
        var passToggle = document.getElementById('adminPasswordToggle');
        if (passToggle && passInp) {
            passToggle.innerHTML = svgIconoPassword(false);
            passToggle.addEventListener('click', function () {
                var mostrar = passInp.type === 'password';
                passInp.type = mostrar ? 'text' : 'password';
                passToggle.setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
                passToggle.setAttribute('title', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
                passToggle.innerHTML = svgIconoPassword(mostrar);
            });
        }
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            err.textContent = '';
            var correo = form.usuario.value;
            var pass = form.password.value;
            var btn = form.querySelector('button[type="submit"]');
            if (btn) btn.disabled = true;
            if (window.ObebeAdminDialog && ObebeAdminDialog.mostrarOcupado) {
                ObebeAdminDialog.mostrarOcupado('Iniciando sesión…');
            }
            ObebeAdminAuth.iniciarSesion(correo, pass).then(function (res) {
                if (!res.ok) {
                    if (window.ObebeAdminDialog && ObebeAdminDialog.forzarOcultarOcupado) {
                        ObebeAdminDialog.forzarOcultarOcupado();
                    }
                    if (btn) btn.disabled = false;
                    err.textContent = res.error || 'No se pudo iniciar sesión.';
                    return;
                }
                var busyTxt = document.getElementById('adminBusyText');
                if (busyTxt) busyTxt.textContent = 'Cargando panel…';
                try {
                    mostrarApp(res.user);
                } catch (ex) {
                    if (window.ObebeAdminDialog && ObebeAdminDialog.forzarOcultarOcupado) {
                        ObebeAdminDialog.forzarOcultarOcupado();
                    }
                    if (btn) btn.disabled = false;
                    err.textContent = 'Error al abrir el panel. Recarga la página (Ctrl+F5).';
                    console.error('[admin-app] mostrarApp', ex);
                }
            }).catch(function (ex) {
                if (window.ObebeAdminDialog && ObebeAdminDialog.forzarOcultarOcupado) {
                    ObebeAdminDialog.forzarOcultarOcupado();
                }
                if (btn) btn.disabled = false;
                err.textContent = (ex && ex.message) || 'Error de red al iniciar sesión.';
            });
        });
    }

    function confirmarCerrarSesion() {
        ObebeAdminDialog.confirm({
            title: '¿Cerrar sesión?',
            message: '¿Estás seguro de que quieres salir del panel administrativo?',
            confirmText: 'Salir',
            cancelText: 'Cancelar',
            variant: 'warn'
        }).then(function (ok) {
            if (!ok) return;
            Promise.resolve(ObebeAdminAuth.cerrarSesion()).finally(function () {
                mostrarLogin();
            });
        });
    }

    function initApp() {
        var IDLE_MS = 45 * 60 * 1000;
        var idleTimer = null;
        var ultimoReset = 0;
        function resetIdle() {
            var ahora = Date.now();
            if (ahora - ultimoReset < 30000 && idleTimer) return;
            ultimoReset = ahora;
            if (idleTimer) clearTimeout(idleTimer);
            idleTimer = setTimeout(function () {
                Promise.resolve(ObebeAdminAuth.cerrarSesion()).finally(function () {
                    mostrarLogin();
                });
            }, IDLE_MS);
        }
        ['click', 'keydown', 'touchstart'].forEach(function (ev) {
            document.addEventListener(ev, resetIdle, { passive: true });
        });
        resetIdle();
        ['adminLogoutBtn', 'adminLogoutBtnSidebar'].forEach(function (id) {
            var btn = document.getElementById(id);
            if (btn) btn.addEventListener('click', confirmarCerrarSesion);
        });
        document.getElementById('adminMenuToggle').addEventListener('click', abrirSidebarMovil);
        elBackdrop.addEventListener('click', cerrarSidebarMovil);
        window.addEventListener('resize', function () {
            var flat = navModulosFlat(userActual);
            var mod = flat.find(function (m) { return m.id === vistaActual; });
            actualizarTituloPagina(mod ? mod.label : 'Admin');
            if (vistaActual === 'dashboard') renderDashboard();
            else if (vistaActual === 'ventas') renderVentas();
        });
    }

    var ADMIN_THEME_KEY = 'obebe_admin_theme';

    function temaAdminActual() {
        return document.documentElement.getAttribute('data-admin-theme') === 'light' ? 'light' : 'dark';
    }

    function etiquetaBotonTema(tema) {
        return tema === 'light' ? 'Modo oscuro' : 'Modo claro';
    }

    function svgIconoTema(tema) {
        if (tema === 'light') {
            return '<svg class="admin-icon-svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">' +
                '<path fill="currentColor" d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/></svg>';
        }
        return '<svg class="admin-icon-svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">' +
            '<path fill="currentColor" d="M12 18a1 1 0 0 1 1 1v2a1 1 0 1 1-2 0v-2a1 1 0 0 1 1-1zm0-14a1 1 0 0 1-1-1V1a1 1 0 1 1 2 0v2a1 1 0 0 1-1 1zm8 7h-2a1 1 0 1 1 0-2h2a1 1 0 1 1 0 2zM6 12H4a1 1 0 1 1 0-2h2a1 1 0 1 1 0 2zm12.95 6.36a1 1 0 0 1-1.41 1.41l-1.42-1.42a1 1 0 1 1 1.41-1.41l1.42 1.42zM7.88 7.88 6.46 6.46a1 1 0 0 1 1.41-1.41l1.42 1.42a1 1 0 1 1-1.41 1.41zm9.66-1.41a1 1 0 0 1 1.41 0l1.42 1.41a1 1 0 1 1-1.41 1.41l-1.42-1.42a1 1 0 0 1 0-1.41zM7.88 16.12a1 1 0 0 1 0 1.41l-1.42 1.42a1 1 0 1 1-1.41-1.41l1.42-1.42a1 1 0 0 1 1.41 0zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/></svg>';
    }

    function svgIconoPassword(mostrar) {
        if (mostrar) {
            return '<svg class="admin-icon-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">' +
                '<path fill="none" stroke="currentColor" stroke-width="2" d="M3 3l18 18"/>' +
                '<path fill="none" stroke="currentColor" stroke-width="2" d="M10.58 10.58A2 2 0 0 0 12 14a2 2 0 0 0 1.42-.58"/>' +
                '<path fill="none" stroke="currentColor" stroke-width="2" d="M9.88 5.09A10.94 10.94 0 0 1 12 5c7 0 10 7 10 7a18.45 18.45 0 0 1-2.16 3.19"/>' +
                '<path fill="none" stroke="currentColor" stroke-width="2" d="M6.61 6.61A18.48 18.48 0 0 0 2 12s3 7 10 7a10.66 10.66 0 0 0 5.39-1.45"/></svg>';
        }
        return '<svg class="admin-icon-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">' +
            '<path fill="none" stroke="currentColor" stroke-width="2" d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>' +
            '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
    }

    function aplicarTemaAdmin(tema) {
        var t = tema === 'light' ? 'light' : 'dark';
        if (t === 'light') {
            document.documentElement.setAttribute('data-admin-theme', 'light');
        } else {
            document.documentElement.removeAttribute('data-admin-theme');
        }
        try {
            localStorage.setItem(ADMIN_THEME_KEY, t);
        } catch (e) { /* ignore */ }
        var label = etiquetaBotonTema(t);
        ['adminThemeToggle'].forEach(function (id) {
            var btn = document.getElementById(id);
            if (!btn) return;
            btn.textContent = label;
            btn.setAttribute('aria-label', label);
        });
        var btnBrand = document.getElementById('adminThemeToggleSidebar');
        if (btnBrand) {
            btnBrand.innerHTML = svgIconoTema(t);
            btnBrand.setAttribute('aria-label', label);
            btnBrand.setAttribute('title', label);
        }
    }

    function alternarTemaAdmin() {
        aplicarTemaAdmin(temaAdminActual() === 'light' ? 'dark' : 'light');
    }

    function initTemaAdmin() {
        var guardado = 'dark';
        try {
            guardado = localStorage.getItem(ADMIN_THEME_KEY) || 'dark';
        } catch (e) { /* ignore */ }
        aplicarTemaAdmin(guardado);
        ['adminThemeToggle', 'adminThemeToggleSidebar'].forEach(function (id) {
            var btn = document.getElementById(id);
            if (btn && !btn._themeBound) {
                btn._themeBound = true;
                btn.addEventListener('click', alternarTemaAdmin);
            }
        });
    }

    document.addEventListener('obebe-compras-a-inventario', function () {
        if (!window.ObebeAdminData || !ObebeAdminData.cargarInventario) return;
        ObebeAdminData.cargarInventario(true).then(function (inv) {
            if (!inv || !datosCache) return;
            datosCache.filas = inv.filas || datosCache.filas;
            if (inv.resumen) datosCache.resumen = inv.resumen;
            if (inv.encabezadosFila2) datosCache.encabezadosFila2 = inv.encabezadosFila2;
        }).catch(function () { /* el inventario se vuelve a leer al entrar */ });
    });

    document.addEventListener('obebe-compras-early-access', function () {
        /* En Compras no remontar: el módulo ya pintó; remount pisaba early access. */
        if (vistaActual === 'pedidos_mayoreo' && ObebeAdminAuth.esMayoreoCliente(userActual)) {
            if (datosCache && ObebeAdminData.combinarInventarioConComprasEarly) {
                var baseInv = (datosCache.filas || []).filter(function (r) {
                    return !(r && r.soloComprasEarly);
                });
                datosCache.filas = ObebeAdminData.combinarInventarioConComprasEarly(baseInv);
            }
            if (ObebeAdminMayoreoPedidos.refrescarCatalogoDesdeCache && datosCache) {
                ObebeAdminMayoreoPedidos.refrescarCatalogoDesdeCache(
                    (datosCache.filas || []).filter(function (r) {
                        return !(r && r.soloComprasEarly);
                    })
                );
            }
        }
    });

    document.addEventListener('DOMContentLoaded', function () {
        initTemaAdmin();
        initLogin();
        initApp();
        mostrarLogin();
        if (ObebeAdminAuth && typeof ObebeAdminAuth.restaurarSesion === 'function') {
            ObebeAdminAuth.restaurarSesion().then(function (ses) {
                if (ses && ses.user) mostrarApp(ses.user);
            }).catch(function () { /* login visible */ });
        }
    });
})();
