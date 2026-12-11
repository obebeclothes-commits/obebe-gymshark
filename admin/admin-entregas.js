(function (global) {
    'use strict';

    function esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function fmt(n) {
        return ObebeAdminData.formatoMoney(n || 0);
    }

    function norm(s) {
        return String(s || '').trim().toLowerCase();
    }

    function hoyIsoLocal() {
        var d = new Date();
        return d.getFullYear() + '-' +
            ('0' + (d.getMonth() + 1)).slice(-2) + '-' +
            ('0' + d.getDate()).slice(-2);
    }

    function isoAFechaRaw(iso) {
        if (!iso) return '';
        var p = iso.split('-');
        if (p.length !== 3) return iso;
        return p[2] + '/' + p[1] + '/' + p[0];
    }

    function fechaEntregaAInput(iso, raw) {
        if (iso && String(iso).indexOf('-') >= 0) {
            return String(iso).slice(0, 10);
        }
        if (raw) {
            var p = String(raw).split('/');
            if (p.length === 3) {
                return p[2] + '-' + ('0' + p[1]).slice(-2) + '-' + ('0' + p[0]).slice(-2);
            }
        }
        return hoyIsoLocal();
    }

    function selectPagoHtml(valor) {
        var v = norm(valor) || 'efectivo';
        function opt(k, label) {
            return '<option value="' + k + '"' + (v === k ? ' selected' : '') + '>' + label + '</option>';
        }
        return opt('efectivo', 'Efectivo') + opt('tarjeta', 'Tarjeta') + opt('transferencia', 'Transferencia');
    }

    function thumbHtml(url, alt) {
        if (!url) {
            return '<span class="admin-mayoreo-thumb-empty admin-entrega-thumb" aria-hidden="true"></span>';
        }
        return '<img src="' + esc(url) + '" alt="' + esc(alt || '') + '" class="admin-entrega-thumb" loading="lazy" onerror="adminMayoreoImgFallback(this)">';
    }

    function refDeItemEntrega(it) {
        it = it || {};
        var n = parseInt(it.ref, 10);
        if (n > 0) return n;
        if (!global.ObebeAdminData || !ObebeAdminData.refParaArticulo) return 0;
        var via = ObebeAdminData.refParaArticulo({
            ref: it.ref,
            inventarioDbId: it.inventarioId || (it.fila && it.fila.inventarioDbId),
            nombre: it.nombre || (it.fila && it.fila.nombre),
            talla: it.talla || (it.fila && it.fila.talla),
            color: it.color || (it.fila && it.fila.color)
        });
        if (via > 0) return via;
        var st = ObebeAdminData.getEstado ? ObebeAdminData.getEstado() : null;
        var filas = (st && st.filas) || [];
        var hit = filas.find(function (f) {
            if (it.inventarioId && f.inventarioDbId === it.inventarioId) return true;
            return it.filaSheet && f.filaSheet === it.filaSheet;
        });
        return hit ? (parseInt(hit.ref, 10) || 0) : 0;
    }

    function htmlRefItem(it) {
        var n = refDeItemEntrega(it);
        if (!n) return '<span class="admin-entrega-ref">Sin ref</span>';
        return '<span class="admin-entrega-ref">#' + n + '</span>';
    }

    function htmlPrecioSutil(it) {
        var u = it && it.precioUnitario;
        if (u == null || u === '' || isNaN(Number(u))) return '';
        return '<span class="admin-entrega-precio-sutil">' + fmt(u) + '</span>';
    }

    function htmlListaRefs(items) {
        var html = (items || []).map(function (it) {
            return '<li>' + htmlRefItem(it) + ' ' + esc(it.nombre) +
                (it.talla ? ' · ' + esc(it.talla) : '') +
                ' ×' + (it.cantidad || 1) +
                htmlPrecioSutil(it) + '</li>';
        }).join('');
        if (!html) return '';
        return '<ul class="admin-entrega-ref-list">' + html + '</ul>';
    }

    function htmlThumbsItems(items) {
        return (items || []).map(function (it) {
            var url = it.imagenUrl || '';
            return '<div class="admin-entrega-item-chip">' + thumbHtml(url, it.nombre) +
                htmlRefItem(it) +
                '<span class="admin-entrega-item-chip-meta">' + esc(it.nombre) +
                ' ×' + (it.cantidad || 1) + '</span>' +
                htmlPrecioSutil(it) + '</div>';
        }).join('');
    }

    function filaDeItemEntrega(it) {
        var st = (global.ObebeAdminData && ObebeAdminData.getEstado) ? ObebeAdminData.getEstado() : { filas: [] };
        var filas = st.filas || [];
        var hit = null;
        if (global.ObebeAdminData && ObebeAdminData.resolverFilaItemEntrega) {
            hit = ObebeAdminData.resolverFilaItemEntrega(it);
        }
        if (!hit) hit = filas.find(function (f) {
            if (it.inventarioDbId && String(f.inventarioDbId) === String(it.inventarioDbId)) return true;
            if (it.inventarioId && ObebeAdminData.idFilaInventario &&
                ObebeAdminData.idFilaInventario(f) === String(it.inventarioId)) return true;
            return it.filaSheet && f.filaSheet === it.filaSheet;
        });
        if (hit) return hit;
        var dbNum = /^\d+$/.test(String(it.inventarioDbId || '').trim()) ? parseInt(it.inventarioDbId, 10) : 0;
        return {
            filaSheet: it.filaSheet,
            inventarioDbId: dbNum,
            nombre: it.nombre || '',
            talla: it.talla || '',
            color: it.color || '',
            tipo: it.tipo || '',
            marca: it.marca || '',
            segmento: it.segmento || '',
            precio: it.precioUnitario || 0,
            stock: 0,
            ref: it.ref || refDeItemEntrega(it)
        };
    }

    function ensureModalRoot() {
        var root = document.getElementById('adminEntregaModalRoot');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'adminEntregaModalRoot';
        root.className = 'admin-entrega-modal-root admin-hidden';
        root.setAttribute('aria-hidden', 'true');
        document.body.appendChild(root);
        return root;
    }

    function leerFormularioModal() {
        var fechaIso = (document.getElementById('adminEntregaModalFecha') || {}).value || hoyIsoLocal();
        return {
            fechaRaw: isoAFechaRaw(fechaIso),
            hora: (document.getElementById('adminEntregaModalHora') || {}).value || '',
            lugar: ((document.getElementById('adminEntregaModalLugar') || {}).value || '').trim(),
            cliente: ((document.getElementById('adminEntregaModalCliente') || {}).value || '').trim(),
            telefono: ((document.getElementById('adminEntregaModalTelefono') || {}).value || '').trim(),
            metodoPago: (document.getElementById('adminEntregaModalPago') || {}).value || 'efectivo',
            notas: (document.getElementById('adminEntregaModalNotas') || {}).value || ''
        };
    }

    function abrirModalFormEntrega(opts) {
        opts = opts || {};
        var modo = opts.modo || 'crear';
        var ent = opts.entrega || null;
        var meta = opts.meta || {};
        var carrito = (opts.carrito || []).slice();
        var items = ent ? (ent.items || []) : carrito.map(function (c) {
            var f = c.fila || {};
            return {
                nombre: f.nombre,
                cantidad: c.cantidad,
                imagenUrl: c.imagenUrl || ObebeAdminData.urlImagenFilaInventario(f)
            };
        });

        if (modo === 'crear' && !carrito.length) return Promise.resolve(null);
        if (modo === 'editar' && !ent) return Promise.resolve(null);

        var lineas = [];
        if (modo === 'editar' && ent) {
            lineas = (ent.items || []).map(function (it) {
                var fila = filaDeItemEntrega(it);
                return {
                    fila: fila,
                    cantidad: it.cantidad || 1,
                    precioUnitario: it.precioUnitario != null ? it.precioUnitario : (fila.precio || 0),
                    precioOriginal: it.precioOriginal != null ? it.precioOriginal : (it.precioUnitario || fila.precio || 0),
                    imagenUrl: it.imagenUrl || ObebeAdminData.urlImagenFilaInventario(fila)
                };
            });
        }

        var titulo = modo === 'editar' ? 'Editar entrega' : 'Programar entrega';
        var subt = modo === 'editar'
            ? 'Cambia los artículos, la fecha o el lugar.'
            : (opts.reservarSinVenta
                ? 'Si programas la entrega, el stock se aparta y la venta se registra al completar.'
                : 'La venta ya está registrada. Completa cuándo y dónde entregar.');

        var cliente = ent ? ent.cliente : (meta.cliente || '');
        var telefono = ent ? (ent.telefono || '') : (meta.telefono || '');
        var fechaIn = fechaEntregaAInput(ent ? ent.fechaIso : null, ent ? ent.fechaRaw : null);
        var horaIn = ent ? (ent.hora || '') : '';
        var lugarIn = ent ? (ent.lugar || '') : '';
        var notasIn = ent ? (ent.notas || '') : '';
        var pagoIn = ent ? ent.metodoPago : 'efectivo';

        var root = ensureModalRoot();
        root.innerHTML =
            '<div class="admin-entrega-modal-backdrop" data-dismiss="1"></div>' +
            '<div class="admin-entrega-modal" role="dialog" aria-modal="true" aria-labelledby="adminEntregaModalTitle">' +
            '<h3 id="adminEntregaModalTitle">' + esc(titulo) + '</h3>' +
            '<p class="admin-muted-text">' + esc(subt) + '</p>' +
            (modo === 'editar'
                ? '<div id="adminEntregaLineas"></div>' +
                  '<div class="admin-field admin-entrega-buscar">' +
                  '<label for="adminEntregaBuscar">Agregar artículo</label>' +
                  '<input type="search" id="adminEntregaBuscar" placeholder="Nombre o #ref" autocomplete="off">' +
                  '<div id="adminEntregaBuscarLista"></div></div>'
                : '<div class="admin-entrega-modal-thumbs">' + htmlThumbsItems(items) + '</div>') +
            '<div class="admin-entregas-form admin-entregas-form--modal">' +
            '<div class="admin-field"><label>Cliente</label>' +
            '<input type="text" id="adminEntregaModalCliente" value="' + esc(cliente) + '"></div>' +
            '<div class="admin-field"><label>Teléfono</label>' +
            '<input type="text" id="adminEntregaModalTelefono" value="' + esc(telefono) + '"></div>' +
            '<div class="admin-field-row">' +
            '<div class="admin-field"><label>Fecha entrega</label><input type="date" id="adminEntregaModalFecha" value="' + esc(fechaIn) + '"></div>' +
            '<div class="admin-field"><label>Hora</label><input type="time" id="adminEntregaModalHora" value="' + esc(horaIn) + '"></div></div>' +
            '<div class="admin-field"><label>Lugar (opcional)</label><input type="text" id="adminEntregaModalLugar" value="' + esc(lugarIn) + '" placeholder="Dirección o punto de encuentro"></div>' +
            '<div class="admin-field"><label>Forma de pago</label>' +
            '<select id="adminEntregaModalPago" class="admin-venta-pago-select">' + selectPagoHtml(pagoIn) + '</select></div>' +
            '<div class="admin-field"><label>Notas (opcional)</label><input type="text" id="adminEntregaModalNotas" value="' + esc(notasIn) + '"></div>' +
            '<p id="adminEntregaModalError" class="admin-login-error" role="alert"></p></div>' +
            '<div class="admin-entrega-modal-actions">' +
            '<button type="button" class="admin-btn ' +
            (modo === 'editar' || opts.reservarSinVenta ? 'admin-btn-danger' : 'admin-btn-ghost') +
            '" id="adminEntregaModalCancel">' +
            (modo === 'editar' ? 'Cancelar' : 'Cancelar') + '</button>' +
            '<button type="button" class="admin-btn admin-btn-primary" id="adminEntregaModalGuardar">' +
            (modo === 'editar' ? 'Guardar cambios' : 'Guardar entrega') + '</button></div></div>';

        return new Promise(function (resolve) {
            function cerrar(result) {
                root.classList.add('admin-hidden');
                root.setAttribute('aria-hidden', 'true');
                document.body.classList.remove('admin-entrega-modal-open');
                root.innerHTML = '';
                resolve(result);
            }

            function cancelarSinProgramar() {
                if (modo === 'crear' && opts.reservarSinVenta) {
                    cerrar({ soloRegistrarVenta: true });
                } else {
                    cerrar(null);
                }
            }
            root.querySelector('[data-dismiss]').addEventListener('click', cancelarSinProgramar);
            document.getElementById('adminEntregaModalCancel').addEventListener('click', cancelarSinProgramar);
            document.getElementById('adminEntregaModalGuardar').addEventListener('click', function () {
                var err = document.getElementById('adminEntregaModalError');
                if (err) err.textContent = '';
                var datos = leerFormularioModal();
                datos.vendedor = meta.vendedor || (ent && ent.vendedor) || '';
                datos.cuenta = meta.cuenta || (ent && ent.ventaMeta && ent.ventaMeta.cuenta) || '';
                datos.redSocial = meta.redSocial || '';
                datos.link = meta.link || '';
                if (opts.reservarSinVenta) datos.registrarAlCompletar = true;
                if (!datos.cliente) {
                    if (err) err.textContent = 'Indica el cliente.';
                    return;
                }
                if (modo === 'editar') {
                    if (!lineas.length) {
                        if (err) err.textContent = 'Agrega al menos un artículo.';
                        return;
                    }
                    datos.carrito = lineas;
                }
                var prom;
                if (modo === 'editar') {
                    prom = ObebeAdminData.actualizarEntregaProgramada(ent.id, datos);
                } else {
                    prom = ObebeAdminData.crearEntregaTrasVenta(datos, carrito);
                }
                prom.then(function (res) {
                    if (!res.ok) {
                        if (err) err.textContent = res.error || 'Error';
                        return;
                    }
                    if (opts.onGuardada) opts.onGuardada(res.entrega);
                    cerrar(res.entrega);
                });
            });

            function mismaFila(a, b) {
                if (!a || !b) return false;
                var dbA = parseInt(a.inventarioDbId, 10) || 0;
                var dbB = parseInt(b.inventarioDbId, 10) || 0;
                if (dbA && dbB && String(a.inventarioDbId) === String(dbA) &&
                    String(b.inventarioDbId) === String(dbB) && dbA === dbB) return true;
                if (a.filaSheet && b.filaSheet && a.filaSheet === b.filaSheet) return true;
                if (global.ObebeAdminData && ObebeAdminData.idFilaInventario) {
                    var idA = a.inventarioId && String(a.inventarioId).indexOf('::') >= 0
                        ? String(a.inventarioId)
                        : ObebeAdminData.idFilaInventario(a);
                    var idB = b.inventarioId && String(b.inventarioId).indexOf('::') >= 0
                        ? String(b.inventarioId)
                        : ObebeAdminData.idFilaInventario(b);
                    if (idA && idB && idA === idB && idA.indexOf('::') >= 0) return true;
                }
                var nomA = String(a.nombre || '').trim().toLowerCase();
                var nomB = String(b.nombre || '').trim().toLowerCase();
                if (nomA && nomA === nomB &&
                    String(a.talla || '').trim().toLowerCase() === String(b.talla || '').trim().toLowerCase() &&
                    String(a.color || '').trim().toLowerCase() === String(b.color || '').trim().toLowerCase()) {
                    return true;
                }
                return false;
            }

            function maxCantidad(linea) {
                var fila = linea.fila || {};
                var live = filaDeItemEntrega({
                    filaSheet: fila.filaSheet,
                    inventarioId: fila.inventarioDbId,
                    ref: fila.ref
                });
                var stock = live.stock || 0;
                if (!ent || !ent.stockReservado) return Math.max(stock, linea.cantidad || 1, 1);
                var ya = 0;
                (ent.items || []).forEach(function (it) {
                    if (mismaFila(
                        { inventarioDbId: it.inventarioId, filaSheet: it.filaSheet },
                        fila
                    )) ya += it.cantidad || 1;
                });
                return Math.max(1, stock + ya);
            }

            function pintarLineas() {
                var box = document.getElementById('adminEntregaLineas');
                if (!box) return;
                if (!lineas.length) {
                    box.innerHTML = '<p class="admin-muted-text">Sin artículos.</p>';
                    return;
                }
                box.innerHTML = '<div class="admin-entrega-lineas">' + lineas.map(function (ln, idx) {
                    var f = ln.fila || {};
                    var max = maxCantidad(ln);
                    if ((ln.cantidad || 1) > max) ln.cantidad = max;
                    var precioU = ln.precioUnitario != null ? ln.precioUnitario : (f.precio || 0);
                    return '<div class="admin-entrega-linea">' +
                        htmlRefItem(f) +
                        '<div class="admin-entrega-linea-txt"><strong>' + esc(f.nombre) + '</strong>' +
                        '<span class="admin-muted-text">' + esc(f.talla) +
                        (f.color ? ' · ' + esc(f.color) : '') + '</span></div>' +
                        '<span class="admin-entrega-linea-precio">' + fmt(precioU) + '</span>' +
                        '<input type="number" min="1" max="' + max + '" value="' + (ln.cantidad || 1) +
                        '" class="admin-venta-num admin-entrega-qty" data-idx="' + idx + '" aria-label="Cantidad">' +
                        '<button type="button" class="admin-btn admin-btn-danger admin-btn-compact admin-entrega-quitar" data-idx="' +
                        idx + '">Quitar</button></div>';
                }).join('') + '</div>';
                box.querySelectorAll('.admin-entrega-qty').forEach(function (input) {
                    input.addEventListener('change', function () {
                        var idx = parseInt(input.getAttribute('data-idx'), 10);
                        if (!lineas[idx]) return;
                        var max = maxCantidad(lineas[idx]);
                        var n = parseInt(input.value, 10);
                        if (isNaN(n) || n < 1) n = 1;
                        if (n > max) n = max;
                        lineas[idx].cantidad = n;
                        pintarLineas();
                    });
                });
                box.querySelectorAll('.admin-entrega-quitar').forEach(function (btn) {
                    btn.addEventListener('click', function () {
                        var idx = parseInt(btn.getAttribute('data-idx'), 10);
                        if (isNaN(idx)) return;
                        lineas.splice(idx, 1);
                        pintarLineas();
                    });
                });
            }

            function pintarBusqueda() {
                var lista = document.getElementById('adminEntregaBuscarLista');
                var q = ((document.getElementById('adminEntregaBuscar') || {}).value || '').trim();
                if (!lista) return;
                if (!q) {
                    lista.innerHTML = '';
                    return;
                }
                var st = ObebeAdminData.getEstado ? ObebeAdminData.getEstado() : { filas: [] };
                var hits = ObebeAdminData.filtrarFilas(st.filas || [], q, {}).filter(function (f) {
                    return (f.stock || 0) > 0 || lineas.some(function (ln) { return mismaFila(ln.fila, f); });
                }).slice(0, 8);
                if (!hits.length) {
                    lista.innerHTML = '<p class="admin-muted-text">Sin artículos con ese #ref o nombre.</p>';
                    return;
                }
                lista.innerHTML = '<div class="admin-entrega-buscar-lista">' + hits.map(function (f) {
                    var img = ObebeAdminData.urlImagenFilaInventario(f);
                    return '<button type="button" class="admin-btn admin-btn-ghost admin-entrega-buscar-item" data-sheet="' +
                        esc(f.filaSheet) + '" data-db="' + esc(f.inventarioDbId || '') + '">' +
                        thumbHtml(img, f.nombre) +
                        '<span class="admin-entrega-buscar-txt">' + htmlRefItem(f) + ' ' + esc(f.nombre) +
                        ' <span class="admin-muted-text">' + esc(f.talla) + ' · ' + esc(f.color) +
                        ' · stock ' + (f.stock || 0) + '</span></span></button>';
                }).join('') + '</div>';
                lista.querySelectorAll('.admin-entrega-buscar-item').forEach(function (btn) {
                    btn.addEventListener('click', function () {
                        var sheet = parseInt(btn.getAttribute('data-sheet'), 10);
                        var db = parseInt(btn.getAttribute('data-db'), 10) || 0;
                        var st2 = ObebeAdminData.getEstado();
                        var fila = (st2.filas || []).find(function (f) {
                            if (db && f.inventarioDbId === db) return true;
                            return f.filaSheet === sheet;
                        });
                        if (!fila) return;
                        var ya = lineas.find(function (ln) { return mismaFila(ln.fila, fila); });
                        if (ya) {
                            var max = maxCantidad(ya);
                            if ((ya.cantidad || 1) < max) ya.cantidad += 1;
                        } else if ((fila.stock || 0) > 0) {
                            lineas.push({
                                fila: fila,
                                cantidad: 1,
                                precioUnitario: fila.precio || 0,
                                precioOriginal: fila.precio || 0,
                                imagenUrl: ObebeAdminData.urlImagenFilaInventario(fila)
                            });
                        }
                        pintarLineas();
                    });
                });
            }

            if (modo === 'editar') {
                pintarLineas();
                var buscar = document.getElementById('adminEntregaBuscar');
                if (buscar) buscar.addEventListener('input', pintarBusqueda);
            }

            root.classList.remove('admin-hidden');
            root.setAttribute('aria-hidden', 'false');
            document.body.classList.add('admin-entrega-modal-open');
            var foco = document.getElementById(modo === 'editar' ? 'adminEntregaBuscar' : 'adminEntregaModalCliente');
            if (foco) foco.focus();
        });
    }

    function abrirModalPostVenta(opts) {
        opts = opts || {};
            return abrirModalFormEntrega({
            modo: 'crear',
            meta: opts.meta,
            carrito: opts.carrito,
            reservarSinVenta: !!opts.reservarSinVenta,
            onGuardada: opts.onGuardada
        });
    }

    function tarjetaEntrega(e) {
        var total = (e.items || []).reduce(function (s, it) {
            return s + (it.precioUnitario || 0) * (it.cantidad || 1);
        }, 0);
        var thumbs = htmlThumbsItems(e.items);
        return '<article class="admin-entrega-card" data-entrega-id="' + esc(e.id) + '">' +
            '<div class="admin-entrega-card-head">' +
            '<div><strong>' + esc(e.cliente) + '</strong>' +
            (e.telefono ? '<div class="admin-muted-text">' + esc(e.telefono) + '</div>' : '') + '</div>' +
            '<div class="admin-entrega-card-fecha">' +
            esc(ObebeAdminData.formatoFecha(e.fechaIso, e.fechaRaw)) +
            (e.hora ? ' · ' + esc(e.hora) : '') + '</div></div>' +
            (e.lugar ? '<p class="admin-entrega-card-lugar"><span class="admin-muted-text">Lugar:</span> ' + esc(e.lugar) + '</p>' : '') +
            '<p class="admin-entrega-card-pago">' + esc(ObebeAdminData.etiquetaMetodoPagoEntrega(e.metodoPago)) +
            ' · ' + fmt(total) + '</p>' +
            (e.notas ? '<p class="admin-muted-text admin-entrega-card-notas">' + esc(e.notas) + '</p>' : '') +
            '<div class="admin-entrega-card-thumbs">' + thumbs + '</div>' +
            '<div class="admin-entrega-card-actions">' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-entrega-editar" data-id="' + esc(e.id) + '">Editar</button>' +
            '<button type="button" class="admin-btn admin-btn-primary admin-entrega-completar" data-id="' + esc(e.id) + '">Entrega completada</button>' +
            '<button type="button" class="admin-btn admin-btn-danger admin-entrega-cancelar" data-id="' + esc(e.id) + '">Eliminar entrega</button>' +
            '</div></article>';
    }

    function filaHistorico(e) {
        var piezas = (e.items || []).reduce(function (s, it) { return s + (it.cantidad || 1); }, 0);
        var estado = 'Completada';
        var tagCls = 'admin-tag-ok';
        var cuando = e.completadaEn || e.creadoEn;
        var fechaCierre = cuando
            ? ObebeAdminData.formatoFechaLarga(cuando)
            : ObebeAdminData.formatoFecha(e.fechaIso, e.fechaRaw);
        return '<tr><td><span class="admin-tag ' + tagCls + '">' + estado + '</span></td>' +
            '<td>' + esc(ObebeAdminData.formatoFecha(e.fechaIso, e.fechaRaw)) +
            (e.hora ? ' ' + esc(e.hora) : '') + '</td>' +
            '<td>' + esc(e.cliente) + htmlListaRefs(e.items) + '</td>' +
            '<td>' + esc(e.lugar) + '</td>' +
            '<td>' + piezas + '</td>' +
            '<td class="admin-muted-text">' + esc(fechaCierre) + '</td>' +
            '<td><button type="button" class="admin-btn admin-btn-danger admin-btn-compact admin-entrega-hist-borrar" data-id="' +
            esc(e.id) + '">Borrar</button></td></tr>';
    }

    function tarjetaHistoricoEntrega(e) {
        var piezas = (e.items || []).reduce(function (s, it) { return s + (it.cantidad || 1); }, 0);
        var estado = 'Completada';
        var tagCls = 'admin-tag-ok';
        var cuando = e.completadaEn || e.creadoEn;
        var fechaCierre = cuando
            ? ObebeAdminData.formatoFechaLarga(cuando)
            : ObebeAdminData.formatoFecha(e.fechaIso, e.fechaRaw);
        return '<article class="admin-entrega-hist-card">' +
            '<div class="admin-entrega-hist-card-head">' +
            '<span class="admin-tag ' + tagCls + '">' + estado + '</span>' +
            '<strong>' + esc(e.cliente) + '</strong></div>' +
            '<p class="admin-muted-text">' + esc(ObebeAdminData.formatoFecha(e.fechaIso, e.fechaRaw)) +
            (e.hora ? ' · ' + esc(e.hora) : '') + ' · ' + piezas + ' pza(s)</p>' +
            htmlListaRefs(e.items) +
            '<p><span class="admin-muted-text">Lugar:</span> ' + esc(e.lugar) + '</p>' +
            '<p class="admin-muted-text admin-entrega-hist-card-cierre">' + esc(fechaCierre) + '</p>' +
            '<button type="button" class="admin-btn admin-btn-danger admin-btn-compact admin-entrega-hist-borrar" data-id="' +
            esc(e.id) + '">Borrar</button></article>';
    }

    function esVistaTelefonoEntregas() {
        return window.matchMedia('(max-width: 899px)').matches;
    }

    function mount(container, opts) {
        opts = opts || {};
        var vendedor = opts.vendedor || 'OBEBE';

        function pintarHistorico() {
            var box = document.getElementById('adminEntregasHistorico');
            if (!box) return;
            var list = ObebeAdminData.listarHistoricoEntregas(40);
            if (!list.length) {
                box.innerHTML = '<p class="admin-muted-text" style="padding:0 1rem 1rem">Sin entregas cerradas todavía.</p>';
                return;
            }
            if (esVistaTelefonoEntregas()) {
                box.innerHTML = '<div class="admin-entrega-hist-cards">' +
                    list.map(tarjetaHistoricoEntrega).join('') + '</div>';
                return;
            }
            box.innerHTML = '<div class="admin-table-wrap admin-entrega-hist-scroll"><table class="admin-table admin-table-compact admin-entrega-hist-table"><thead><tr>' +
                '<th>Estado</th><th>Programada</th><th>Cliente</th><th>Lugar</th><th>Pzas.</th><th>Cierre</th><th></th>' +
                '</tr></thead><tbody>' + list.map(filaHistorico).join('') + '</tbody></table></div>';
        }

        function pintarLista() {
            var box = document.getElementById('adminEntregasLista');
            if (!box) return;
            var list = ObebeAdminData.listarEntregasAdmin('pendiente');
            if (!list.length) {
                box.innerHTML = '<p class="admin-muted-text" style="padding:0 1rem">' +
                    'No hay entregas pendientes. Al registrar una venta puedes programar la entrega desde el mismo flujo.</p>';
            } else {
                box.innerHTML = '<div class="admin-entrega-grid">' +
                    list.map(tarjetaEntrega).join('') + '</div>';
            }
            pintarHistorico();
        }

        container.innerHTML =
            '<div class="admin-panel"><div class="admin-panel-head"><h3>Entregas por hacer</h3></div>' +
            '<div id="adminEntregasLista"></div></div>' +
            '<div class="admin-panel" style="margin-top:1rem"><div class="admin-panel-head"><h3>Registro de entregas</h3></div>' +
            '<p class="admin-muted-text" style="padding:0 1rem 0.5rem;margin:0;font-size:0.82rem">' +
            'Entregas completadas (últimas 40).</p>' +
            '<div id="adminEntregasHistorico"></div></div>';

        var sesion = (mount._sesion = (mount._sesion || 0) + 1);
        function sigueAqui() {
            return mount._sesion === sesion && container.isConnected;
        }

        pintarLista();

        var cloud = global.ObebeAdminModulosCloud;
        var syncFn = cloud && (cloud.syncEntregasSoloLectura || cloud.syncEntregas);
        var syncEntP = syncFn ? syncFn() : Promise.resolve();
        syncEntP.finally(function () {
            if (sigueAqui()) pintarLista();
        });

        container.onclick = function (ev) {
            var edit = ev.target.closest('.admin-entrega-editar');
            if (edit) {
                var eid = edit.getAttribute('data-id');
                var ent = global.ObebeEntregasStore.getById(eid);
                if (!ent) return;
                abrirModalFormEntrega({
                    modo: 'editar',
                    entrega: ent,
                    onGuardada: function () { pintarLista(); }
                });
                return;
            }
            var comp = ev.target.closest('.admin-entrega-completar');
            if (comp) {
                var eidC = comp.getAttribute('data-id');
                var entC = global.ObebeEntregasStore.getById(eidC);
                var msgC = entC && entC.ventaYaRegistrada
                    ? 'Vas a marcar esta entrega como completada. La venta ya está registrada; esto solo cierra el pendiente.'
                    : 'Vas a confirmar la entrega. En ese momento se registra la venta. El stock ya está apartado y no se descuenta otra vez.';
                ObebeAdminDialog.confirm({
                    title: '¿Estás seguro?',
                    message: msgC,
                    confirmText: 'Sí, completar',
                    cancelText: 'No',
                    variant: 'warn'
                }).then(function (ok) {
                    if (!ok) return;
                    ObebeAdminData.completarEntregaProgramada(eidC, vendedor).then(function (res) {
                        if (!res.ok) {
                            ObebeAdminDialog.alert({ title: 'No se pudo', message: res.error || 'Error' });
                            return;
                        }
                        pintarLista();
                    });
                });
                return;
            }
            var cancel = ev.target.closest('.admin-entrega-cancelar');
            if (cancel) {
                var cid = cancel.getAttribute('data-id');
                var entX = global.ObebeEntregasStore.getById(cid);
                var msgX = entX && entX.ventaYaRegistrada
                    ? 'Se elimina la entrega. La venta sigue en Ventas y el stock no cambia.'
                    : 'Se elimina la entrega y las piezas vuelven al inventario. No hay venta registrada.';
                ObebeAdminDialog.confirm({
                    title: '¿Estás seguro?',
                    message: msgX,
                    confirmText: 'Sí, eliminar',
                    cancelText: 'No',
                    variant: 'danger'
                }).then(function (ok) {
                    if (!ok) return;
                    ObebeAdminData.cancelarEntregaProgramada(cid).then(function (res) {
                        if (!res.ok) {
                            ObebeAdminDialog.alert({ title: 'No se pudo', message: res.error || 'Error' });
                            return;
                        }
                        pintarLista();
                    });
                });
                return;
            }
            var histDel = ev.target.closest('.admin-entrega-hist-borrar');
            if (histDel) {
                var hid = histDel.getAttribute('data-id');
                ObebeAdminDialog.confirm({
                    title: '¿Borrar del registro?',
                    message: 'Se quita esta entrega del registro. La venta y el stock no cambian.',
                    confirmText: 'Borrar',
                    cancelText: 'Cancelar',
                    variant: 'danger'
                }).then(function (ok) {
                    if (!ok) return;
                    var resH = ObebeAdminData.borrarEntregaDelRegistro(hid);
                    if (!resH.ok) {
                        ObebeAdminDialog.alert({ title: 'No se pudo', message: resH.error || 'Error' });
                        return;
                    }
                    pintarLista();
                });
            }
        };
    }

    global.ObebeAdminEntregas = {
        mount: mount,
        abrirModalPostVenta: abrirModalPostVenta
    };
})(window);
