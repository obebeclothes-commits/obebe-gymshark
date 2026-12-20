// Página de detalle de producto (producto.html?id=X)
window.iniciarDetalleProducto = function() {
    const container = document.getElementById('productDetailContainer');
    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const id = params.get('id');
    const categoriaParam = params.get('categoria');

    // Páginas sin producto vendible: que Google no las trate como "soft 404"
    function marcarNoIndex() {
        var m = document.head.querySelector('meta[name="robots"]');
        if (!m) {
            m = document.createElement('meta');
            m.setAttribute('name', 'robots');
            document.head.appendChild(m);
        }
        m.setAttribute('content', 'noindex, follow');
    }

    if (!id) {
        marcarNoIndex();
        container.innerHTML = '<div class="product-detail-error"><p>No se especificó ningún producto.</p><p><a href="productos.html?categoria=Hombre">Ver todos los productos</a></p></div>';
        return;
    }

    // Si viene categoria=Mujer, buscar primero en mujer para que id 1 mujer no se confunda con id 1 hombre
    function mismoId(p) { return p && String(p.id) === String(id); }
    var producto = null;
    if (categoriaParam === 'Mujer') {
        if (typeof productosMujer !== 'undefined' && Array.isArray(productosMujer)) producto = productosMujer.find(mismoId);
        if (!producto && typeof productos !== 'undefined' && Array.isArray(productos)) producto = productos.find(mismoId);
    } else if (categoriaParam === 'Hombre') {
        if (typeof productos !== 'undefined' && Array.isArray(productos)) producto = productos.find(mismoId);
        if (!producto && typeof productosHombre !== 'undefined' && Array.isArray(productosHombre)) producto = productosHombre.find(mismoId);
    } else {
        if (typeof productos !== 'undefined' && Array.isArray(productos)) producto = productos.find(mismoId);
        if (!producto && typeof productosMujer !== 'undefined' && Array.isArray(productosMujer)) producto = productosMujer.find(mismoId);
    }
    if (!producto) {
        marcarNoIndex();
        container.innerHTML = '<div class="product-detail-error"><p>Producto no encontrado.</p><p><a href="productos.html?categoria=Hombre">Ver todos los productos</a></p></div>';
        return;
    }
    if (Number(producto.stock) <= 0) {
        marcarNoIndex();
        var catVolver = producto.categoria === 'Mujer' ? 'Mujer' : 'Hombre';
        container.innerHTML = '<div class="product-detail-error"><p>Este artículo no está disponible.</p><p><a href="productos.html?categoria=' + catVolver + '">Ver catálogo</a></p></div>';
        return;
    }

    const imagen1 = typeof obtenerRutaImagenProducto === 'function'
        ? obtenerRutaImagenProducto(producto, 1)
        : (producto.imagen1 || '').trim();
    const imagen2 = typeof obtenerRutaImagenProducto === 'function'
        ? obtenerRutaImagenProducto(producto, 2)
        : (producto.imagen2 || '').trim();
    var agotado = producto.stock === 0;
    var imageWrapClass = 'product-detail-image' + (agotado ? ' product-image-wrap out-of-stock' : '');
    var tieneImagenes = !!(imagen1 || imagen2);

    const backHref = typeof construirUrlVolverProductos === 'function'
        ? construirUrlVolverProductos(params)
        : 'productos.html?categoria=' + encodeURIComponent(producto.categoria || 'Hombre');
    var backLabel = typeof etiquetaVolverDesdeDetalle === 'function'
        ? etiquetaVolverDesdeDetalle(params)
        : '← Volver a productos';
    document.title = producto.nombre + ' - Obebe GymShark Collection';
    var descripcion = [producto.nombre, producto.talla ? ('Talla ' + producto.talla) : '', producto.color || '']
        .filter(Boolean).join(' · ');
    var canon = 'https://obebe.store/producto.html?id=' + encodeURIComponent(producto.id) +
        (producto.categoria === 'Mujer' ? '&categoria=Mujer' : '');
    function upsertMeta(attr, key, content) {
        var el = document.head.querySelector('meta[' + attr + '="' + key + '"]');
        if (!el) {
            el = document.createElement('meta');
            el.setAttribute(attr, key);
            document.head.appendChild(el);
        }
        el.setAttribute('content', content);
    }
    function upsertLink(rel, href) {
        var el = document.head.querySelector('link[rel="' + rel + '"]');
        if (!el) {
            el = document.createElement('link');
            el.rel = rel;
            document.head.appendChild(el);
        }
        el.href = href;
    }
    upsertMeta('name', 'description', descripcion);
    upsertLink('canonical', canon);
    upsertMeta('property', 'og:title', producto.nombre + ' - Obebe Clothes');
    upsertMeta('property', 'og:description', descripcion);
    upsertMeta('property', 'og:url', canon);
    upsertMeta('property', 'og:type', 'product');

    // Datos estructurados Product (Google los lee al renderizar la página)
    try {
        var precioLd = typeof precioVigenteProducto === 'function' ? precioVigenteProducto(producto) : producto.precio;
        var imgLd = typeof obtenerRutaImagenProducto === 'function'
            ? obtenerRutaImagenProducto(producto, 1)
            : (producto.imagen1 || '');
        imgLd = String(imgLd || '').trim().replace(/\?.*$/, '');
        var jsonLd = {
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: producto.nombre,
            description: descripcion,
            sku: String(producto.id),
            brand: { '@type': 'Brand', name: 'GymShark' },
            offers: {
                '@type': 'Offer',
                url: canon,
                priceCurrency: 'MXN',
                price: Number(precioLd || producto.precio || 0).toFixed(2),
                availability: 'https://schema.org/InStock',
                itemCondition: 'https://schema.org/NewCondition'
            }
        };
        if (producto.color) jsonLd.color = producto.color;
        if (imgLd) jsonLd.image = /^https?:/i.test(imgLd) ? imgLd : 'https://obebe.store/' + imgLd.replace(/^\//, '');
        var ldEl = document.getElementById('obebe-jsonld-producto');
        if (!ldEl) {
            ldEl = document.createElement('script');
            ldEl.type = 'application/ld+json';
            ldEl.id = 'obebe-jsonld-producto';
            document.head.appendChild(ldEl);
        }
        ldEl.textContent = JSON.stringify(jsonLd);
    } catch (e) { /* no bloquear la página por SEO */ }

    container.innerHTML = '';
    var backLink = document.createElement('a');
    backLink.href = backHref;
    backLink.className = 'back-link';
    backLink.textContent = backLabel;
    container.appendChild(backLink);

    var imagesBlock = document.createElement('div');
    imagesBlock.className = 'product-detail-images' + (tieneImagenes ? ' product-detail-show-full-image' : '');

    function crearBloqueImagen(ruta, opts) {
        opts = opts || {};
        var wrap = document.createElement('div');
        wrap.className = imageWrapClass;
        wrap.dataset.productId = String(producto.id || '');
        wrap.dataset.productCategoria = producto.categoria || 'Hombre';
        if (ruta && typeof renderizarImagenProducto === 'function') {
            wrap.dataset.type = 'img';
            wrap.dataset.alt = producto.nombre;
            wrap.dataset.imagenSrc = ruta;
            var renderOpts = { eager: true };
            if (opts.segundaFoto) {
                renderOpts.numeroImagen = 2;
                renderOpts.ocultarSiFalla = true;
            }
            renderizarImagenProducto(wrap, ruta, renderOpts);
        } else {
            wrap.textContent = '🛍️';
        }
        if (agotado) {
            var overlay = document.createElement('div');
            overlay.className = 'product-out-of-stock-overlay';
            overlay.setAttribute('aria-hidden', 'true');
            overlay.innerHTML = '<span>AGOTADO</span>';
            wrap.appendChild(overlay);
        }
        if (typeof adjuntarBadgeDescuentoEnImagen === 'function') {
            adjuntarBadgeDescuentoEnImagen(wrap, producto);
        } else if (typeof adjuntarBadgeOfertaSemanalEnImagen === 'function') {
            adjuntarBadgeOfertaSemanalEnImagen(wrap, producto);
        }
        if (typeof adjuntarRefEnImagen === 'function') {
            adjuntarRefEnImagen(wrap, producto);
        }
        return wrap;
    }

    if (imagen1) imagesBlock.appendChild(crearBloqueImagen(imagen1));
    if (imagen2) imagesBlock.appendChild(crearBloqueImagen(imagen2, { segundaFoto: true }));
    if (!imagen1 && !imagen2) imagesBlock.appendChild(crearBloqueImagen(''));
    container.appendChild(imagesBlock);

    var precioHtml = typeof htmlPrecioProducto === 'function'
        ? htmlPrecioProducto(producto)
        : '<p class="product-price">$' + (typeof formatearPrecio === 'function' ? formatearPrecio(producto.precio) : producto.precio.toFixed(2)) + '</p>';

    var summary = document.createElement('div');
    summary.className = 'product-detail-summary';
    var h1 = document.createElement('h1');
    h1.textContent = producto.nombre || '';
    var pTalla = document.createElement('p');
    pTalla.className = 'product-size';
    pTalla.textContent = 'Talla: ' + (producto.talla || '');
    summary.appendChild(h1);
    summary.appendChild(pTalla);
    if (producto.color) {
        var pColor = document.createElement('p');
        pColor.className = 'product-color';
        pColor.textContent = 'Color: ' + producto.color;
        summary.appendChild(pColor);
    }
    var precioBox = document.createElement('div');
    precioBox.innerHTML = precioHtml;
    summary.appendChild(precioBox);

    var info = document.createElement('div');
    info.className = 'product-detail-info';
    info.innerHTML = agotado
        ? '<button type="button" class="add-to-cart-detail agotado" id="addToCartDetailBtn" disabled>Agotado</button>'
        : '<button type="button" class="add-to-cart-detail" id="addToCartDetailBtn">Agregar al Carrito</button>';

    var side = document.createElement('div');
    side.className = 'product-detail-side';
    side.appendChild(summary);
    side.appendChild(info);
    container.appendChild(side);

    var btn = document.getElementById('addToCartDetailBtn');
    var fixedBar = document.getElementById('addToCartFixedBar');
    var fixedBtn = document.getElementById('addToCartFixedBtn');
    var fixedSummary = document.getElementById('addToCartFixedSummary');
    var sideEl = container.querySelector('.product-detail-side');

    if (fixedSummary && summary) {
        fixedSummary.innerHTML = summary.innerHTML;
    }

    function syncFixedPurchaseBar() {
        if (!fixedBar || !sideEl || agotado) return;
        var rect = sideEl.getBoundingClientRect();
        var viewH = window.innerHeight || document.documentElement.clientHeight;
        var sideVisible = rect.top < viewH && rect.bottom > 0;
        if (sideVisible) {
            fixedBar.classList.add('hidden');
        } else {
            fixedBar.classList.remove('hidden');
        }
    }

    if (btn && !agotado && typeof agregarAlCarrito === 'function') {
        btn.addEventListener('click', function() {
            agregarAlCarrito(producto, { button: btn });
        });
    }
    if (fixedBtn && !agotado && typeof agregarAlCarrito === 'function') {
        fixedBtn.addEventListener('click', function() {
            agregarAlCarrito(producto, { button: fixedBtn });
        });
    }

    if (agotado && fixedBar) {
        fixedBar.style.display = 'none';
    }
    if (sideEl && fixedBar && !agotado) {
        fixedBar.classList.add('hidden');
        syncFixedPurchaseBar();
        if (typeof IntersectionObserver !== 'undefined') {
            var observer = new IntersectionObserver(function() {
                syncFixedPurchaseBar();
            }, { threshold: [0, 0.01, 0.25, 0.5, 1] });
            observer.observe(sideEl);
        }
        window.addEventListener('scroll', syncFixedPurchaseBar, { passive: true });
        window.addEventListener('resize', syncFixedPurchaseBar);
    }

    if (typeof actualizarBadgeCarrito === 'function') actualizarBadgeCarrito();

    (function initProductImageLightbox() {
        var lightbox = document.getElementById('productImageLightbox');
        var lbImg = document.getElementById('productImageLightboxImg');
        var lbInner = document.getElementById('productImageLightboxInner');
        var closeBtn = document.getElementById('productImageLightboxClose');
        if (!lightbox || !lbImg || !lbInner || !closeBtn) return;

        function isMobileDetailView() {
            return window.matchMedia('(max-width: 768px)').matches;
        }

        function openLightbox(src, alt) {
            if (!src) return;
            var urls = typeof candidatosImagen === 'function' ? candidatosImagen(src) : [src];
            if (!urls.length) return;
            var intento = 0;
            lbImg.onerror = function() {
                intento += 1;
                if (intento < urls.length) {
                    lbImg.src = urls[intento];
                    return;
                }
                lbImg.onerror = null;
            };
            lbImg.onload = function() {
                lbImg.onerror = null;
            };
            lbImg.src = urls[0];
            lbImg.alt = alt || '';
            lightbox.classList.add('active');
            lightbox.setAttribute('aria-hidden', 'false');
            document.body.style.overflow = 'hidden';
        }

        function closeLightbox() {
            lightbox.classList.remove('active');
            lightbox.setAttribute('aria-hidden', 'true');
            lbImg.removeAttribute('src');
            lbImg.alt = '';
            document.body.style.overflow = '';
        }

        container.querySelectorAll('.product-detail-image').forEach(function(wrap) {
            var img = wrap.querySelector('img');
            if (!img) return;
            wrap.addEventListener('click', function() {
                if (!isMobileDetailView()) return;
                var src = wrap.dataset.resolvedSrc || wrap.dataset.imagenSrc || img.currentSrc || img.src;
                openLightbox(src, img.alt);
            });
        });

        closeBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            closeLightbox();
        });

        lightbox.addEventListener('click', function(e) {
            if (e.target === lightbox) closeLightbox();
        });
        lbInner.addEventListener('click', function(e) {
            if (e.target === lbInner) closeLightbox();
        });

        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' && lightbox.classList.contains('active')) closeLightbox();
        });
    })();
};
