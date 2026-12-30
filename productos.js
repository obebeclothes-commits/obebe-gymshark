// Fijar altura del viewport al cargar para que al hacer scroll no se mueva todo (barra de direcciones, etc.)
(function() {
    function setVh() {
        document.documentElement.style.setProperty('--vh', (window.innerHeight / 100) + 'px');
    }
    setVh();
    window.addEventListener('orientationchange', function() { setTimeout(setVh, 100); });
})();

// Script para la página de productos completa
function productoVisibleEnTienda(p) {
    return Number(p && p.stock) > 0;
}
window.productoVisibleEnTienda = productoVisibleEnTienda;

function esRutaImagen(valor) {
    return /\.(png|jpe?g|webp|avif|gif|svg)(\?|$)/i.test(valor || '');
}

function candidatosImagen(fuente) {
    if (!fuente) return [];
    var q = '';
    var qi = fuente.indexOf('?');
    var path = fuente;
    if (qi >= 0) {
        q = fuente.slice(qi);
        path = fuente.slice(0, qi);
    }
    var base = path.replace(/\.(png|jpe?g|webp|avif|gif)$/i, '');
    var todos = [base + '.avif' + q, base + '.webp' + q, base + '.png' + q, base + '.jpeg' + q, base + '.jpg' + q, path + q];
    var unicos = todos.filter(function(v, i, a) { return v && a.indexOf(v) === i; });
    var extMatch = path.match(/\.(avif|webp|png|jpe?g|gif)$/i);
    if (extMatch) {
        var canon = (base + '.' + (extMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : extMatch[1].toLowerCase()) + q);
        var primero = path + (q || '');
        unicos = [primero, canon].concat(unicos.filter(function(u) { return u !== primero && u !== canon; }));
    }
    return unicos.filter(function(v, i, a) { return v && a.indexOf(v) === i; });
}

function candidatosImagenProducto(contenedor, fuente, numero) {
    numero = numero || 1;
    var list = candidatosImagen(fuente);
    if (!contenedor || !contenedor.dataset) return list;
    var id = String(contenedor.dataset.productId || '').trim();
    if (!id || !/^\d+$/.test(id)) return list;
    var suf = numero === 2 ? '.1' : '';
    var cat = (contenedor.dataset.productCategoria || 'Hombre').trim();
    var carpetas = cat === 'Mujer' ? ['mujer', 'hombre'] : ['hombre', 'mujer'];
    var version = typeof conVersionImagen === 'function'
        ? conVersionImagen
        : function (r) { return r || ''; };
    carpetas.forEach(function (c) {
        list = list.concat(candidatosImagen(version(c + '/' + id + suf + '.webp')));
    });
    return list.filter(function (v, i, a) { return v && a.indexOf(v) === i; });
}

function mostrarPlaceholderImagenProducto(contenedor, etiqueta) {
    contenedor.dataset.type = 'placeholder';
    contenedor.innerHTML = '';
    contenedor.classList.add('product-image--placeholder');
    var span = document.createElement('span');
    span.className = 'product-image-placeholder-label';
    span.textContent = etiqueta || 'Producto';
    contenedor.appendChild(span);
}

function renderizarImagenProducto(contenedor, fuente, opciones) {
    opciones = opciones || {};
    var numeroImg = opciones.numeroImagen === 2 ? 2 : 1;
    var candidatos = candidatosImagenProducto(contenedor, fuente, numeroImg);
    if (!candidatos.length) {
        if (typeof obtenerRutaImagenProducto === 'function' && contenedor.dataset.productId) {
            var fallback = obtenerRutaImagenProducto(
                { id: contenedor.dataset.productId, categoria: contenedor.dataset.productCategoria || 'Hombre' },
                numeroImg
            );
            candidatos = candidatosImagenProducto(contenedor, fallback, numeroImg);
        }
    }
    if (!candidatos.length) {
        mostrarPlaceholderImagenProducto(contenedor, contenedor.dataset.alt || '');
        return;
    }
    if (contenedor.dataset.type === 'img' || !contenedor.dataset.type) {
        contenedor.dataset.type = 'img';
        var alt = contenedor.dataset.alt || '';
        var img = document.createElement('img');
        img.alt = alt;
        img.loading = 'lazy';
        img.decoding = 'async';
        var intento = 0;
        img.addEventListener('load', function() {
            var ok = img.currentSrc || img.src;
            if (ok) contenedor.dataset.resolvedSrc = ok;
        });
        img.addEventListener('error', function() {
            intento += 1;
            if (intento < candidatos.length) {
                img.src = candidatos[intento];
                return;
            }
            if (opciones.noOcultarSiFalla && contenedor.dataset.img1) {
                renderizarImagenProducto(contenedor, contenedor.dataset.img1);
                return;
            }
            if (opciones.ocultarSiFalla) {
                delete contenedor.dataset.resolvedSrc;
                contenedor.remove();
                return;
            }
            delete contenedor.dataset.resolvedSrc;
            mostrarPlaceholderImagenProducto(contenedor, contenedor.dataset.alt || alt);
        });
        if (opciones.eager) img.loading = 'eager';
        img.src = candidatos[0];
        contenedor.innerHTML = '';
        contenedor.classList.remove('product-image--placeholder');
        contenedor.appendChild(img);
        return;
    }
    contenedor.textContent = fuente;
}

function inicializarHoverImagenes() {
    const grid = document.getElementById('productsGrid');
    if (!grid) return;

    grid.addEventListener('mouseover', (e) => {
        const card = e.target.closest('.product-card-full');
        if (!card || card.dataset.hovered === 'true') return;
        card.dataset.hovered = 'true';
        const imgContainer = card.querySelector('.product-image');
        if (imgContainer && imgContainer.dataset.img2) {
            renderizarImagenProducto(imgContainer, imgContainer.dataset.img2, { noOcultarSiFalla: true });
        }
    });

    grid.addEventListener('mouseout', (e) => {
        const card = e.target.closest('.product-card-full');
        if (!card) return;
        const related = e.relatedTarget;
        if (related && card.contains(related)) return;
        card.dataset.hovered = 'false';
        const imgContainer = card.querySelector('.product-image');
        if (imgContainer && imgContainer.dataset.img1) {
            renderizarImagenProducto(imgContainer, imgContainer.dataset.img1);
        }
    });
}

function obtenerCategoriaDeURL() {
    const params = new URLSearchParams(window.location.search);
    return params.get('categoria') || 'Hombre';
}

function tieneCategoriaEnURL() {
    return new URLSearchParams(window.location.search).has('categoria');
}

function esModoMayoreo() {
    var params = new URLSearchParams(window.location.search);
    var valor = (params.get('mayoreo') || '').trim().toLowerCase();
    if (valor === '1' || valor === 'si' || valor === 'true') return true;
    var retorno = params.get('retorno');
    if (retorno) {
        try {
            var retornoParams = new URLSearchParams(decodeURIComponent(retorno));
            var rv = (retornoParams.get('mayoreo') || '').trim().toLowerCase();
            if (rv === '1' || rv === 'si' || rv === 'true') return true;
        } catch (err) {
            // ignorar retorno mal formado
        }
    }
    return false;
}

function obtenerColeccionDeURL() {
    var params = new URLSearchParams(window.location.search);
    var valor = (params.get('coleccion') || '').trim();
    if (valor) return valor;
    var retorno = params.get('retorno');
    if (retorno) {
        try {
            var retornoParams = new URLSearchParams(decodeURIComponent(retorno));
            return (retornoParams.get('coleccion') || '').trim();
        } catch (err) {
            return '';
        }
    }
    return '';
}

function esModoColeccion() {
    return !!obtenerColeccionDeURL();
}

