/**
 * Reglas de envío / checkout (Skydropx + precios mayoreo en línea).
 * Fuente: confirmación del negocio · 5 dic 2026.
 * No incluye secretos. Teléfono / correo del remitente se completan en secrets o admin.
 */
(function (global) {
    'use strict';

    var ORIGEN = {
        calle: 'Priv. del 57',
        numero: '13',
        codigoPostal: '76000',
        colonia: 'Centro',
        municipio: 'Querétaro',
        estado: 'Querétaro',
        pais: 'MX',
        nombreRemitente: 'Daniel Rodriguez Flores',
        empresa: 'Obebe Clothes',
        telefono: '4462207365',
        correo: 'obebeclothes@gmail.com'
    };

    /**
     * Peso por tipo de prenda (gramos).
     * Claves en minúsculas; el backend normaliza el "tipo" del inventario.
     */
    var PESO_G_POR_TIPO = {
        /* Hombre / unisex */
        pants: 500,
        pant: 500,
        pantalon: 500,
        pantalón: 500,
        't-shirt': 180,
        tshirt: 180,
        playera: 180,
        sudadera: 600,
        hoodie: 600,
        hoodies: 600,
        'compression shirt': 180,
        compression: 180,
        gorra: 100,
        cap: 100,
        jacket: 800,
        chamarra: 800,
        jogger: 500,
        joggers: 500,
        leggings: 150,
        'long sleeve': 300,
        longsleeve: 300,
        short: 250,
        shorts: 250,
        sweater: 500,
        'tank top': 200,
        tank: 200,
        tenis: 1000,
        sneakers: 1000,
        top: 300,

        /* Mujer (si el tipo viene con prefijo o catálogo mujer) */
        'mujer:accesorios': 400,
        accesorios: 400,
        accesorio: 400,
        bag: 1000,
        bolsa: 1000,
        'crop top': 150,
        croptop: 150,
        dress: 150,
        vestido: 150,
        'mujer:gorra': 200,
        'mujer:hoodie': 800,
        'sport bra': 150,
        sportbra: 150,
        bra: 150,
        straps: 100,
        strap: 100,
        'mujer:t-shirt': 180,
        'mujer:top': 200,
        'tops de mujer': 120,
        'top mujer': 120
    };

    /** Dimensiones por defecto del paquete (cm) — ajustar cuando haya caja estándar. */
    var PAQUETE_DEFAULT_CM = {
        largo: 30,
        ancho: 20,
        alto: 10
    };

    /**
     * Regla de precios mayoreo en carrito online (misma lógica que pedidos Naty):
     * - Si total piezas >= 50 y el artículo tiene precio +50 → ese precio.
     * - Si total piezas >= 20 y el artículo tiene precio +20 → ese precio.
     * - Si no está en +20/+50 → 10% off sobre retail.
     * - Con 19 piezas: los de +20/+50 siguen en retail; el resto 10% off.
     */
    var MAYOREO_ONLINE = {
        umbral20: 20,
        umbral50: 50,
        descuentoSinMayoreo: 0.1
    };

    function pesoGramosDesdeTipo(tipo) {
        var t = String(tipo || '').trim().toLowerCase();
        if (!t) return 250;
        if (PESO_G_POR_TIPO[t] != null) return PESO_G_POR_TIPO[t];
        var keys = Object.keys(PESO_G_POR_TIPO);
        var i;
        for (i = 0; i < keys.length; i++) {
            if (t.indexOf(keys[i]) >= 0) return PESO_G_POR_TIPO[keys[i]];
        }
        return 250;
    }

    function pesoKgPedido(items) {
        var g = 0;
        (items || []).forEach(function (it) {
            var q = Math.max(1, parseInt(it.cantidad, 10) || 1);
            g += pesoGramosDesdeTipo(it.tipo || it.nombre) * q;
        });
        return Math.max(0.1, Math.round((g / 1000) * 1000) / 1000);
    }

    global.ObebeCheckoutShippingConfig = {
        ORIGEN: ORIGEN,
        PESO_G_POR_TIPO: PESO_G_POR_TIPO,
        PAQUETE_DEFAULT_CM: PAQUETE_DEFAULT_CM,
        MAYOREO_ONLINE: MAYOREO_ONLINE,
        pesoGramosDesdeTipo: pesoGramosDesdeTipo,
        pesoKgPedido: pesoKgPedido
    };
})(typeof window !== 'undefined' ? window : globalThis);