function normalizarColeccionClave(valor) {
    var clave = String(valor || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (clave === "GOLD'S GYM" || clave === 'GOLDS' || clave === 'GOLD GYM') return 'GOLDS GYM';
    return clave;
}

function coleccionEtiquetaProducto(producto) {
    if (!producto) return '';
    return producto.coleccionCatalogo || producto.coleccion || '';
}

function preservarColeccionesCatalogo() {
    ['productosHombre', 'productosMujer'].forEach(function(nombreLista) {
        var lista = typeof window[nombreLista] !== 'undefined' ? window[nombreLista] : null;
        if (!Array.isArray(lista)) return;
        lista.forEach(function(p) {
            if (!p.coleccionCatalogo && p.coleccion) {
                p.coleccionCatalogo = p.coleccion;
            }
        });
    });
}

window.preservarColeccionesCatalogo = preservarColeccionesCatalogo;

function productoEnColeccion(producto, coleccion) {
    if (!coleccion) return true;
    return normalizarColeccionClave(coleccionEtiquetaProducto(producto)) === normalizarColeccionClave(coleccion);
}

function esModoNuevoStock() {
    var params = new URLSearchParams(window.location.search);
    var valor = (params.get('nuevoStock') || '').trim().toLowerCase();
    if (valor === '1' || valor === 'si' || valor === 'true') return true;
    var retorno = params.get('retorno');
    if (retorno) {
        try {
            var retornoParams = new URLSearchParams(decodeURIComponent(retorno));
            var rv = (retornoParams.get('nuevoStock') || '').trim().toLowerCase();
            if (rv === '1' || rv === 'si' || rv === 'true') return true;
        } catch (err) {
            // ignorar retorno mal formado
        }
    }
    return false;
}

function esModoMayoreo50() {
    var params = new URLSearchParams(window.location.search);
    var valor = (params.get('mayoreo50') || '').trim().toLowerCase();
    if (valor === '1' || valor === 'si' || valor === 'true') return true;
    var retorno = params.get('retorno');
    if (retorno) {
        try {
            var retornoParams = new URLSearchParams(decodeURIComponent(retorno));
            var rv = (retornoParams.get('mayoreo50') || '').trim().toLowerCase();
            if (rv === '1' || rv === 'si' || rv === 'true') return true;
        } catch (err) {
            // ignorar retorno mal formado
        }
    }
    return false;
}

function esProductoMayoreo50(producto) {
    return !!producto && Number(producto.precioMayoreo50) > 0;
}

function esProductoNuevoStock(producto) {
    if (!producto || !producto.fechaStock || !window.fechaStockMasReciente) return false;
    return producto.fechaStock === window.fechaStockMasReciente;
}

function hayMarcaActivaEnURL() {
    return (leerFiltrosDesdeURL().marcas || []).length > 0;
}

function esModoCatalogoSeccionAcotado() {
    return esModoOfertasSemanal() || esModoColeccion() || esModoNuevoStock()
        || esModoMayoreo() || esModoMayoreo50();
}

function esModoMarcaAcotado() {
    return !!(obtenerMarcaDeURL() || '').trim() || hayMarcaActivaEnURL();
}

var obebeActualizarTituloPaginaFn = null;

// El filtro Hombre/Mujer aparece en Nuevo stock, Mayoreo, Ofertas semanales, Colecciones y al filtrar por marca.
function debeMostrarFiltroGenero() {
    return esModoNuevoStock() || esModoMayoreo() || esModoMayoreo50() || hayMarcaActivaEnURL()
        || esModoColeccion() || esModoOfertasSemanal();
}

function obtenerCategoriaFiltroGenero() {
    var params = new URLSearchParams(window.location.search);
    if (!params.has('categoria')) return '';
    return (params.get('categoria') || '').trim();
}

function categoriaEfectivaParaTitulo() {
    var params = new URLSearchParams(window.location.search);
    if (params.has('categoria')) {
        var cat = (params.get('categoria') || '').trim();
        return cat || 'Hombre';
    }
    if (debeMostrarFiltroGenero()) return '';
    return 'Hombre';
}

function tituloAtletasSegunGenero(cat) {
    if (cat === 'Mujer') return 'PARA NUESTRAS ATLETAS';
    if (cat === 'Hombre') return 'PARA NUESTROS ATLETAS';
    return 'Productos';
}

function actualizarMayoreoPageSwitch() {
    var cont = document.getElementById('mayoreoPageSwitch');
    var link20 = document.getElementById('mayoreoSwitch20Link');
    var link50 = document.getElementById('mayoreoSwitch50Link');
    if (!cont) return;
    var enPlus20 = esModoMayoreo() && !esModoMayoreo50();
    var enPlus50 = esModoMayoreo50() && !esModoMayoreo();
    cont.hidden = !(enPlus20 || enPlus50);
    if (link20) link20.hidden = !enPlus50;
    if (link50) link50.hidden = !enPlus20;
    if (enPlus50 && link20) {
        var params20 = new URLSearchParams(window.location.search);
        params20.delete('mayoreo50');
        params20.set('mayoreo', '1');
        var qs20 = params20.toString();
        link20.href = window.location.pathname + (qs20 ? '?' + qs20 : '');
    }
    if (enPlus20 && link50) {
        var params50 = new URLSearchParams(window.location.search);
        params50.delete('mayoreo');
        params50.set('mayoreo50', '1');
        var qs50 = params50.toString();
        link50.href = window.location.pathname + (qs50 ? '?' + qs50 : '');
    }
}

function actualizarFiltroGeneroNuevoStockUI() {
    var cont = document.getElementById('nuevoStockGenderFilter');
    if (!cont) return;
    var activo = debeMostrarFiltroGenero();
    cont.hidden = !activo;
    if (!activo) return;
    var cat = obtenerCategoriaFiltroGenero();
    cont.querySelectorAll('.nuevo-stock-gender-btn').forEach(function(btn) {
        var val = btn.getAttribute('data-categoria') || '';
        var seleccionado = val === (cat || '');
        btn.classList.toggle('is-active', seleccionado);
        btn.setAttribute('aria-pressed', seleccionado ? 'true' : 'false');
    });
}

function refrescarSeccionCatalogo() {
    if (typeof obebeActualizarTituloPaginaFn === 'function') {
        obebeActualizarTituloPaginaFn();
    }
    actualizarFiltroGeneroNuevoStockUI();
    var productosCategoria = obtenerProductosPorCategoria();
    generarFiltros(productosCategoria);
    restaurarFiltrosDesdeURL();
    var productosFiltrados = aplicarFiltrosYOrdenar(productosCategoria);
    aplicarBusquedaYRenderizar(productosFiltrados);
    actualizarMayoreoPageSwitch();
}

function navegarFiltroGeneroNuevoStock(categoria) {
    var params = new URLSearchParams(window.location.search);
    if (categoria) {
        params.set('categoria', categoria);
    } else {
        params.delete('categoria');
    }
    var qs = params.toString();
    history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
    var scrollY = window.scrollY || 0;
    refrescarSeccionCatalogo();
    requestAnimationFrame(function() {
        window.scrollTo(0, scrollY);
    });
}

function inicializarFiltroGeneroNuevoStock() {
    var cont = document.getElementById('nuevoStockGenderFilter');
    if (!cont) return;
    actualizarFiltroGeneroNuevoStockUI();
    cont.querySelectorAll('.nuevo-stock-gender-btn').forEach(function(btn) {
        if (btn.dataset.genderBound === '1') return;
        btn.dataset.genderBound = '1';
        btn.addEventListener('click', function() {
            navegarFiltroGeneroNuevoStock(btn.getAttribute('data-categoria') || '');
        });
    });
}

var FACTOR_PRECIO_OFERTA_SEMANAL = 0.75;

function esPaginaOfertasSemanales() {
    var path = (window.location.pathname || '').replace(/\\/g, '/');
    return /ofertas-semanales\.html$/i.test(path);
}

function esProductoOfertaSemanal(producto) {
    if (!producto) return false;
    var retail = Number(producto.precio) || 0;
    var oferta = precioOfertaSemanalProducto(producto);
    return oferta > 0 && retail > oferta;
}

function precioOfertaSemanalProducto(producto) {
    var retail = Number(producto && producto.precio) || 0;
    var precioSheet = Number(producto && producto.precioOfertaSemanal);
    if (precioSheet > 0) return Math.round(precioSheet * 100) / 100;
    if (producto && producto.ofertaSemanal && retail > 0) {
        return Math.round(retail * FACTOR_PRECIO_OFERTA_SEMANAL * 100) / 100;
    }
    return 0;
}

function porcentajeDescuentoOfertaSemanalProducto(producto) {
    var retail = Number(producto && producto.precio) || 0;
    var oferta = precioOfertaSemanalProducto(producto);
    if (retail <= 0 || oferta <= 0 || oferta >= retail) return 0;
    return Math.round((1 - oferta / retail) * 100);
}

function esModoOfertasSemanal() {
    if (esPaginaOfertasSemanales() || window.__OEBE_PAGINA_OFERTAS === true) return true;
    var params = new URLSearchParams(window.location.search);
    var valor = (params.get('ofertas') || '').trim().toLowerCase();
    if (valor === '1' || valor === 'si' || valor === 'true') return true;
    var retorno = params.get('retorno');
    if (retorno) {
        try {
            var retornoParams = new URLSearchParams(decodeURIComponent(retorno));
            var rv = (retornoParams.get('ofertas') || '').trim().toLowerCase();
            if (rv === '1' || rv === 'si' || rv === 'true') return true;
        } catch (err) {
            // ignorar retorno mal formado
        }
    }
    return false;
}

function esOfertaSemanalCategoriaMujer(producto) {
    return !!(producto && producto.categoria === 'Mujer');
}

function deduplicarOfertasSemanalesConStock(lista) {
    var vistos = new Set();
    var out = [];
    (lista || []).forEach(function(p) {
        if (!esProductoOfertaSemanal(p) || Number(p.stock) <= 0) return;
        var id = String(p.id);
        if (vistos.has(id)) return;
        vistos.add(id);
        out.push(p);
    });
    out.sort(function(a, b) { return Number(b.id) - Number(a.id); });
    return out;
}

function intercalarOfertasHombreMujer(listaHombre, listaMujer, limite) {
    var hombre = listaHombre.slice();
    var mujer = listaMujer.slice();
    var resultado = [];
    var i = 0;
    var j = 0;
    var turnoHombre = true;
    var max = typeof limite === 'number' && limite > 0 ? limite : Infinity;

    while (resultado.length < max && (i < hombre.length || j < mujer.length)) {
        if (turnoHombre) {
            if (i < hombre.length) {
                resultado.push(hombre[i++]);
                turnoHombre = false;
            } else if (j < mujer.length) {
                resultado.push(mujer[j++]);
            } else {
                break;
            }
        } else if (j < mujer.length) {
            resultado.push(mujer[j++]);
            turnoHombre = true;
        } else if (i < hombre.length) {
            resultado.push(hombre[i++]);
        } else {
            break;
        }
    }
    return resultado;
}

function recolectarOfertasSemanalesIntercaladas(limite) {
    var hombreRaw = [];
    if (typeof productosHombre !== 'undefined' && Array.isArray(productosHombre)) {
        hombreRaw = hombreRaw.concat(productosHombre);
    } else if (typeof productos !== 'undefined' && Array.isArray(productos)) {
        hombreRaw = hombreRaw.concat(productos);
    }
    var mujerRaw = typeof productosMujer !== 'undefined' && Array.isArray(productosMujer)
        ? productosMujer.slice()
        : [];

    var hombre = deduplicarOfertasSemanalesConStock(
        hombreRaw.filter(function(p) { return !esOfertaSemanalCategoriaMujer(p); })
    );
    var mujer = deduplicarOfertasSemanalesConStock(
        mujerRaw.filter(function(p) { return esOfertaSemanalCategoriaMujer(p); })
    );

    return intercalarOfertasHombreMujer(hombre, mujer, limite);
}

function ordenarListaOfertasSemanalesIntercalado(productos) {
    if (!productos || !productos.length) return productos || [];
    var hombre = deduplicarOfertasSemanalesConStock(
        productos.filter(function(p) { return !esOfertaSemanalCategoriaMujer(p); })
    );
    var mujer = deduplicarOfertasSemanalesConStock(
        productos.filter(function(p) { return esOfertaSemanalCategoriaMujer(p); })
    );
    var idsUsados = new Set();
    var intercalado = intercalarOfertasHombreMujer(hombre, mujer);
    intercalado.forEach(function(p) { idsUsados.add(String(p.id)); });
    productos.forEach(function(p) {
        if (!idsUsados.has(String(p.id)) && productoVisibleEnTienda(p)) intercalado.push(p);
    });
    return intercalado;
}

function obtenerProductosOfertaSemanal(limite) {
    var max = typeof limite === 'number' ? limite : 4;
    return recolectarOfertasSemanalesIntercaladas(max);
}

function precioRebajadoProducto(producto) {
    if (!esProductoOfertaSemanal(producto)) return 0;
    var oferta = precioOfertaSemanalProducto(producto);
    var retail = Number(producto && producto.precio) || 0;
    if (oferta > 0 && (retail <= 0 || oferta < retail)) return oferta;
    return 0;
}

function precioVigenteProducto(producto) {
    var base = Number(producto && producto.precio) || 0;
    if (esModoMayoreo50() && esProductoMayoreo50(producto)) {
        base = Number(producto.precioMayoreo50);
    } else if (esModoMayoreo() && producto && producto.mayoreo && Number(producto.precioMayoreo) > 0) {
        base = Number(producto.precioMayoreo);
    }
    var rebaja = precioRebajadoProducto(producto);
    if (rebaja > 0 && (base <= 0 || rebaja < base)) return rebaja;
    return base;
}

/** Precio que se cobra. +20 y +50 solo al llegar a esas piezas. Si la rebaja es más baja, se cobra la rebaja. */
function precioCobroProducto(producto, totalPiezas) {
    producto = producto || {};
    var piezas = Math.max(0, parseInt(totalPiezas, 10) || 0);
    var retail = Number(producto.precio) || 0;
    var p20 = Number(producto.precioMayoreo) > 0 ? Number(producto.precioMayoreo) : 0;
    var p50 = Number(producto.precioMayoreo50) > 0 ? Number(producto.precioMayoreo50) : 0;
    var tier = retail;
    if (piezas >= 50 && p50 > 0) tier = p50;
    else if (piezas >= 20 && p20 > 0) tier = p20;
    else if (piezas >= 20 && retail > 0 && !(p20 > 0 || p50 > 0)) tier = Math.round(retail * 0.9);
    var rebaja = precioRebajadoProducto(producto);
    if (rebaja > 0 && (tier <= 0 || rebaja < tier)) return rebaja;
    return tier;
}

function camposPrecioItem(item) {
    item = item || {};
    var menudeo = Number(item.precioMenudeo) || 0;
    var actual = Number(item.precio) || 0;
    var p20 = Number(item.precioMayoreo) || 0;
    if (!p20 && item.esMayoreo && menudeo > 0 && actual > 0 && actual < menudeo - 0.009) p20 = actual;
    return {
        precio: menudeo > 0 ? menudeo : actual,
        precioMayoreo: p20,
        precioMayoreo50: Number(item.precioMayoreo50) || 0,
        mayoreo: !!item.mayoreo || !!item.esMayoreo || p20 > 0,
        ofertaSemanal: !!item.ofertaSemanal || !!item.esOfertaSemanal,
        precioOfertaSemanal: Number(item.precioOfertaSemanal) || 0
    };
}

function aplicarPreciosPorPiezas(carrito) {
    var piezas = 0;
    (carrito || []).forEach(function (it) {
        piezas += it && it.cantidad ? it.cantidad : 0;
    });
    return (carrito || []).map(function (item) {
        if (!item) return item;
        var producto = resolverProductoCarrito(item);
        if (producto) {
            item.precioMenudeo = Number(producto.precio) || item.precioMenudeo || 0;
            item.precioMayoreo = Number(producto.precioMayoreo) || 0;
            item.precioMayoreo50 = Number(producto.precioMayoreo50) || 0;
            item.mayoreo = !!producto.mayoreo;
            item.esMayoreo = !!producto.mayoreo;
            item.esOfertaSemanal = esProductoOfertaSemanal(producto);
            item.ofertaSemanal = !!producto.ofertaSemanal;
            item.precioOfertaSemanal = Number(producto.precioOfertaSemanal) || 0;
        }
        item.precio = precioCobroProducto(producto || camposPrecioItem(item), piezas);
        return item;
    });
}

function htmlPrecioOfertaSemanalMarkup(producto, sinBadge) {
    if (!esProductoOfertaSemanal(producto)) return '';
    var retail = Number(producto.precio) || 0;
    var precioOferta = precioOfertaSemanalProducto(producto);
    if (!(precioOferta > 0 && retail > precioOferta)) return '';
    var html = '<p class="product-price product-price-oferta-semanal">'
        + '<span class="product-price-retail">$' + formatearPrecio(retail) + '</span>'
        + '<span class="product-price-wholesale">$' + formatearPrecio(precioOferta) + '</span>';
    if (!sinBadge) {
        html += htmlBadgeDescuento(porcentajeDescuentoOfertaSemanalProducto(producto));
    }
    html += '</p>';
    return html;
}

function normalizarEtiquetaPorcentajeBadge(valor) {
    if (valor === null || valor === undefined || valor === '') return '';
    var texto = String(valor).trim();
    if (!texto) return '';
    if (texto.charAt(0) === '-') texto = texto.slice(1).trim();
    if (texto.indexOf('%') !== -1) return '-' + texto.replace(/^-+/, '');
    var num = parseInt(texto, 10);
    if (!isNaN(num) && num > 0) return '-' + num + '%';
    return '-' + texto + (texto.indexOf('%') === -1 ? '%' : '');
}

function porcentajeDesdePrecios(precioBase, precioDestino) {
    var base = Number(precioBase) || 0;
    var destino = Number(precioDestino) || 0;
    if (base <= 0 || destino <= 0 || destino >= base) return 0;
    return Math.round((1 - destino / base) * 100);
}

function textoBadgeMayoreo20(producto) {
    if (!producto || !producto.mayoreo) return '';
    var mayor = Number(producto.precioMayoreo) || 0;
    if (mayor <= 0) return '';
    if (producto.descuentoMayoreo) return normalizarEtiquetaPorcentajeBadge(producto.descuentoMayoreo);
    var pct = porcentajeDesdePrecios(producto.precio, mayor);
    return pct > 0 ? ('-' + pct + '%') : '';
}

function textoBadgeMayoreo50(producto) {
    if (!esProductoMayoreo50(producto)) return '';
    if (producto.descuentoMayoreo50) return normalizarEtiquetaPorcentajeBadge(producto.descuentoMayoreo50);
    var mayor50 = Number(producto.precioMayoreo50) || 0;
    var pct = porcentajeDesdePrecios(producto.precio, mayor50);
    return pct > 0 ? ('-' + pct + '%') : '';
}

function adjuntarBadgeDescuentoEnImagen(imageWrap, producto) {
    if (!imageWrap || !producto) return;

    var textoBadge = '';
    var claseBadge = 'product-card-oferta-badge';

    if (esModoMayoreo50() && esProductoMayoreo50(producto)) {
        textoBadge = textoBadgeMayoreo50(producto);
        claseBadge = 'product-card-oferta-badge product-card-mayoreo50-badge';
    } else if (esModoMayoreo() && producto.mayoreo && Number(producto.precioMayoreo) > 0) {
        textoBadge = textoBadgeMayoreo20(producto);
        claseBadge = 'product-card-oferta-badge product-card-mayoreo-badge';
    } else if (!esModoMayoreo() && !esModoMayoreo50() && esProductoOfertaSemanal(producto)) {
        var pctOferta = porcentajeDescuentoOfertaSemanalProducto(producto);
        if (pctOferta > 0) textoBadge = '-' + pctOferta + '%';
    }

    if (!textoBadge) return;

    var badge = document.createElement('span');
    badge.className = claseBadge;
    badge.textContent = textoBadge;
    imageWrap.appendChild(badge);
}

function adjuntarBadgeOfertaSemanalEnImagen(imageWrap, producto) {
    adjuntarBadgeDescuentoEnImagen(imageWrap, producto);
}

function refProductoTienda(producto) {
    if (!producto) return '';
    var id = parseInt(producto.id, 10);
    return id > 0 ? String(id) : '';
}

function adjuntarRefEnImagen(imageWrap, producto) {
    if (!imageWrap || !producto) return;
    var ref = refProductoTienda(producto);
    if (!ref) return;
    var badge = document.createElement('span');
    badge.className = 'product-ref-badge';
    badge.textContent = ref;
    badge.title = 'Ref ' + ref;
    badge.setAttribute('aria-hidden', 'true');
    imageWrap.appendChild(badge);
}

function htmlPrecioListadoProducto(producto, opciones) {
    var opts = opciones || {};
    if (!esModoMayoreo50() && !esModoMayoreo()) {
        var ofertaHtml = htmlPrecioOfertaSemanalMarkup(producto, !!opts.sinBadgeOferta);
        if (ofertaHtml) return ofertaHtml;
    }
    if (typeof htmlPrecioProducto === 'function') {
        return htmlPrecioProducto(producto);
    }
    return '<p class="product-price">$' + formatearPrecio(precioVigenteProducto(producto)) + '</p>';
}

function htmlBadgeDescuento(porcentaje, extraClase) {
    if (!porcentaje) return '';
    var texto = String(porcentaje).indexOf('%') !== -1 ? String(porcentaje) : (porcentaje + '%');
    var cls = 'product-discount-badge' + (extraClase ? ' ' + extraClase : '');
    return '<span class="' + cls + '">-' + texto + '</span>';
}

function htmlPrecioProducto(producto) {
    var retail = Number(producto.precio) || 0;
    var mayor = Number(producto.precioMayoreo) || 0;
    var mayor50 = Number(producto.precioMayoreo50) || 0;

    if (esModoMayoreo50() && mayor50 > 0) {
        var partes = '';
        if (retail > 0) {
            partes += '<span class="price-tier"><span class="product-price-retail">$' + formatearPrecio(retail) + '</span></span>';
        }
        if (mayor > 0 && Math.abs(mayor - mayor50) > 0.009) {
            partes += '<span class="price-tier">'
                + '<span class="product-price-retail">$' + formatearPrecio(mayor) + '</span>'
                + htmlBadgeDescuento(producto.descuentoMayoreo, 'product-discount-badge-20')
                + '</span>';
        }
        partes += '<span class="price-tier">'
            + '<span class="product-price-wholesale">$' + formatearPrecio(mayor50) + '</span>'
            + htmlBadgeDescuento(producto.descuentoMayoreo50)
            + '</span>';
        return '<p class="product-price product-price-mayoreo product-price-mayoreo50">' + partes + '</p>';
    }

    if (esModoMayoreo() && producto.mayoreo && mayor > 0) {
        if (retail > 0 && Math.abs(retail - mayor) > 0.009) {
            return '<p class="product-price product-price-mayoreo">'
                + '<span class="product-price-retail">$' + formatearPrecio(retail) + '</span>'
                + '<span class="product-price-wholesale">$' + formatearPrecio(mayor) + '</span>'
                + htmlBadgeDescuento(producto.descuentoMayoreo)
                + '</p>';
        }
        return '<p class="product-price">$' + formatearPrecio(mayor) + htmlBadgeDescuento(producto.descuentoMayoreo) + '</p>';
    }
    var markupOferta = htmlPrecioOfertaSemanalMarkup(producto, true);
    if (markupOferta) return markupOferta;
    return '<p class="product-price">$' + formatearPrecio(precioVigenteProducto(producto)) + '</p>';
}

window.esModoMayoreo = esModoMayoreo;
window.esModoMayoreo50 = esModoMayoreo50;
window.esProductoMayoreo50 = esProductoMayoreo50;
window.esModoNuevoStock = esModoNuevoStock;
window.esModoColeccion = esModoColeccion;
window.obtenerColeccionDeURL = obtenerColeccionDeURL;
window.esProductoNuevoStock = esProductoNuevoStock;
window.precioVigenteProducto = precioVigenteProducto;
window.precioCobroProducto = precioCobroProducto;
window.htmlPrecioProducto = htmlPrecioProducto;
window.htmlPrecioListadoProducto = htmlPrecioListadoProducto;
window.htmlPrecioOfertaSemanalMarkup = htmlPrecioOfertaSemanalMarkup;
window.adjuntarBadgeOfertaSemanalEnImagen = adjuntarBadgeOfertaSemanalEnImagen;
window.adjuntarBadgeDescuentoEnImagen = adjuntarBadgeDescuentoEnImagen;
window.adjuntarRefEnImagen = adjuntarRefEnImagen;
window.esProductoOfertaSemanal = esProductoOfertaSemanal;
window.precioOfertaSemanalProducto = precioOfertaSemanalProducto;
window.porcentajeDescuentoOfertaSemanalProducto = porcentajeDescuentoOfertaSemanalProducto;
window.esModoOfertasSemanal = esModoOfertasSemanal;
window.esPaginaOfertasSemanales = esPaginaOfertasSemanales;
window.obtenerProductosOfertaSemanal = obtenerProductosOfertaSemanal;

function obtenerMarcaDeURL() {
    const params = new URLSearchParams(window.location.search);
    return (params.get('marca') || '').trim();
}

// Devuelve el array de productos según la categoría (sin filtrar por marca; eso va en el panel de filtros)
function obtenerProductosPorCategoria() {
    var params = new URLSearchParams(window.location.search);
    var modoMayoreo = esModoMayoreo();
    var modoMayoreo50 = esModoMayoreo50();
    var modoNuevoStock = esModoNuevoStock();
    var coleccion = obtenerColeccionDeURL();
    var categoria = params.get('categoria') || 'Hombre';

    if (esModoOfertasSemanal()) {
        return recolectarOfertasSemanalesIntercaladas();
    }

    if (coleccion) {
        var todosColeccion = [];
        if (typeof productosHombre !== 'undefined' && Array.isArray(productosHombre)) {
            todosColeccion = todosColeccion.concat(productosHombre);
        } else if (typeof productos !== 'undefined' && Array.isArray(productos)) {
            todosColeccion = todosColeccion.concat(productos);
        }
        if (typeof productosMujer !== 'undefined' && Array.isArray(productosMujer)) {
            todosColeccion = todosColeccion.concat(productosMujer);
        }
        return todosColeccion.filter(function(p) {
            if (!productoVisibleEnTienda(p)) return false;
            return productoEnColeccion(p, coleccion);
        });
    }

    function filtrarLista(lista, cat) {
        return lista.filter(function(p) {
            if (!(p.categoria === cat || p.categoria === 'Unisex')) return false;
            if (!productoVisibleEnTienda(p)) return false;
            if (modoNuevoStock) return esProductoNuevoStock(p);
            if (modoMayoreo50) return esProductoMayoreo50(p);
            if (modoMayoreo) return !!p.mayoreo;
            return true;
        });
    }

    // "Todos" (sin categoría en la URL) combina Hombre + Mujer cuando el filtro de género está activo
    // (Nuevo stock, Mayoreo +20/+50 o filtro por marca). La marca se aplica luego en aplicarFiltrosYOrdenar.
    if (!tieneCategoriaEnURL() && debeMostrarFiltroGenero()) {
        var todos = [];
        if (typeof productosHombre !== 'undefined' && Array.isArray(productosHombre)) {
            todos = todos.concat(productosHombre);
        } else if (typeof productos !== 'undefined' && Array.isArray(productos)) {
            todos = todos.concat(productos);
        }
        if (typeof productosMujer !== 'undefined' && Array.isArray(productosMujer)) {
            todos = todos.concat(productosMujer);
        }
        return todos.filter(function(p) {
            if (!productoVisibleEnTienda(p)) return false;
            if (modoNuevoStock) return esProductoNuevoStock(p);
            if (modoMayoreo50) return esProductoMayoreo50(p);
            if (modoMayoreo) return !!p.mayoreo;
            return true;
        });
    }

    if (categoria === 'Mujer') {
        return typeof productosMujer !== 'undefined'
            ? filtrarLista(productosMujer, 'Mujer')
            : [];
    }
    return filtrarLista(productos, categoria);
}

function resolverCategoriaOpcionesFiltro(productos) {
    if (esModoCatalogoSeccionAcotado()) return '';
    if (esModoMarcaAcotado() && debeMostrarFiltroGenero() && !tieneCategoriaEnURL()) return '';
    if (debeMostrarFiltroGenero() && !tieneCategoriaEnURL()) {
        var catFiltro = obtenerCategoriaFiltroGenero();
        if (catFiltro === 'Hombre' || catFiltro === 'Mujer') return catFiltro;
        return '';
    }
    var cat = obtenerCategoriaDeURL();
    if (cat === 'Hombre' || cat === 'Mujer') return cat;
    return '';
}

function obtenerCatalogoCompletoPorCategoria(categoria) {
    var lista = [];
    if (categoria === 'Mujer') {
        lista = typeof productosMujer !== 'undefined' && Array.isArray(productosMujer) ? productosMujer : [];
    } else if (categoria === 'Hombre') {
        if (typeof productosHombre !== 'undefined' && Array.isArray(productosHombre)) lista = productosHombre;
        else lista = typeof productos !== 'undefined' && Array.isArray(productos) ? productos : [];
    }
    return lista.filter(productoVisibleEnTienda);
}

function filtrarProductosPorGeneroEnURL(productos) {
    var lista = productos || [];
    if (!debeMostrarFiltroGenero() || !tieneCategoriaEnURL()) return lista;
    var catUrl = obtenerCategoriaDeURL();
    return lista.filter(function(p) {
        return p.categoria === catUrl || p.categoria === 'Unisex';
    });
}

function acotarListaASeccionActiva(productos) {
    var lista = filtrarProductosPorGeneroEnURL(productos || []);
    var marcaUrl = (obtenerMarcaDeURL() || '').trim();
    if (marcaUrl) {
        lista = lista.filter(function(p) {
            return marcaCoincideFiltro(p.marca, marcaUrl);
        });
    }
    return lista;
}

function obtenerProductosBaseParaOpcionesFiltro(productosVisibles) {
    if (esModoCatalogoSeccionAcotado() || esModoMarcaAcotado()) {
        return acotarListaASeccionActiva(productosVisibles || []);
    }
    var cat = resolverCategoriaOpcionesFiltro(productosVisibles);
    if (cat === 'Hombre' || cat === 'Mujer') {
        return obtenerCatalogoCompletoPorCategoria(cat).filter(function(p) {
            return p.categoria === cat || p.categoria === 'Unisex';
        });
    }
    return productosVisibles || [];
}

function fusionarValoresFiltro(listaA, listaB) {
    var set = new Set();
    (listaA || []).forEach(function(v) { if (v) set.add(v); });
    (listaB || []).forEach(function(v) { if (v) set.add(v); });
    return Array.from(set);
}

function opcionesDesdeListaProductos(productos) {
    const tallas = new Set();
    const tipos = new Set();
    const colores = new Set();
    const marcas = new Set();

    (productos || []).forEach(function(producto) {
        const tallaBase = producto.tallaBase || obtenerTallaBaseFallback(producto.talla);
        if (tallaBase) tallas.add(tallaBase);
        const tipo = producto.tipo || obtenerTipoProductoFallback(producto.nombre);
        if (tipo) tipos.add(tipo);
        if (producto.color) colores.add(producto.color);
        if (producto.marca) marcas.add(producto.marca);
    });

    return {
        tallas: Array.from(tallas),
        tipos: Array.from(tipos),
        colores: Array.from(colores),
        marcas: Array.from(marcas)
    };
}

// Tallas, tipos, colores y marcas: catálogo del género + inventario Sheet (sin mezclar Hombre/Mujer).
function tiposPermitidosEnCatalogo(categoria) {
    var permitidos = new Set();
    obtenerCatalogoCompletoPorCategoria(categoria).forEach(function(p) {
        if (!(p.categoria === categoria || p.categoria === 'Unisex')) return;
        var tipo = p.tipo || obtenerTipoProductoFallback(p.nombre);
        if (tipo) permitidos.add(tipo);
    });
    return permitidos;
}

if (typeof window !== 'undefined') {
    window.obebeTiposPermitidosEnCatalogo = tiposPermitidosEnCatalogo;
}

function filtrarTiposOpcionesPorCategoria(tipos, categoria) {
    if (categoria !== 'Hombre' && categoria !== 'Mujer') return tipos;
    var permitidos = tiposPermitidosEnCatalogo(categoria);
    return (tipos || []).filter(function(t) { return permitidos.has(t); });
}

function obtenerOpcionesFiltros(productos) {
    var base = obtenerProductosBaseParaOpcionesFiltro(productos);
    var desdeProductos = opcionesDesdeListaProductos(base);

    if (esModoCatalogoSeccionAcotado() || esModoMarcaAcotado()) {
        return {
            tallas: ordenarTallas(desdeProductos.tallas),
            tipos: ordenarAlfabetico(desdeProductos.tipos),
            colores: ordenarAlfabetico(desdeProductos.colores),
            marcas: ordenarAlfabetico(desdeProductos.marcas)
        };
    }

    var cat = resolverCategoriaOpcionesFiltro(productos);
    var sheet = cat && typeof window.opcionesInventarioSheet !== 'undefined'
        ? window.opcionesInventarioSheet[cat]
        : null;

    if (!sheet) {
        return {
            tallas: desdeProductos.tallas.slice().sort(),
            tipos: filtrarTiposOpcionesPorCategoria(ordenarAlfabetico(desdeProductos.tipos), cat),
            colores: ordenarAlfabetico(desdeProductos.colores),
            marcas: ordenarAlfabetico(desdeProductos.marcas)
        };
    }

    return {
        tallas: ordenarTallas(fusionarValoresFiltro(sheet.tallas, desdeProductos.tallas)),
        tipos: filtrarTiposOpcionesPorCategoria(
            ordenarAlfabetico(fusionarValoresFiltro(sheet.tipos, desdeProductos.tipos)),
            cat
        ),
        colores: ordenarAlfabetico(fusionarValoresFiltro(sheet.colores, desdeProductos.colores)),
        marcas: ordenarAlfabetico(fusionarValoresFiltro(sheet.marcas, desdeProductos.marcas))
    };
}

// Función de respaldo para extraer talla base (por si algún producto no tiene tallaBase)
function obtenerTallaBaseFallback(talla) {
    if (!talla) return '';
    const tallaUpper = talla.toUpperCase();
    if (tallaUpper.includes('XL')) return 'XL';
    if (tallaUpper.includes('L')) return 'L';
    if (tallaUpper.includes('M')) return 'M';
    if (tallaUpper.includes('S')) return 'S';
    return '';
}

// Función de respaldo para extraer tipo (por si algún producto no tiene tipo)
function claveTipoFiltro(tipo) {
    var t = String(tipo || '').trim().toLowerCase();
    if (t === 'sports bra' || t === 'sport bra') return 'sport-bra';
    if (t === 'short' || t === 'shorts') return 'short';
    return t.replace(/\s+/g, ' ');
}

function tipoCoincideFiltro(tipoProducto, tipoFiltro) {
    if (!tipoFiltro) return true;
    var a = claveTipoFiltro(tipoProducto);
    var b = claveTipoFiltro(tipoFiltro);
    return a === b;
}

function obtenerTipoProductoFallback(nombre) {
    const nombreLower = nombre.toLowerCase();
    if (nombreLower.includes('short')) return 'Shorts';
    if (nombreLower.includes('hoodie')) return 'Hoodie';
    if (nombreLower.includes('t-shirt') || nombreLower.includes('shirt')) return 'T-Shirt';
    if (nombreLower.includes('jogger')) return 'Joggers';
    if (nombreLower.includes('tank top')) return 'Tank Top';
    if (nombreLower.includes('legging')) return 'Leggings';
    if (nombreLower.includes('sports bra') || nombreLower.includes('bra')) return 'Sports Bra';
    if (nombreLower.includes('crop top')) return 'Crop Top';
    return 'Otro';
}

// Orden preferido de tallas: S, M, L, XL, UNI y luego numéricas (30, 32...)
var ORDEN_TALLAS = ['S', 'M', 'L', 'XL', 'UNI'];

function ordenarTallas(tallas) {
    return (tallas || []).slice().sort(function(a, b) {
        var ia = ORDEN_TALLAS.indexOf(String(a).toUpperCase());
        var ib = ORDEN_TALLAS.indexOf(String(b).toUpperCase());
        var numA = parseFloat(a);
        var numB = parseFloat(b);
        var esNumA = !isNaN(numA);
        var esNumB = !isNaN(numB);

        // 1) Las de la lista preferida primero, en su orden
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;

        // 2) Luego las numéricas ordenadas de menor a mayor
        if (esNumA && esNumB) return numA - numB;
        if (esNumA) return -1;
        if (esNumB) return 1;

        // 3) El resto, alfabético
        return String(a).localeCompare(String(b), 'es', { sensitivity: 'base' });
    });
}

function ordenarAlfabetico(valores) {
    return (valores || []).slice().sort(function(a, b) {
        return String(a).localeCompare(String(b), 'es', { sensitivity: 'base' });
    });
}

// Función para generar los checkboxes de filtros
function generarFiltros(productos) {
    const opciones = obtenerOpcionesFiltros(productos);
    const tallasOrdenadas = ordenarTallas(opciones.tallas);
    const tiposOrdenados = ordenarAlfabetico(opciones.tipos);
    const marcasOrdenadas = ordenarAlfabetico(opciones.marcas);
    
    // Generar filtros de talla
    const tallaFilters = document.getElementById('tallaFilters');
    if (tallaFilters) {
        tallaFilters.innerHTML = '';
        tallasOrdenadas.forEach(talla => {
            const item = document.createElement('div');
            item.className = 'filter-checkbox-item';
            item.innerHTML = `
                <input type="checkbox" id="talla-${escapeHtml(talla)}" value="${escapeHtml(talla)}" class="filter-checkbox">
                <label for="talla-${escapeHtml(talla)}">${escapeHtml(talla)}</label>
            `;
            tallaFilters.appendChild(item);
        });
    }

    // Generar filtros de tipo
    const tipoFilters = document.getElementById('tipoFilters');
    if (tipoFilters) {
        tipoFilters.innerHTML = '';
        tiposOrdenados.forEach(tipo => {
            const item = document.createElement('div');
            item.className = 'filter-checkbox-item';
            item.innerHTML = `
                <input type="checkbox" id="tipo-${escapeHtml(tipo)}" value="${escapeHtml(tipo)}" class="filter-checkbox">
                <label for="tipo-${escapeHtml(tipo)}">${escapeHtml(tipo)}</label>
            `;
            tipoFilters.appendChild(item);
        });
    }

    // Generar filtros de color
    const colorFilters = document.getElementById('colorFilters');
    if (colorFilters && opciones.colores && opciones.colores.length > 0) {
        colorFilters.innerHTML = '';
        opciones.colores.forEach(color => {
            const safeId = color.replace(/\s/g, '_').replace(/[^a-zA-Z0-9_-]/g, '');
            const item = document.createElement('div');
            item.className = 'filter-checkbox-item';
            item.innerHTML = `
                <input type="checkbox" id="color-${safeId}" value="${escapeHtml(color)}" class="filter-checkbox">
                <label for="color-${safeId}">${escapeHtml(color)}</label>
            `;
            colorFilters.appendChild(item);
        });
    }

    // Generar filtros de marca
    const marcaFilters = document.getElementById('marcaFilters');
    if (marcaFilters) {
        marcaFilters.innerHTML = '';
        if (marcasOrdenadas && marcasOrdenadas.length > 0) {
            marcasOrdenadas.forEach(marca => {
                const safeId = marca.replace(/\s/g, '_').replace(/[^a-zA-Z0-9_-]/g, '');
                const item = document.createElement('div');
                item.className = 'filter-checkbox-item';
                item.innerHTML = `
                    <input type="checkbox" id="marca-${safeId}" value="${escapeHtml(marca)}" class="filter-checkbox">
                    <label for="marca-${safeId}">${escapeHtml(marca)}</label>
                `;
                marcaFilters.appendChild(item);
            });
        } else {
            marcaFilters.innerHTML = '<p style="font-size:0.85rem;color:#666;">Sin marcas disponibles</p>';
        }
    }
}

function leerFiltrosDesdeURL() {
    var params = new URLSearchParams(window.location.search);

    function valoresMulti(nombre) {
        var todos = params.getAll(nombre);
        if (todos.length > 1) return todos;
        var uno = params.get(nombre);
        if (!uno) return [];
        return uno.split(',').map(function(v) { return v.trim(); }).filter(Boolean);
    }

    var marcas = valoresMulti('marcas');
    var marcaPill = (params.get('marca') || '').trim();
    if (marcaPill && marcas.indexOf(marcaPill) === -1) {
        marcas.push(marcaPill);
    }

    return {
        tallas: valoresMulti('talla'),
        tipos: valoresMulti('tipo'),
        colores: valoresMulti('color'),
        marcas: marcas,
        ordenarPor: params.get('orden') || '',
        busqueda: params.get('q') || ''
    };
}

function marcaCoincideFiltro(a, b) {
    return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function restaurarFiltrosDesdeURL() {
    var f = leerFiltrosDesdeURL();

    document.querySelectorAll('#tallaFilters .filter-checkbox').forEach(function(cb) {
        cb.checked = f.tallas.indexOf(cb.value) !== -1;
    });
    document.querySelectorAll('#tipoFilters .filter-checkbox').forEach(function(cb) {
        cb.checked = f.tipos.indexOf(cb.value) !== -1;
    });
    var colorFiltersEl = document.getElementById('colorFilters');
    if (colorFiltersEl) {
        colorFiltersEl.querySelectorAll('.filter-checkbox').forEach(function(cb) {
            cb.checked = f.colores.indexOf(cb.value) !== -1;
        });
    }
    var marcaFiltersEl = document.getElementById('marcaFilters');
    if (marcaFiltersEl) {
        marcaFiltersEl.querySelectorAll('.filter-checkbox').forEach(function(cb) {
            cb.checked = f.marcas.some(function(m) { return marcaCoincideFiltro(m, cb.value); });
        });
    }

    var sortBy = document.getElementById('sortBy');
    if (sortBy) sortBy.value = f.ordenarPor;

    var searchMobile = document.getElementById('productSearchInput');
    var searchDesktop = document.getElementById('productSearchInputDesktop');
    if (searchMobile) searchMobile.value = f.busqueda;
    if (searchDesktop) searchDesktop.value = f.busqueda;
}

function sincronizarFiltrosConURL() {
    var filtros = obtenerFiltrosActivos();
    var searchEl = document.getElementById('productSearchInput');
    var busqueda = searchEl && searchEl.value.trim() ? searchEl.value.trim() : '';
    var params = new URLSearchParams(window.location.search);

    ['talla', 'tipo', 'color', 'marcas', 'marca', 'orden', 'q'].forEach(function(k) { params.delete(k); });
    filtros.tallas.forEach(function(v) { params.append('talla', v); });
    filtros.tipos.forEach(function(v) { params.append('tipo', v); });
    filtros.colores.forEach(function(v) { params.append('color', v); });
    filtros.marcas.forEach(function(v) { params.append('marcas', v); });
    if (filtros.ordenarPor) params.set('orden', filtros.ordenarPor);
    if (busqueda) params.set('q', busqueda);

    var qs = params.toString();
    history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
}

function limpiarFiltrosEnURL() {
    var params = new URLSearchParams(window.location.search);
    ['talla', 'tipo', 'color', 'marcas', 'marca', 'orden', 'q'].forEach(function(k) { params.delete(k); });
    var qs = params.toString();
    history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
}

function construirQueryRetornoProductos() {
    var qs = window.location.search.replace(/^\?/, '');
    if (esPaginaOfertasSemanales()) {
        return encodeURIComponent('ofertas-semanales.html' + (qs ? '?' + qs : ''));
    }
    return qs ? encodeURIComponent(qs) : '';
}

function construirUrlDetalleProducto(producto, opciones) {
    var opts = opciones || {};
    var url = 'producto.html?id=' + encodeURIComponent(producto.id);
    var cat = producto.categoria || 'Hombre';
    url += '&categoria=' + encodeURIComponent(cat);
    if (esModoMayoreo()) url += '&mayoreo=1';
    if (esModoMayoreo50()) url += '&mayoreo50=1';
    if (esModoNuevoStock()) url += '&nuevoStock=1';
    if (opts.desdeOfertasSemanales || esModoOfertasSemanal()) url += '&ofertas=1';
    var coleccion = obtenerColeccionDeURL();
    if (coleccion) url += '&coleccion=' + encodeURIComponent(coleccion);
    var retorno = opts.desdeOfertasSemanales
        ? encodeURIComponent('ofertas-semanales.html')
        : construirQueryRetornoProductos();
    if (retorno) url += '&retorno=' + retorno;
    return url;
}

function construirUrlDetalleProductoOfertaSemanal(producto) {
    return construirUrlDetalleProducto(producto, { desdeOfertasSemanales: true });
}

function esRetornoOfertasSemanales(params) {
    if (!params) return false;
    if (esModoOfertasSemanal()) return true;
    var retorno = params.get('retorno');
    if (!retorno) return false;
    try {
        return /ofertas-semanales\.html/i.test(decodeURIComponent(retorno));
    } catch (err) {
        return false;
    }
}

function etiquetaVolverDesdeDetalle(params) {
    if (esRetornoOfertasSemanales(params)) return '← Volver a Ofertas';
    if (esModoMayoreo50()) return '← Volver a Mayoreo +50';
    if (esModoMayoreo()) return '← Volver a Mayoreo +20';
    if (esModoNuevoStock()) return '← Volver a Nuevo stock';
    if (esModoColeccion() && typeof obtenerColeccionDeURL === 'function') {
        var col = obtenerColeccionDeURL();
        if (col) return '← Volver a ' + col;
    }
    return '← Volver a productos';
}

function construirUrlVolverProductos(params) {
    var retorno = params.get('retorno');
    if (retorno) {
        try {
            var destino = decodeURIComponent(retorno);
            if (/\.html/i.test(destino)) return destino;
            return 'productos.html?' + destino;
        } catch (err) {
            console.warn('No se pudo leer retorno de filtros:', err);
        }
    }
    if (esModoMayoreo()) return 'productos.html?mayoreo=1';
    if (esModoMayoreo50()) return 'productos.html?mayoreo50=1';
    if (esModoNuevoStock()) return 'productos.html?nuevoStock=1';
    if (esModoOfertasSemanal()) {
        if (esPaginaOfertasSemanales()) {
            var qsVolver = window.location.search.replace(/^\?/, '');
            return 'ofertas-semanales.html' + (qsVolver ? '?' + qsVolver : '');
        }
        return 'ofertas-semanales.html';
    }
    var coleccion = obtenerColeccionDeURL();
    if (coleccion) return 'productos.html?coleccion=' + encodeURIComponent(coleccion);
    var categoria = params.get('categoria') || 'Hombre';
    return 'productos.html?categoria=' + encodeURIComponent(categoria);
}

window.construirUrlDetalleProducto = construirUrlDetalleProducto;
window.construirUrlDetalleProductoOfertaSemanal = construirUrlDetalleProductoOfertaSemanal;
window.construirUrlVolverProductos = construirUrlVolverProductos;
window.etiquetaVolverDesdeDetalle = etiquetaVolverDesdeDetalle;

// Función para obtener filtros activos
function obtenerFiltrosActivos() {
    var desdeUrl = leerFiltrosDesdeURL();
    const tallasSeleccionadas = Array.from(document.querySelectorAll('#tallaFilters .filter-checkbox:checked')).map(cb => cb.value);
    const tiposSeleccionados = Array.from(document.querySelectorAll('#tipoFilters .filter-checkbox:checked')).map(cb => cb.value);
    const colorFiltersEl = document.getElementById('colorFilters');
    const coloresSeleccionados = colorFiltersEl
        ? Array.from(colorFiltersEl.querySelectorAll('.filter-checkbox:checked')).map(cb => cb.value)
        : [];
    const marcaFiltersEl = document.getElementById('marcaFilters');
    const marcasSeleccionadas = marcaFiltersEl
        ? Array.from(marcaFiltersEl.querySelectorAll('.filter-checkbox:checked')).map(cb => cb.value)
        : [];
    const sortByEl = document.getElementById('sortBy');
    const ordenarPor = sortByEl && sortByEl.value ? sortByEl.value : (desdeUrl.ordenarPor || '');

    return {
        tallas: tallasSeleccionadas.length ? tallasSeleccionadas : (desdeUrl.tallas || []),
        tipos: tiposSeleccionados.length ? tiposSeleccionados : (desdeUrl.tipos || []),
        colores: coloresSeleccionados.length ? coloresSeleccionados : (desdeUrl.colores || []),
        marcas: marcasSeleccionadas.length ? marcasSeleccionadas : (desdeUrl.marcas || []),
        ordenarPor: ordenarPor
    };
}

function tiposParaMenuMovil(categoria) {
    var cat = categoria === 'Mujer' ? 'Mujer' : 'Hombre';
    var base = obtenerCatalogoCompletoPorCategoria(cat).filter(function(p) {
        if ((Number(p.stock) || 0) <= 0) return false;
        return p.categoria === cat || p.categoria === 'Unisex';
    });
    var desdeProductos = opcionesDesdeListaProductos(base);
    var sheet = typeof window.opcionesInventarioSheet !== 'undefined' ? window.opcionesInventarioSheet[cat] : null;
    var tipos = sheet
        ? filtrarTiposOpcionesPorCategoria(
            ordenarAlfabetico(fusionarValoresFiltro(sheet.tipos, desdeProductos.tipos)),
            cat
        )
        : filtrarTiposOpcionesPorCategoria(ordenarAlfabetico(desdeProductos.tipos), cat);
    return tipos.filter(function(tipo) {
        return base.some(function(p) {
            var t = p.tipo || obtenerTipoProductoFallback(p.nombre);
            return tipoCoincideFiltro(t, tipo);
        });
    });
}

if (typeof window !== 'undefined') {
    window.obebeTiposParaMenuMovil = tiposParaMenuMovil;
}

// Función para aplicar filtros y ordenamiento
function aplicarFiltrosYOrdenar(productos) {
    const filtros = obtenerFiltrosActivos();
    let productosFiltrados = [...productos];

    if (debeMostrarFiltroGenero() && tieneCategoriaEnURL()) {
        var catUrl = obtenerCategoriaDeURL();
        productosFiltrados = productosFiltrados.filter(function(p) {
            return p.categoria === catUrl || p.categoria === 'Unisex';
        });
    }

    // Filtrar por talla (usa tallaBase directamente del producto)
    if (filtros.tallas.length > 0) {
        productosFiltrados = productosFiltrados.filter(producto => {
            const tallaBase = producto.tallaBase || obtenerTallaBaseFallback(producto.talla);
            return filtros.tallas.includes(tallaBase);
        });
    }

    // Filtrar por tipo (usa tipo directamente del producto)
    if (filtros.tipos.length > 0) {
        productosFiltrados = productosFiltrados.filter(function(producto) {
            var tipo = producto.tipo || obtenerTipoProductoFallback(producto.nombre);
            return filtros.tipos.some(function(t) { return tipoCoincideFiltro(tipo, t); });
        });
    }

    // Filtrar por color
    if (filtros.colores && filtros.colores.length > 0) {
        productosFiltrados = productosFiltrados.filter(producto => producto.color && filtros.colores.includes(producto.color));
    }

    // Filtrar por marca (incluye la marca de la URL aunque no tenga checkbox, p. ej. marcas sin stock)
    var marcasEfectivas = (filtros.marcas || []).slice();
    (leerFiltrosDesdeURL().marcas || []).forEach(function(m) {
        if (!marcasEfectivas.some(function(x) { return marcaCoincideFiltro(x, m); })) {
            marcasEfectivas.push(m);
        }
    });
    if (marcasEfectivas.length > 0) {
        productosFiltrados = productosFiltrados.filter(function(producto) {
            return producto.marca && marcasEfectivas.some(function(m) { return marcaCoincideFiltro(m, producto.marca); });
        });
    }

    // Ordenar: primero con stock al inicio, agotados (stock 0) al final; dentro de cada grupo por precio si aplica
    productosFiltrados.sort((a, b) => {
        const aAgotado = a.stock === 0 ? 1 : 0;
        const bAgotado = b.stock === 0 ? 1 : 0;
        if (aAgotado !== bAgotado) return aAgotado - bAgotado;
        if (filtros.ordenarPor === 'price-desc') return precioVigenteProducto(b) - precioVigenteProducto(a);
        if (filtros.ordenarPor === 'price-asc') return precioVigenteProducto(a) - precioVigenteProducto(b);
        return Number(b.id) - Number(a.id);
    });

    if (esModoOfertasSemanal() && !filtros.ordenarPor) {
        productosFiltrados = ordenarListaOfertasSemanalesIntercalado(productosFiltrados);
    }

    return productosFiltrados;
}

function obtenerTerminoBusqueda() {
    var mobile = document.getElementById('productSearchInput');
    var desktop = document.getElementById('productSearchInputDesktop');
    var valor = (mobile && mobile.value.trim()) || (desktop && desktop.value.trim()) || '';
    if (!valor) {
        var params = new URLSearchParams(window.location.search);
        valor = (params.get('q') || '').trim();
    }
    return valor.toLowerCase();
}

function aplicarBusquedaNombre(productosFiltrados) {
    var term = obtenerTerminoBusqueda();
    if (!term) return productosFiltrados;
    var termTrim = term.trim();
    var soloRef = /^\d+$/.test(termTrim);
    return productosFiltrados.filter(function(p) {
        if (soloRef) return String(p.id) === termTrim;
        if (p.nombre && p.nombre.toLowerCase().includes(term)) return true;
        if (/^\d+$/.test(termTrim) && String(p.id).indexOf(termTrim) !== -1) return true;
        return false;
    });
}

function textoContadorArticulos(cantidad) {
    var n = Number(cantidad) || 0;
    return n === 1 ? '1 artículo' : n + ' artículos';
}

/** Piezas totales (suma de stock), no fichas únicas. */
function totalPiezasArticulos(lista) {
    return (lista || []).reduce(function(suma, p) {
        var n = Number(p && p.stock);
        if (!isFinite(n) || n < 0) n = 0;
        return suma + n;
    }, 0);
}

function escaparHtmlTitulo(texto) {
    return String(texto || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function ajustarTamanoTituloPagina(pageTitle) {
    if (!pageTitle || !pageTitle.classList.contains('page-title-auto-fit')) return;
    pageTitle.style.fontSize = '';
    pageTitle.style.whiteSpace = 'nowrap';
    var esMovil = window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
    var maxPx = esMovil ? 32 : 40;
    var minPx = esMovil ? 11 : 14;
    var size = maxPx;
    pageTitle.style.fontSize = size + 'px';

    while (size > minPx && pageTitle.scrollWidth > pageTitle.clientWidth + 1) {
        size -= 1;
        pageTitle.style.fontSize = size + 'px';
    }

    if (pageTitle.scrollWidth > pageTitle.clientWidth + 1) {
        pageTitle.style.whiteSpace = 'normal';
        size = maxPx;
        pageTitle.style.fontSize = size + 'px';
        var lineHeight = parseFloat(window.getComputedStyle(pageTitle).lineHeight) || (size * 1.15);
        while (size > minPx && pageTitle.scrollHeight > lineHeight * 2 + 2) {
            size -= 1;
            pageTitle.style.fontSize = size + 'px';
            lineHeight = parseFloat(window.getComputedStyle(pageTitle).lineHeight) || (size * 1.15);
        }
    }
}

function actualizarContadorArticulos(cantidad) {
    var el = document.getElementById('pageProductCount');
    if (!el) return;
    if (cantidad === 0 && etiquetaComingSoonVacio()) {
        el.textContent = '';
        return;
    }
    el.textContent = textoContadorArticulos(cantidad);
}

// Aplicar búsqueda por nombre (si hay input de búsqueda) y renderizar
function aplicarBusquedaYRenderizar(productosFiltrados) {
    var visibles = aplicarBusquedaNombre(productosFiltrados);
    actualizarContadorArticulos(totalPiezasArticulos(visibles));
    renderizarProductos(visibles);
    actualizarFiltroGeneroNuevoStockUI();
}

// ========== FUNCIONALIDAD DEL CARRITO ==========

// Obtener carrito del localStorage
function escapeHtml(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function srcImagenSegura(src) {
    var s = String(src || '').trim();
    if (!s || /[\s"'<>]/.test(s) || /^(javascript|data):/i.test(s)) return '';
    if (/^https?:\/\//i.test(s) || s.charAt(0) === '/') return s;
    // Rutas relativas (hombre/291.webp) con o sin ?v=
    if (/^[a-z0-9_./-]+(\?[a-z0-9_=&%-]*)?$/i.test(s)) return s;
    return '';
}

/** Misma cadena de extensiones que el catálogo (avif/webp/jpeg) para carrito y miniaturas. */
function cargarImagenConCandidatos(img, fuente, opciones) {
    if (!img) return;
    opciones = opciones || {};
    var fuenteLimpia = String(fuente || '').trim();
    var id = String(opciones.productId != null ? opciones.productId : '').trim();
    if (!/^\d+$/.test(id)) {
        var m = fuenteLimpia.match(/(\d+)(?:\.\d+)?\.(?:webp|jpe?g|png|gif|avif)(?:\?|$)/i);
        if (m) id = m[1];
    }
    var contenedor = {
        dataset: {
            productId: /^\d+$/.test(id) ? id : '',
            productCategoria: opciones.categoria || 'Hombre',
            alt: opciones.alt || ''
        }
    };
    var candidatos = candidatosImagenProducto(contenedor, fuenteLimpia, 1);
    if (!candidatos.length && /^\d+$/.test(id)) {
        var carpeta = (opciones.categoria === 'Mujer') ? 'mujer' : 'hombre';
        candidatos = candidatosImagen(carpeta + '/' + id + '.webp');
    }
    if (!candidatos.length) {
        if (typeof opciones.onFail === 'function') opciones.onFail();
        return;
    }
    var i = 0;
    var probe = new Image();
    var timer = null;
    var vivo = true;
    function cleanup() {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        probe.onload = null;
        probe.onerror = null;
    }
    function fallar() {
        if (!vivo) return;
        vivo = false;
        cleanup();
        if (typeof opciones.onFail === 'function') opciones.onFail();
    }
    function aplicar(url) {
        if (!vivo) return;
        vivo = false;
        cleanup();
        img.onerror = function () {
            if (typeof opciones.onFail === 'function') opciones.onFail();
        };
        img.src = url;
    }
    function next() {
        if (!vivo) return;
        cleanup();
        if (i >= candidatos.length) {
            fallar();
            return;
        }
        var url = candidatos[i++];
        timer = setTimeout(function () { next(); }, 700);
        probe.onload = function () {
            if (probe.naturalWidth > 0) aplicar(url);
            else next();
        };
        probe.onerror = next;
        probe.src = url;
    }
    next();
}

function obtenerCarrito() {
    try {
        const carrito = JSON.parse(localStorage.getItem('carrito') || '[]');
        return Array.isArray(carrito) ? carrito : [];
    } catch (e) {
        return [];
    }
}

// Guardar carrito en localStorage
function guardarCarrito(carrito) {
    localStorage.setItem('carrito', JSON.stringify(carrito));
}

function inventarioFilaIdDe(obj) {
    var n = parseInt(obj && (obj.inventarioFilaId || obj.inventario_fila_id), 10);
    return n > 0 ? n : 0;
}

// Preferir inventario_filas.id; si falta, id de imagen + talla + color.
function mismoProductoEnCarrito(item, producto) {
    var idFilaItem = inventarioFilaIdDe(item);
    var idFilaProd = inventarioFilaIdDe(producto);
    if (idFilaItem && idFilaProd) return idFilaItem === idFilaProd;
    return Number(item.id) === Number(producto.id) &&
        String(item.talla) === String(producto.talla) &&
        (item.color || '') === (producto.color || '');
}

// Agregar producto al carrito (opciones: { button: elemento } para mostrar palomita en el botón)
// Identidad estable: inventarioFilaId (inventario_filas.id). Fallback: id imagen + talla + color.
// Respeta el stock: no permite agregar más unidades de las disponibles
function agregarAlCarrito(producto, opciones) {
    const stockNum = Number(producto.stock);
    const stockDisponible = (typeof producto.stock === 'number' && !isNaN(stockNum)) ? stockNum : Infinity;
    if (stockDisponible <= 0) return;

    const filaId = inventarioFilaIdDe(producto);
    if (!filaId && typeof console !== 'undefined') {
        console.warn('[carrito] Producto sin inventarioFilaId; se usará fallback id+talla+color.', producto && producto.nombre);
    }

    var carrito = obtenerCarrito();
    const colorProducto = producto.color || '';

    const cantidadEnCarrito = carrito.reduce(function (sum, item) {
        return mismoProductoEnCarrito(item, producto) ? sum + (item.cantidad || 0) : sum;
    }, 0);

    if (cantidadEnCarrito >= stockDisponible) {
        if (typeof mostrarNotificacion === 'function') {
            mostrarNotificacion('No hay más stock disponible (máx. ' + stockDisponible + ')');
        }
        return;
    }

    const itemExistente = carrito.find(function (item) { return mismoProductoEnCarrito(item, producto); });
    
    if (itemExistente) {
        itemExistente.cantidad += 1;
        if (filaId) itemExistente.inventarioFilaId = filaId;
    } else {
        carrito.push({
            id: producto.id,
            inventarioFilaId: filaId || undefined,
            nombre: producto.nombre,
            precio: Number(producto.precio) || 0,
            precioMenudeo: producto.precio,
            precioMayoreo: Number(producto.precioMayoreo) || 0,
            precioMayoreo50: Number(producto.precioMayoreo50) || 0,
            mayoreo: !!producto.mayoreo,
            esOfertaSemanal: esProductoOfertaSemanal(producto),
            ofertaSemanal: !!producto.ofertaSemanal,
            precioOfertaSemanal: Number(producto.precioOfertaSemanal) || 0,
            esMayoreo: !!producto.mayoreo,
            talla: producto.talla,
            color: colorProducto,
            marca: producto.marca || '',
            imagen1: producto.imagen1,
            cantidad: 1,
            categoria: producto.categoria || 'Hombre'
        });
    }

    var carritoConPrecio = aplicarPreciosPorPiezas(carrito);
    guardarCarrito(carritoConPrecio);
    actualizarBadgeCarrito();
    renderizarCarrito();
    var cartModal = document.getElementById('cartModal');
    if (cartModal) cartModal.classList.add('active');
    var btn = opciones && opciones.button;
    if (btn) {
        var textoOriginal = btn.textContent;
        btn.textContent = '\u2713 Agregado';
        btn.disabled = true;
        btn.classList.add('add-to-cart-added');
        setTimeout(function() {
            btn.textContent = textoOriginal;
            btn.disabled = false;
            btn.classList.remove('add-to-cart-added');
        }, 3500);
    }
}

// Eliminar producto del carrito (identificado por id + talla + color)
function eliminarDelCarrito(id, talla, color) {
    const carrito = obtenerCarrito();
    const idNum = Number(id);
    const tallaStr = talla !== undefined && talla !== null ? String(talla) : '';
    const colorStr = color !== undefined && color !== null ? String(color) : '';
    const nuevoCarrito = carrito.filter(item =>
        !(Number(item.id) === idNum && String(item.talla) === tallaStr && (item.color || '') === colorStr)
    );
    guardarCarrito(nuevoCarrito);
    actualizarBadgeCarrito();
    renderizarCarrito();
}

// Vaciar todo el carrito
function vaciarCarrito() {
    guardarCarrito([]);
    actualizarBadgeCarrito();
    renderizarCarrito();
    const cartModal = document.getElementById('cartModal');
    if (cartModal) cartModal.classList.remove('active');
}

// Actualizar badge del carrito
function actualizarBadgeCarrito() {
    const carrito = obtenerCarrito();
    const totalItems = carrito.reduce((sum, item) => sum + item.cantidad, 0);
    const badge = document.getElementById('cartBadge');
    if (badge) {
        badge.textContent = totalItems;
        badge.style.display = totalItems > 0 ? 'flex' : 'none';
    }
}

// Renderizar carrito
function renderizarCarrito() {
    sincronizarCarritoConCatalogo();
    const cartItems = document.getElementById('cartItems');
    const cartTotal = document.getElementById('cartTotal');
    if (!cartItems || !cartTotal) return;

    const carrito = obtenerCarrito();
    
    if (carrito.length === 0) {
        cartItems.innerHTML = '<p style="text-align: center; color: #666; padding: 2rem;">Tu carrito está vacío</p>';
        cartTotal.textContent = 'Total: $0.00';
        return;
    }

    cartItems.innerHTML = '';
    let total = 0;

    carrito.forEach(item => {
        const itemDiv = document.createElement('div');
        itemDiv.className = 'cart-item';

        const fuenteImg = String(item.imagen1 || '').trim();
        const puedeIntentarImg = esRutaImagen(fuenteImg) || /^\d+$/.test(String(item.id || '').trim());
        const imagenHTML = puedeIntentarImg
            ? `<img alt="${escapeHtml(item.nombre)}" class="cart-item-image" loading="lazy" data-cart-img="1">`
            : `<div class="cart-item-image" style="display: flex; align-items: center; justify-content: center; font-size: 2rem;">🛍️</div>`;

        const subtotal = item.precio * item.cantidad;
        total += subtotal;
        const colorItem = item.color || '';

        itemDiv.innerHTML = `
            ${imagenHTML}
            <div class="cart-item-info">
                <div class="cart-item-name">${escapeHtml(item.nombre)}</div>
                <div class="cart-item-details">Talla: ${escapeHtml(item.talla)}${colorItem ? ' | Color: ' + escapeHtml(colorItem) : ''} | Cantidad: ${escapeHtml(item.cantidad)}</div>
                <div class="cart-item-price">$${formatearPrecio(subtotal)}</div>
            </div>
            <button class="remove-item-btn" data-cart-remove data-id="${escapeHtml(item.id)}" data-talla="${escapeHtml(item.talla)}" data-color="${escapeHtml(colorItem)}" aria-label="Eliminar">×</button>
        `;

        const imgCart = itemDiv.querySelector('img[data-cart-img]');
        if (imgCart) {
            cargarImagenConCandidatos(imgCart, fuenteImg, {
                productId: item.id,
                categoria: item.categoria || 'Hombre',
                alt: item.nombre,
                onFail: function () {
                    var ph = document.createElement('div');
                    ph.className = 'cart-item-image';
                    ph.style.cssText = 'display: flex; align-items: center; justify-content: center; font-size: 2rem;';
                    ph.textContent = '\uD83D\uDECD\uFE0F';
                    if (imgCart.parentNode) imgCart.parentNode.replaceChild(ph, imgCart);
                }
            });
        }

        cartItems.appendChild(itemDiv);
    });

    cartTotal.textContent = `Total: $${formatearPrecio(total)}`;
}

// Mostrar notificación
function mostrarNotificacion(mensaje) {
    const notificacion = document.createElement('div');
    notificacion.style.cssText = `
        position: fixed;
        top: 150px;
        right: 20px;
        background: var(--primary-color);
        color: white;
        padding: 1rem 1.5rem;
        border-radius: 5px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        z-index: 3000;
        animation: slideIn 0.3s ease;
    `;
    notificacion.textContent = mensaje;
    document.body.appendChild(notificacion);

    setTimeout(() => {
        notificacion.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notificacion.remove(), 300);
    }, 2000);
}

// Obtener URL base del sitio (para enlaces en WhatsApp)
function getBaseUrl() {
    var host = (window.location.hostname || '').toLowerCase();
    if (host === 'obebe.store' || host === 'www.obebe.store') {
        return 'https://obebe.store/';
    }
    // En local o file://, WhatsApp debe abrir links públicos del sitio en producción.
    if (window.location.protocol === 'file:' || host === 'localhost' || host === '127.0.0.1' || !host) {
        return 'https://obebe.store/';
    }
    var origin = window.location.origin;
    var path = window.location.pathname;
    var lastSlash = path.lastIndexOf('/');
    var basePath = lastSlash >= 0 ? path.substring(0, lastSlash + 1) : '/';
    return origin + basePath;
}

function obtenerCatalogoPorCategoria(categoria) {
    if (categoria === 'Mujer') {
        return typeof productosMujer !== 'undefined' && Array.isArray(productosMujer) ? productosMujer : [];
    }
    if (typeof productos !== 'undefined' && Array.isArray(productos)) return productos;
    if (typeof productosHombre !== 'undefined' && Array.isArray(productosHombre)) return productosHombre;
    return [];
}

function catalogosTiendaTodos() {
    var out = [];
    if (typeof productosHombre !== 'undefined' && Array.isArray(productosHombre)) out = out.concat(productosHombre);
    if (typeof productosMujer !== 'undefined' && Array.isArray(productosMujer)) out = out.concat(productosMujer);
    if (typeof productos !== 'undefined' && Array.isArray(productos)) {
        productos.forEach(function(p) {
            if (out.indexOf(p) < 0) out.push(p);
        });
    }
    return out;
}

function resolverProductoCarrito(item) {
    if (!item) return null;
    var filaId = inventarioFilaIdDe(item);
    if (filaId) {
        var porId = catalogosTiendaTodos().find(function(p) {
            return inventarioFilaIdDe(p) === filaId;
        });
        if (porId) return porId;
        // Tenía id de inventario pero ya no existe en catálogo → inválido
        return null;
    }

    var categoria = item.categoria || 'Hombre';
    var catalogo = obtenerCatalogoPorCategoria(categoria);
    var tallaItem = String(item.talla || '');
    var colorItem = item.color || '';

    function coincideVariante(producto) {
        return Number(producto.id) === Number(item.id) &&
            String(producto.talla) === tallaItem &&
            (producto.color || '') === colorItem;
    }

    var producto = catalogo.find(coincideVariante);
    if (producto) return producto;

    if (item.imagen1) {
        producto = catalogo.find(function(p) {
            return p.imagen1 === item.imagen1 &&
                String(p.talla) === tallaItem &&
                (p.color || '') === colorItem;
        });
        if (producto) return producto;
    }

    producto = catalogo.find(function(p) { return Number(p.id) === Number(item.id); });
    return producto || null;
}

function varianteCoincideConItem(producto, item) {
    if (!producto || !item) return false;
    if (inventarioFilaIdDe(item) && inventarioFilaIdDe(producto)) {
        return inventarioFilaIdDe(item) === inventarioFilaIdDe(producto);
    }
    return String(producto.talla || '') === String(item.talla || '') &&
        (producto.color || '') === (item.color || '');
}

function normalizarItemCarrito(item) {
    var producto = resolverProductoCarrito(item);
    if (!producto) {
        // Línea con inventarioFilaId huérfano: quitar del carrito
        if (inventarioFilaIdDe(item)) return null;
        return item;
    }
    if (inventarioFilaIdDe(item) && !varianteCoincideConItem(producto, item)) {
        return null;
    }
    var stockDisp = Number(producto.stock);
    if (isNaN(stockDisp)) stockDisp = Infinity;
    var qty = item.cantidad || 1;
    if (stockDisp <= 0) return null;
    if (qty > stockDisp) qty = stockDisp;
    var filaId = inventarioFilaIdDe(producto) || inventarioFilaIdDe(item) || undefined;
    return {
        id: producto.id,
        inventarioFilaId: filaId,
        nombre: producto.nombre,
        precio: Number(producto.precio) || 0,
        precioMenudeo: producto.precio,
        precioMayoreo: Number(producto.precioMayoreo) || 0,
        precioMayoreo50: Number(producto.precioMayoreo50) || 0,
        mayoreo: !!producto.mayoreo,
        esOfertaSemanal: esProductoOfertaSemanal(producto),
        ofertaSemanal: !!producto.ofertaSemanal,
        precioOfertaSemanal: Number(producto.precioOfertaSemanal) || 0,
        esMayoreo: !!producto.mayoreo,
        talla: producto.talla,
        color: producto.color || '',
        marca: producto.marca || item.marca || '',
        imagen1: producto.imagen1 || item.imagen1,
        cantidad: qty,
        categoria: producto.categoria || item.categoria || 'Hombre'
    };
}

function sincronizarCarritoConCatalogo() {
    var carrito = obtenerCarrito();
    if (!carrito.length) return;
    var actualizado = aplicarPreciosPorPiezas(carrito.map(normalizarItemCarrito).filter(function(x) { return !!x; }));
    var cambio = actualizado.length !== carrito.length || actualizado.some(function(item, index) {
        return JSON.stringify(item) !== JSON.stringify(carrito[index]);
    });
    if (cambio) guardarCarrito(actualizado);
}

/** Payload listo para checkout / Edge Functions (Etapa D+). Solo ítems con id de inventario. */
function itemsCarritoParaCheckout() {
    sincronizarCarritoConCatalogo();
    return obtenerCarrito()
        .map(function(item) {
            return {
                inventarioFilaId: inventarioFilaIdDe(item),
                cantidad: item.cantidad || 1,
                id: item.id,
                nombre: item.nombre,
                talla: item.talla,
                color: item.color || '',
                marca: item.marca || '',
                categoria: item.categoria || 'Hombre'
            };
        })
        .filter(function(item) { return item.inventarioFilaId > 0 && item.cantidad > 0; });
}

window.itemsCarritoParaCheckout = itemsCarritoParaCheckout;

/** Ir a checkout.html (Etapa E: cotización Skydropx). */
function irACheckout() {
    sincronizarCarritoConCatalogo();
    var carrito = obtenerCarrito();
    if (!carrito.length) {
        mostrarNotificacion('Tu carrito está vacío');
        return;
    }
    var items = itemsCarritoParaCheckout();
    if (!items.length) {
        mostrarNotificacion('Vuelve a agregar los productos al carrito para poder cotizar envío');
        return;
    }
    window.location.href = 'checkout.html';
}
window.irACheckout = irACheckout;

// Enviar mensaje a WhatsApp (incluye link de cada producto)
function enviarMensajeWhatsApp() {
    sincronizarCarritoConCatalogo();
    const carrito = obtenerCarrito();
    if (carrito.length === 0) {
        mostrarNotificacion('Tu carrito está vacío');
        return;
    }

    const baseUrl = getBaseUrl();
    let mensaje = 'Hola! Me interesa comprar los siguientes productos (entrega en Querétaro):\n\n';
    let total = 0;

    carrito.forEach((item, index) => {
        const producto = resolverProductoCarrito(item) || camposPrecioItem(item);
        const piezasPedido = carrito.reduce(function (s, it) { return s + (it.cantidad || 0); }, 0);
        const precioUnitario = precioCobroProducto(producto, piezasPedido);
        const subtotal = precioUnitario * item.cantidad;
        total += subtotal;
        const rutaDetalle = 'producto.html?id=' + encodeURIComponent(producto.id) +
            '&categoria=' + encodeURIComponent(producto.categoria || item.categoria || 'Hombre');
        const linkProducto = baseUrl + rutaDetalle;
        mensaje += `${index + 1}. ${producto.nombre}\n`;
        if (producto.marca || item.marca) mensaje += `   Marca: ${producto.marca || item.marca}\n`;
        mensaje += `   Talla: ${producto.talla || item.talla}\n`;
        const color = producto.color || item.color;
        if (color) mensaje += `   Color: ${color}\n`;
        mensaje += `   Cantidad: ${item.cantidad}\n`;
        mensaje += `   Precio unitario: $${formatearPrecio(precioUnitario)}\n`;
        mensaje += `   Subtotal: $${formatearPrecio(subtotal)}\n`;
        mensaje += `   Link: ${linkProducto}\n\n`;
    });

    mensaje += `Total: $${formatearPrecio(total)}\n\n`;
    mensaje += 'Gracias!';

    const numeroWhatsApp = '524462207365';
    const url = `https://wa.me/${numeroWhatsApp}?text=${encodeURIComponent(mensaje)}`;
    window.open(url, '_blank');
}

// Función para renderizar productos
function marcaFiltroActiva() {
    var filtros = leerFiltrosDesdeURL();
    if (filtros.marcas && filtros.marcas.length === 1) return filtros.marcas[0];
    var pill = obtenerMarcaDeURL();
    return pill || '';
}

function etiquetaComingSoonVacio() {
    var marca = marcaFiltroActiva();
    if (marca) return marca;
    if (esModoColeccion() && obtenerProductosPorCategoria().length === 0) {
        return obtenerColeccionDeURL();
    }
    return '';
}

function htmlComingSoon(etiqueta) {
    var tagSeguro = String(etiqueta).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').toUpperCase();
    return ''
        + '<div class="coming-soon" role="status">'
        + '  <span class="coming-soon-tag">' + tagSeguro + '</span>'
        + '  <span class="coming-soon-title">COMING<span class="coming-soon-amp"> </span>SOON</span>'
        + '  <span class="coming-soon-sub">Nuevo drop en camino</span>'
        + '  <span class="coming-soon-bar"></span>'
        + '</div>';
}

function htmlEstadoVacio() {
    var etiqueta = etiquetaComingSoonVacio();
    if (etiqueta) return htmlComingSoon(etiqueta);
    return '<p style="padding: 2rem; color: #666; text-align: center; grid-column: 1 / -1;">No hay productos que coincidan con los filtros seleccionados.</p>';
}

// Crea el elemento de una tarjeta de producto (extraído para reutilizarlo en la paginación)
function crearTarjetaProducto(producto) {
        const card = document.createElement('div');
        card.className = 'product-card-full';
    card.setAttribute('data-product-id', producto.id);

    const imagen1 = typeof obtenerRutaImagenProducto === 'function'
        ? obtenerRutaImagenProducto(producto, 1)
        : (producto.imagen1 || '');
    const imagen2 = typeof obtenerRutaImagenProducto === 'function'
        ? obtenerRutaImagenProducto(producto, 2)
        : (producto.imagen2 || '');
    const agotado = producto.stock === 0;

    const detalleUrl = typeof construirUrlDetalleProducto === 'function'
        ? construirUrlDetalleProducto(producto)
        : 'producto.html?id=' + producto.id + (producto.categoria === 'Mujer' ? '&categoria=Mujer' : '');
    const linkProducto = document.createElement(agotado ? 'div' : 'a');
    linkProducto.className = 'product-image-link' + (agotado ? ' product-image-link-agotado' : '');
    if (!agotado) {
        linkProducto.href = detalleUrl;
        linkProducto.setAttribute('aria-label', 'Ver ' + producto.nombre);
    } else {
        linkProducto.setAttribute('aria-label', producto.nombre + ' (agotado)');
    }

    const imageWrap = document.createElement('div');
    imageWrap.className = 'product-image-wrap' + (agotado ? ' out-of-stock' : '');

        const imageContainer = document.createElement('div');
        imageContainer.className = 'product-image';
        imageContainer.dataset.alt = producto.nombre;
    imageContainer.dataset.productId = String(producto.id || '');
    imageContainer.dataset.productCategoria = producto.categoria || 'Hombre';
    var ruta1 = imagen1 || (typeof obtenerRutaImagenProducto === 'function'
        ? obtenerRutaImagenProducto(producto, 1)
        : '');
    var ruta2 = (imagen2 || '').trim();
    if (ruta1) {
        imageContainer.dataset.type = 'img';
        imageContainer.dataset.img1 = ruta1;
        if (ruta2 && ruta2 !== ruta1) imageContainer.dataset.img2 = ruta2;
        renderizarImagenProducto(imageContainer, ruta1);
    } else {
        mostrarPlaceholderImagenProducto(imageContainer, producto.nombre);
    }
    imageWrap.appendChild(imageContainer);

    if (agotado) {
        const overlay = document.createElement('div');
        overlay.className = 'product-out-of-stock-overlay';
        overlay.setAttribute('aria-hidden', 'true');
        overlay.innerHTML = '<span>AGOTADO</span>';
        imageWrap.appendChild(overlay);
    }

    adjuntarBadgeDescuentoEnImagen(imageWrap, producto);
    adjuntarRefEnImagen(imageWrap, producto);

    linkProducto.appendChild(imageWrap);

        const info = document.createElement('div');
        info.className = 'product-info';
    const colorLine = producto.color ? `<p class="product-color">Color: ${producto.color}</p>` : '';
    const btnTexto = agotado ? 'Agotado' : 'Agregar al Carrito';
    const btnClase = 'add-to-cart-btn' + (agotado ? ' agotado' : '');
        info.innerHTML = `
            <h3 class="product-name">${producto.nombre}</h3>
            <p class="product-size">Talla: ${producto.talla}</p>
        ${colorLine}
        ${htmlPrecioProducto(producto)}
        <button type="button" class="${btnClase}" data-product-id="${producto.id}" data-product-talla="${producto.talla}" data-product-color="${(producto.color || '').replace(/"/g, '&quot;')}" ${agotado ? ' disabled' : ''}>${btnTexto}</button>
        `;

        card.appendChild(linkProducto);
        card.appendChild(info);

        const addToCartBtn = info.querySelector('.add-to-cart-btn');
    if (addToCartBtn && !agotado) {
            addToCartBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                agregarAlCarrito(producto, { button: addToCartBtn });
            });
        }

    return card;
}

// ===== Paginación: renderizar de 50 en 50 =====
var PRODUCTOS_POR_BLOQUE = 50;
var _listaRenderizado = [];
var _renderizadosCount = 0;
var _observerCargarMas = null;
var _cargandoMas = false;

function contarTarjetasEnGrid() {
    var grid = document.getElementById('productsGrid');
    if (!grid) return 0;
    return grid.querySelectorAll('.product-card-full').length;
}

function sincronizarContadorRenderizado() {
    var enDom = contarTarjetasEnGrid();
    if (enDom > _renderizadosCount) {
        _renderizadosCount = Math.min(enDom, _listaRenderizado.length);
    }
}

function sentinelVisible() {
    var sentinel = document.getElementById('loadMoreSentinel');
    if (!sentinel) return false;
    var rect = sentinel.getBoundingClientRect();
    return rect.top <= window.innerHeight + 600;
}

function productosPendientesDeRenderizar() {
    sincronizarContadorRenderizado();
    return Math.max(0, _listaRenderizado.length - _renderizadosCount);
}

function actualizarControlesCargarMas() {
    var wrap = document.getElementById('loadMoreWrap');
    var quedan = productosPendientesDeRenderizar();
    if (wrap) {
        if (quedan > 0) {
            wrap.hidden = false;
            var btn = document.getElementById('loadMoreBtn');
            if (btn) btn.textContent = 'Ver más productos';
        } else {
            wrap.hidden = true;
        }
    }
    var sentinel = document.getElementById('loadMoreSentinel');
    if (!sentinel || !('IntersectionObserver' in window)) return;
    if (quedan > 0) {
        if (!_observerCargarMas) {
            _observerCargarMas = new IntersectionObserver(function(entries) {
                entries.forEach(function(entry) {
                    if (entry.isIntersecting) renderizarSiguienteBloque();
                });
            }, { rootMargin: '600px 0px' });
        }
        _observerCargarMas.observe(sentinel);
    } else if (_observerCargarMas) {
        _observerCargarMas.unobserve(sentinel);
    }
}

function renderizarSiguienteBloque() {
    if (_cargandoMas) return;
    sincronizarContadorRenderizado();
    if (_renderizadosCount >= _listaRenderizado.length) {
        actualizarControlesCargarMas();
        return;
    }

    const productsGrid = document.getElementById('productsGrid');
    if (!productsGrid) return;

    _cargandoMas = true;
    try {
        var fin = Math.min(_renderizadosCount + PRODUCTOS_POR_BLOQUE, _listaRenderizado.length);
        if (sentinelVisible()) {
            fin = _listaRenderizado.length;
        }
        var fragmento = document.createDocumentFragment();
        for (var i = _renderizadosCount; i < fin; i++) {
            fragmento.appendChild(crearTarjetaProducto(_listaRenderizado[i]));
        }
        productsGrid.appendChild(fragmento);
        _renderizadosCount = fin;
    } finally {
        _cargandoMas = false;
    }

    actualizarControlesCargarMas();

    if (productosPendientesDeRenderizar() > 0 && sentinelVisible()) {
        renderizarSiguienteBloque();
    }
}

function renderizarProductos(productosParaRenderizar) {
    const productsGrid = document.getElementById('productsGrid');
    if (!productsGrid) return;

    productsGrid.innerHTML = '';
    _listaRenderizado = productosParaRenderizar || [];
    _renderizadosCount = 0;

    if (_listaRenderizado.length === 0) {
        var vacioHtml = htmlEstadoVacio();
        productsGrid.innerHTML = vacioHtml;
        productsGrid.classList.toggle('products-grid-coming-soon', vacioHtml.indexOf('coming-soon') !== -1);
        actualizarControlesCargarMas();
        return;
    }

    productsGrid.classList.remove('products-grid-coming-soon');
    renderizarSiguienteBloque();
}

// Función principal para renderizar todos los productos
function renderizarTodosLosProductos() {
    const marca = obtenerMarcaDeURL();
    const pageTitle = document.getElementById('pageTitle');
    
    function actualizarTituloPagina() {
        if (!pageTitle) return;
        pageTitle.classList.remove('page-title-pending');
        pageTitle.removeAttribute('aria-hidden');
        var tituloBase = tituloAtletasSegunGenero(categoriaEfectivaParaTitulo());
        if (esModoColeccion()) {
            var colNombre = (obtenerColeccionDeURL() || '').trim();
            tituloBase = colNombre ? ('COLECCIÓN ' + colNombre.toUpperCase()) : 'COLECCIÓN';
        } else if (esModoMayoreo50()) tituloBase = 'MAYOREO +50';
        else if (esModoMayoreo()) tituloBase = 'MAYOREO +20';
        else if (esModoNuevoStock()) {
            tituloBase = 'NUEVO STOCK';
            if (window.fechaStockMasRecienteEtiqueta) {
                tituloBase += ' · ' + window.fechaStockMasRecienteEtiqueta.toUpperCase();
            }
        } else if (esModoOfertasSemanal()) {
            tituloBase = 'OFERTAS SEMANALES';
        }
        var filtrosUrl = leerFiltrosDesdeURL();
        var marcaTitulo = filtrosUrl.marcas.length === 1 ? filtrosUrl.marcas[0] : (marca || '');
        var sufijoTitulo = marcaTitulo;
        var titulo = sufijoTitulo ? (tituloBase + ' · ' + sufijoTitulo.toUpperCase()) : tituloBase;
        pageTitle.classList.remove(
            'page-title-gymshark', 'page-title-mujer', 'page-title-coleccion', 'page-title-ofertas',
            'page-title-atletas', 'page-title-auto-fit', 'page-title-marca'
        );
        pageTitle.style.fontSize = '';
        pageTitle.style.whiteSpace = '';

        if (esModoColeccion()) {
            pageTitle.textContent = tituloBase;
            pageTitle.classList.add('page-title-coleccion', 'page-title-atletas', 'page-title-auto-fit');
        } else {
            pageTitle.textContent = titulo;
            if (esModoOfertasSemanal()) {
                pageTitle.classList.add('page-title-ofertas', 'page-title-atletas');
            } else if (esModoNuevoStock() || esModoMayoreo50() || esModoMayoreo()) {
                pageTitle.classList.add('page-title-atletas', 'page-title-auto-fit');
            } else if (tituloBase === 'PARA NUESTROS ATLETAS') {
                pageTitle.classList.add('page-title-gymshark', 'page-title-atletas');
            } else if (tituloBase === 'PARA NUESTRAS ATLETAS') {
                pageTitle.classList.add('page-title-mujer', 'page-title-atletas');
            } else if (sufijoTitulo) {
                pageTitle.classList.add('page-title-atletas', 'page-title-auto-fit');
            }
        }

        requestAnimationFrame(function() { ajustarTamanoTituloPagina(pageTitle); });
        actualizarMayoreoPageSwitch();
    }
    obebeActualizarTituloPaginaFn = actualizarTituloPagina;
    actualizarTituloPagina();
    if (pageTitle && window.matchMedia) {
        var mq = window.matchMedia('(max-width: 768px)');
        if (mq.addEventListener) mq.addEventListener('change', actualizarTituloPagina);
        else if (mq.addListener) mq.addListener(actualizarTituloPagina);
        if (!pageTitle.dataset.tituloResizeBound) {
            pageTitle.dataset.tituloResizeBound = '1';
            var reprogramarTitulo = function() {
                requestAnimationFrame(function() { ajustarTamanoTituloPagina(pageTitle); });
            };
            window.addEventListener('resize', reprogramarTitulo);
        }
    }

    // Filtrar productos por categoría (Mujer usa archivo separado productos-mujer.js)
    const productosCategoria = obtenerProductosPorCategoria();

    // Generar filtros dinámicamente
    generarFiltros(productosCategoria);
    restaurarFiltrosDesdeURL();

    // Aplicar filtros y ordenamiento inicial
    const productosFiltrados = aplicarFiltrosYOrdenar(productosCategoria);
    aplicarBusquedaYRenderizar(productosFiltrados);
    actualizarFiltroGeneroNuevoStockUI();
    actualizarMayoreoPageSwitch();
}

// Función para inicializar eventos de filtros
function inicializarEventosFiltros() {
    var isMobileFilters = function() {
        return window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
    };

    // Orden y checkboxes no aplican hasta pulsar "Aplicar filtros" (desktop y móvil)
    const sortBy = document.getElementById('sortBy');
    if (sortBy) {
        sortBy.addEventListener('change', () => {
            // No re-renderizar aquí; solo al pulsar "Aplicar filtros"
        });
    }

    document.addEventListener('change', (e) => {
        if (!e.target.classList.contains('filter-checkbox')) return;
        // No re-renderizar aquí; solo al pulsar "Aplicar filtros"
    });

    function ejecutarLimpiarFiltros() {
        document.querySelectorAll('.filter-checkbox').forEach(cb => { cb.checked = false; });
        if (sortBy) sortBy.value = '';
        var searchMobile = document.getElementById('productSearchInput');
        var searchDesktop = document.getElementById('productSearchInputDesktop');
        if (searchMobile) searchMobile.value = '';
        if (searchDesktop) searchDesktop.value = '';
        limpiarFiltrosEnURL();
        const productosCategoria = obtenerProductosPorCategoria();
        aplicarBusquedaYRenderizar(productosCategoria);
    }

    const loadMoreBtn = document.getElementById('loadMoreBtn');
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', function(e) {
            e.preventDefault();
            renderizarSiguienteBloque();
        });
    }

    const clearFilters = document.getElementById('clearFilters');
    if (clearFilters) clearFilters.addEventListener('click', ejecutarLimpiarFiltros);

    const clearFiltersTop = document.getElementById('clearFiltersTop');
    if (clearFiltersTop) clearFiltersTop.addEventListener('click', ejecutarLimpiarFiltros);

    const applyFiltersBtn = document.getElementById('applyFiltersBtn');
    if (applyFiltersBtn) {
        applyFiltersBtn.addEventListener('click', () => {
            sincronizarFiltrosConURL();
            const productosCategoria = obtenerProductosPorCategoria();
            const productosFiltrados = aplicarFiltrosYOrdenar(productosCategoria);
            aplicarBusquedaYRenderizar(productosFiltrados);
            var wrapper = document.getElementById('filtersProductsWrapper');
            var toggleBtn = document.getElementById('filtersToggleBtn');
            if (wrapper) wrapper.classList.remove('filters-panel-open');
            if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
            document.body.classList.remove('filters-mobile-open');
        });
    }

    function onSearchInput() {
        sincronizarFiltrosConURL();
        const productosCategoria = obtenerProductosPorCategoria();
        const productosFiltrados = aplicarFiltrosYOrdenar(productosCategoria);
        aplicarBusquedaYRenderizar(productosFiltrados);
    }
    var buscarTimer = null;
    function programarBusqueda() {
        if (buscarTimer) clearTimeout(buscarTimer);
        buscarTimer = setTimeout(onSearchInput, 200);
    }
    var productSearchInput = document.getElementById('productSearchInput');
    if (productSearchInput) {
        productSearchInput.addEventListener('input', function() {
            var desktopInp = document.getElementById('productSearchInputDesktop');
            if (desktopInp) desktopInp.value = this.value;
            programarBusqueda();
        });
    }
    var productSearchInputDesktop = document.getElementById('productSearchInputDesktop');
    if (productSearchInputDesktop) {
        productSearchInputDesktop.addEventListener('input', function() {
            var mobileInp = document.getElementById('productSearchInput');
            if (mobileInp) mobileInp.value = this.value;
            programarBusqueda();
        });
    }
}

// Inicializar eventos del carrito
function inicializarCarrito() {
    const cartIconBtn = document.getElementById('cartIconBtn');
    const cartModal = document.getElementById('cartModal');
    const closeCartBtn = document.getElementById('closeCartBtn');
    const checkoutBtn = document.getElementById('checkoutBtn');
    const clearCartBtn = document.getElementById('clearCartBtn');

    if (cartIconBtn && cartModal) {
        cartIconBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            renderizarCarrito();
            cartModal.classList.add('active');
        });
    }

    if (closeCartBtn && cartModal) {
        closeCartBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            cartModal.classList.remove('active');
        });
    }

    if (cartModal) {
        function handleRemoveItem(e) {
            const removeBtn = e.target.closest('[data-cart-remove]');
            if (removeBtn) {
                e.preventDefault();
                e.stopPropagation();
                const id = parseInt(removeBtn.getAttribute('data-id'), 10);
                const talla = removeBtn.getAttribute('data-talla') || '';
                const color = removeBtn.getAttribute('data-color') || '';
                eliminarDelCarrito(id, talla, color);
                return;
            }
            if (e.target === cartModal) {
                cartModal.classList.remove('active');
            }
        }
        cartModal.addEventListener('click', handleRemoveItem);
        cartModal.addEventListener('touchend', handleRemoveItem, { passive: false });
    }

    if (clearCartBtn) {
        clearCartBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            vaciarCarrito();
        });
    }

    if (checkoutBtn) {
        checkoutBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (typeof irACheckout === 'function') irACheckout();
            else enviarMensajeWhatsApp();
        });
    }

    var cartWaBtn = document.getElementById('cartWhatsAppBtn');
    if (cartWaBtn && !cartWaBtn.dataset.waBound) {
        cartWaBtn.dataset.waBound = '1';
        cartWaBtn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            enviarMensajeWhatsApp();
        });
    }

    actualizarBadgeCarrito();
}

// En vista móvil: botón que muestra/oculta el panel de filtros
function inicializarFiltrosToggle() {
    const toggleBtn = document.getElementById('filtersToggleBtn');
    const wrapper = document.getElementById('filtersProductsWrapper');
    const sidebar = document.getElementById('filtersSidebar');

    if (!toggleBtn || !wrapper || !sidebar) return;
    if (toggleBtn.dataset.filtersInit === 'true') return;
    toggleBtn.dataset.filtersInit = 'true';

    function abrirFiltros() {
        wrapper.classList.add('filters-panel-open');
        toggleBtn.setAttribute('aria-expanded', 'true');
        document.body.classList.add('filters-mobile-open');
    }

    function cerrarFiltros() {
        wrapper.classList.remove('filters-panel-open');
        toggleBtn.setAttribute('aria-expanded', 'false');
        document.body.classList.remove('filters-mobile-open');
    }

    function toggleFiltros() {
        if (wrapper.classList.contains('filters-panel-open')) {
            cerrarFiltros();
        } else {
            abrirFiltros();
        }
    }

    toggleBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleFiltros();
    });

    var closeBtn = document.getElementById('filtersCloseBtn');
    if (closeBtn) {
        closeBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            cerrarFiltros();
        });
    }

    var backdrop = document.getElementById('filtersOverlayBackdrop');
    if (backdrop) {
        backdrop.addEventListener('click', cerrarFiltros);
    }

    // Evitar listener global de "click fuera": el botón Filtros está fuera del wrapper
    // y en móvil cerraba el panel al instante de abrirlo.
}

// Función para mostrar modal de restricción
function mostrarRestriccion() {
    const restrictionModal = document.getElementById('restrictionModal');
    if (restrictionModal) {
        restrictionModal.classList.add('active');
    }
}

// Al volver atrás (bfcache), restaurar filtros y refrescar imágenes
window.addEventListener('pageshow', (event) => {
    const grid = document.getElementById('productsGrid');
    if (!grid) return;

    if (event.persisted) {
        var refrescarDesdeCache = function() {
            var productosCategoria = obtenerProductosPorCategoria();
            generarFiltros(productosCategoria);
            restaurarFiltrosDesdeURL();
            var productosFiltrados = aplicarFiltrosYOrdenar(productosCategoria);
            aplicarBusquedaYRenderizar(productosFiltrados);
            actualizarFiltroGeneroNuevoStockUI();
        };
        if (typeof sincronizarStockDesdeSheets === 'function') {
            sincronizarStockDesdeSheets().then(refrescarDesdeCache);
            } else {
            refrescarDesdeCache();
        }
    }

    grid.querySelectorAll('.product-card-full .product-image').forEach(container => {
        const src = container.dataset.img1;
        if (src && container.dataset.type === 'img' && typeof renderizarImagenProducto === 'function') {
            renderizarImagenProducto(container, src);
        }
    });
});

document.addEventListener('obebe-scripts-ready', arrancarProductosPagina);

function arrancarProductosPagina() {
    if (window.__obebeProductosIniciado) return;

    var isProductsGridPageEarly = document.getElementById('productsGrid');
    if (isProductsGridPageEarly && !esPaginaOfertasSemanales()) {
        var paramsOfertas = new URLSearchParams(window.location.search);
        var flagOfertas = (paramsOfertas.get('ofertas') || '').trim().toLowerCase();
        if (flagOfertas === '1' || flagOfertas === 'si' || flagOfertas === 'true') {
            paramsOfertas.delete('ofertas');
            var qsRedirect = paramsOfertas.toString();
            window.location.replace('ofertas-semanales.html' + (qsRedirect ? '?' + qsRedirect : ''));
            return;
        }
    }

    window.__obebeProductosIniciado = true;
    preservarColeccionesCatalogo();

    if (typeof arrancarUiGlobalTienda === 'function') {
        arrancarUiGlobalTienda();
    }

    var isProductDetailPage = document.getElementById('productDetailContainer') && !document.getElementById('productsGrid');
    var isProductsGridPage = document.getElementById('productsGrid');

    const iniciarPagina = () => {
    if (isProductDetailPage) {
        inicializarCarrito();
        inicializarNavegacion();
            if (typeof iniciarDetalleProducto === 'function') iniciarDetalleProducto();
        } else if (isProductsGridPage) {
        renderizarTodosLosProductos();
            inicializarFiltroGeneroNuevoStock();
        inicializarHoverImagenes();
        inicializarEventosFiltros();
        inicializarFiltrosToggle();
            inicializarCarrito();
            inicializarNavegacion();
        } else {
            var isIndexPage = document.getElementById('inicio') || document.querySelector('section.hero');
            if (!isIndexPage) {
        inicializarCarrito();
        inicializarNavegacion();
    }
        }
    };

    iniciarPagina();

    var messages = document.querySelectorAll('.promo-message');
    var currentIndex = 0;
    function cambiarMensaje() {
        if (messages.length === 0) return;
        messages[currentIndex].classList.remove('active');
        messages[currentIndex].classList.add('exit');
        currentIndex = (currentIndex + 1) % messages.length;
        messages[currentIndex].classList.remove('exit');
        messages[currentIndex].classList.add('active');
        setTimeout(function() {
            var previousIndex = (currentIndex - 1 + messages.length) % messages.length;
            messages[previousIndex].classList.remove('exit');
        }, 600);
    }
    if (messages.length > 0) {
        setInterval(cambiarMensaje, 5000);
    }
}
