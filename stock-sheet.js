// Sincroniza stock, precio, tipo, color, talla y marca desde Supabase (inventario_filas) al cargar la tienda.
// Los filtros usan los valores del inventario remoto (misma fuente que el panel admin).
(function() {
    var SPREADSHEET_ID = '195xshQr985FH1FI4xzBhQrvrBEayAE5_manTNrfH-ko';
    var HOJA_INVENTARIO = 'INVENTARIO';
    var HOJA_INVENTARIO_LEGACY = 'HOMBRE';
    var GID_INVENTARIO = 0; // pestana INVENTARIO
    var GID_POR_HOJA = { INVENTARIO: 0, VENTAS: 915963655 };
    var FILA_INICIO = 2; // fila 3 del sheet (0-based en CSV)
    var IDX_IMAGEN = 0; // columna A (número de imagen / referencia de producto)
    var IDX_SEGMENTO = 19; // columna T
    var IDX_PRECIO_MAYOREO = 15; // columna P (mayoreo +20)
    var IDX_DESCUENTO_MAYOREO = 16; // columna Q (% mayoreo +20)
    var IDX_MAYOREO = 17; // columna R
    var IDX_PRECIO_MAYOREO_50 = 21; // columna V (mayoreo +50)
    var IDX_DESCUENTO_MAYOREO_50 = 22; // columna W (% mayoreo +50)
    var IDX_CARRUSEL = 20; // columna U
    var IDX_COLECCION = 23; // columna X
    var IDX_OFERTA_SEMANAL = 24; // columna Y
    var IDX_FECHA_STOCK = 10; // columna K
    var IDX_UBICACION = 27; // columna AB (piezas apartadas)
    var IDX_AA_APARTADO = 26; // columna AA (texto Apartado)

    function indicesInventarioDesdeFilas(filas) {
        var enc = filas && filas.length > 1 ? filas[1] : [];
        if (typeof window !== 'undefined' && window.ObebeInventarioColumnas) {
            return window.ObebeInventarioColumnas.resolver(enc);
        }
        return {
            imagen: IDX_IMAGEN,
            nombre: 1,
            stock: 2,
            talla: 3,
            color: 4,
            tipo: 5,
            marca: 6,
            precio: 7,
            precioMayoreo: IDX_PRECIO_MAYOREO,
            pctMayoreo20: IDX_DESCUENTO_MAYOREO,
            mayoreo: IDX_MAYOREO,
            precioMayoreo50: IDX_PRECIO_MAYOREO_50,
            pctMayoreo50: IDX_DESCUENTO_MAYOREO_50,
            carrusel: IDX_CARRUSEL,
            coleccion: IDX_COLECCION,
            ofertaSemanal: IDX_OFERTA_SEMANAL,
            fechaStock: IDX_FECHA_STOCK,
            segmento: IDX_SEGMENTO,
            apartadoLabel: IDX_AA_APARTADO,
            apartado: IDX_UBICACION,
            ubicacion: IDX_UBICACION
        };
    }

    function celdaInv(f, IX, key) {
        var i = IX[key];
        if (i == null || !f || i >= f.length) return '';
        return f[i];
    }

    var MESES_FECHA_STOCK = {
        ene: 0, enero: 0, feb: 1, febrero: 1, mar: 2, marzo: 2, abr: 3, abril: 3,
        may: 4, mayo: 4, jun: 5, junio: 5, jul: 6, julio: 6, ago: 7, agosto: 7,
        sep: 8, sept: 8, septiembre: 8, oct: 9, octubre: 9, nov: 10, noviembre: 10,
        dic: 11, diciembre: 11
    };

    var MARCAS = {
        'GYMSHARK': 'Gym Shark',
        'GYM SHARK': 'Gym Shark',
        'YOUNGLA': 'YoungLA',
        'YOUNG LA': 'YoungLA',
        'UNIQLO': 'Uniqlo',
        'ON CLOUD': 'On Cloud',
        'DFYNE': 'DFYNE',
        'ALO YOGA': 'Alo Yoga',
        'BREATHDIVINITY': 'Breathdivinity',
        'BREATH DIVINITY': 'Breathdivinity'
    };

    var COLORES = {
        'BLACK': 'Negro', 'NEGRO': 'Negro',
        'WHITE': 'Blanco', 'BLANCO': 'Blanco',
        'GREY': 'Gris', 'GRAY': 'Gris', 'GRIS': 'Gris',
        'GREEN': 'Verde', 'VERDE': 'Verde',
        'BLUE': 'Azul', 'AZUL': 'Azul',
        'RED': 'Rojo', 'ROJO': 'Rojo',
        'BROWN': 'Marrón', 'CAFE': 'Marrón', 'CAFÉ': 'Marrón', 'MARRON': 'Marrón', 'MARRÓN': 'Marrón',
        'BEIGE': 'Beige',
        'PINK': 'Rosa', 'ROSA': 'Rosa',
        'YELLOW': 'Amarillo', 'AMARILLO': 'Amarillo',
        'ORANGE': 'Naranja', 'NARANJA': 'Naranja',
        'PURPLE': 'Morado', 'MORADO': 'Morado',
        'BURGUNDY': 'Burdeos', 'BURDEOS': 'Burdeos'
    };

    var COLOR_CLAVE_ALIAS = {
        marron: 'marron',
        marrn: 'marron',
        brown: 'marron',
        cafe: 'marron',
        burgundy: 'burdeos',
        burdeos: 'burdeos'
    };

    function normTexto(valor) {
        return String(valor || '').trim().toLowerCase().replace(/\s+/g, ' ');
    }

    function normalizarMarca(valor) {
        var clave = String(valor || '').trim().toUpperCase().replace(/\s+/g, ' ');
        return MARCAS[clave] || String(valor || '').trim().replace(/\b\w/g, function(c) { return c.toUpperCase(); });
    }

    function normalizarColor(valor) {
        var clave = String(valor || '').trim().toUpperCase();
        if (!clave) return '';
        return COLORES[clave] || String(valor || '').trim().replace(/\b\w/g, function(c) { return c.toUpperCase(); });
    }

    function normalizarTalla(valor) {
        var texto = String(valor || '').trim();
        if (!texto) return '';
        var clave = texto.toUpperCase().replace(/\s+/g, ' ');
        var alias = {
            'UNI': 'UNI',
            'U': 'UNI',
            'OS': 'UNI',
            'ONE SIZE': 'UNI',
            'ONE-SIZE': 'UNI',
            'ONESIZE': 'UNI',
            'FREE SIZE': 'UNI',
            'FREE-SIZE': 'UNI',
            'TALLA UNICA': 'UNI',
            'TALLA ÚNICA': 'UNI',
            'UNICA': 'UNI',
            'ÚNICA': 'UNI',
            'UNIQUE': 'UNI'
        };
        return alias[clave] || texto;
    }

    function normalizarColeccion(valor) {
        var clave = String(valor || '').trim().toUpperCase().replace(/\s+/g, ' ');
        if (clave === "GOLD'S GYM" || clave === 'GOLDS' || clave === 'GOLD GYM') return 'GOLDS GYM';
        return clave;
    }

    function normalizarTipo(valor) {
        var texto = String(valor || '').trim();
        if (!texto) return '';
        var mapa = {
            'T-SHIRT': 'T-Shirt',
            'TSHIRT': 'T-Shirt',
            'TEE': 'T-Shirt',
            'TANK TOP': 'Tank Top',
            'TANK': 'Tank Top',
            'HOODIE': 'Hoodie',
            'JOGGERS': 'Joggers',
            'PANTS': 'Pants',
            'SHORT': 'Short',
            'JERSEY': 'Jersey',
            'POLO': 'Polo',
            'CAP': 'Cap',
            'CAPS': 'Cap',
            'BACKPACK': 'Backpack'
        };
        var clave = texto.toUpperCase();
        if (mapa[clave]) return mapa[clave];
        return texto.toLowerCase().replace(/\b\w/g, function(c) { return c.toUpperCase(); });
    }

    function parsearStock(valor) {
        if (!valor || !String(valor).trim()) return 0;
        var n = parseInt(String(valor).trim().replace(',', '.'), 10);
        return isNaN(n) ? 0 : n;
    }

    function parsearPrecio(valor) {
        if (!valor || !String(valor).trim()) return 0;
        var texto = String(valor).trim().replace(/\$/g, '').replace(/\s/g, '');
        if (/^\d{1,3}(\.\d{3})+$/.test(texto)) texto = texto.replace(/\./g, '');
        var n = parseFloat(texto.replace(',', '.'));
        return isNaN(n) ? 0 : Math.round(n * 100) / 100;
    }

    function parsearPorcentaje(valor) {
        var texto = String(valor || '').trim();
        if (!texto) return '';
        var limpio = texto.replace(/%/g, '').replace(',', '.').trim();
        var n = parseFloat(limpio);
        if (isNaN(n) || n <= 0) return '';
        var redondeado = Math.round(n * 100) / 100;
        var str = Number.isInteger(redondeado) ? String(redondeado) : String(redondeado);
        return str + '%';
    }

    function parsearMayoreo(valor) {
        var clave = String(valor || '').trim().toLowerCase().replace(/í/g, 'i');
        return clave === 'si' || clave === 'yes' || clave === '1' || clave === 'true';
    }

    function parsearPctOfertaSemanal(valor) {
        var t = String(valor || '').trim();
        if (!/%/.test(t)) return 0;
        var n = parseFloat(t.replace(/%/g, '').replace(',', '.').trim());
        if (isNaN(n) || n <= 0 || n >= 100) return 0;
        return Math.round(n * 100) / 100;
    }

    function celdaIndicaOfertaSemanal(valor) {
        if (parsearPrecio(valor) > 0 && !/%/.test(String(valor || ''))) return true;
        if (parsearPctOfertaSemanal(valor) > 0) return true;
        var clave = normTexto(valor).replace(/í/g, 'i');
        if (!clave) return false;
        if (clave === 'oferta semanal' || clave.indexOf('oferta semanal') >= 0) return true;
        return clave === 'si' || clave === 'yes' || clave === '1' || clave === 'true' || clave === 'x';
    }

    function parsearPrecioOfertaSemanal(valor, precioRetail) {
        var pct = parsearPctOfertaSemanal(valor);
        var retail = Number(precioRetail) || 0;
        if (pct > 0 && retail > 0) {
            return Math.round(retail * (1 - pct / 100) * 100) / 100;
        }
        if (/%/.test(String(valor || ''))) return 0;
        var precio = parsearPrecio(valor);
        if (precio > 0) return precio;
        return 0;
    }

    function parsearPosicionCarrusel(valor) {
        var n = parseInt(String(valor || '').trim(), 10);
        return (n >= 1 && n <= 8) ? n : 0;
    }

    function pad2(num) {
        return String(num).padStart(2, '0');
    }

    function fechaStockAISO(anio, mes, dia) {
        if (!anio || mes < 0 || mes > 11 || !dia) return '';
        return String(anio) + '-' + pad2(mes + 1) + '-' + pad2(dia);
    }

    function normalizarMesTextoStock(mesRaw) {
        var mesTexto = String(mesRaw || '').trim().toLowerCase().replace(/\./g, '');
        if (typeof mesTexto.normalize === 'function') {
            mesTexto = mesTexto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        }
        var mes = MESES_FECHA_STOCK[mesTexto];
        if (mes === undefined) mes = MESES_FECHA_STOCK[mesTexto.slice(0, 3)];
        return mes;
    }

    function fusionarFechaStockIso(anterior, nueva) {
        if (!nueva) return anterior || '';
        if (!anterior) return nueva;
        var ta = new Date(anterior + 'T12:00:00').getTime();
        var tn = new Date(nueva + 'T12:00:00').getTime();
        if (isNaN(ta)) return nueva;
        if (isNaN(tn)) return anterior;
        return tn >= ta ? nueva : anterior;
    }

    function parsearFechaStockDesdeSerial(serial) {
        if (serial < 40000 || serial > 65000) return '';
        var utc = Date.UTC(1899, 11, 30) + Math.round(serial * 86400000);
        var d = new Date(utc);
        return fechaStockAISO(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    }

    function parsearFechaStock(valor) {
        var texto = String(valor || '').trim();
        if (!texto) return '';

        var iso = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (iso) return fechaStockAISO(parseInt(iso[1], 10), parseInt(iso[2], 10) - 1, parseInt(iso[3], 10));

        function parsearDmyTexto(partes) {
            var mes = normalizarMesTextoStock(partes[2]);
            if (mes === undefined) return '';
            var anio = parseInt(partes[3], 10);
            if (anio < 100) anio += 2000;
            return fechaStockAISO(anio, mes, parseInt(partes[1], 10));
        }

        function parsearDmyNumerico(d, m, y) {
            var anio = y < 100 ? y + 2000 : y;
            return fechaStockAISO(anio, m - 1, d);
        }

        var serialMatch = texto.replace(/\s/g, '').match(/^(\d{4,6})(\.\d+)?$/);
        if (serialMatch) {
            var serial = parseFloat(serialMatch[1] + (serialMatch[2] || ''));
            var desdeSerial = parsearFechaStockDesdeSerial(serial);
            if (desdeSerial) return desdeSerial;
        }

        var espanolLargo = texto.match(/^(\d{1,2})\s+de\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ]+)\s+de\s+(\d{2,4})$/i);
        if (espanolLargo) {
            var mesEs = normalizarMesTextoStock(espanolLargo[2]);
            if (mesEs !== undefined) {
                var anioEs = parseInt(espanolLargo[3], 10);
                if (anioEs < 100) anioEs += 2000;
                return fechaStockAISO(anioEs, mesEs, parseInt(espanolLargo[1], 10));
            }
        }

        var dmyTexto = texto.match(/^(\d{1,2})[-\/\s]([a-zA-Z]{3,})[-\/\s](\d{4})$/i);
        if (dmyTexto) {
            var isoTexto = parsearDmyTexto(dmyTexto);
            if (isoTexto) return isoTexto;
        }

        var dmyTextoCorto = texto.match(/^(\d{1,2})[-\/\s]([a-zA-Z]{3,})[-\/\s](\d{2})$/i);
        if (dmyTextoCorto) {
            var isoCorto = parsearDmyTexto(dmyTextoCorto);
            if (isoCorto) return isoCorto;
        }

        var dmyNum = texto.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
        if (dmyNum) {
            return parsearDmyNumerico(
                parseInt(dmyNum[1], 10),
                parseInt(dmyNum[2], 10),
                parseInt(dmyNum[3], 10)
            );
        }

        var dmyNumCorto = texto.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2})$/);
        if (dmyNumCorto) {
            return parsearDmyNumerico(
                parseInt(dmyNumCorto[1], 10),
                parseInt(dmyNumCorto[2], 10),
                parseInt(dmyNumCorto[3], 10)
            );
        }

        var parsed = Date.parse(texto);
        if (!isNaN(parsed)) {
            var d = new Date(parsed);
            return fechaStockAISO(d.getFullYear(), d.getMonth(), d.getDate());
        }
        return '';
    }

    function formatearFechaStockEtiqueta(iso) {
        if (!iso) return '';
        var partes = iso.split('-');
        if (partes.length !== 3) return iso;
        var etiquetas = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
        var mes = parseInt(partes[1], 10) - 1;
        if (mes < 0 || mes > 11) return iso;
        return pad2(parseInt(partes[2], 10)) + '-' + etiquetas[mes] + '-' + partes[0];
    }

    function extraerFechaStockMasReciente(csvTexto) {
        var filas = parseCSV(csvTexto);
        var IX = indicesInventarioDesdeFilas(filas);
        var maxTime = 0;
        var maxFecha = '';
        for (var i = FILA_INICIO; i < filas.length; i++) {
            var f = filas[i];
            var nombre = String(celdaInv(f, IX, 'nombre') || '').trim();
            if (!nombre || nombre.toUpperCase() === 'NOMBRE' || nombre.toUpperCase() === 'ARTICULO') continue;
            var fecha = parsearFechaStock(celdaInv(f, IX, 'fechaStock'));
            if (!fecha) continue;
            var time = new Date(fecha + 'T00:00:00').getTime();
            if (!isNaN(time) && time >= maxTime) {
                maxTime = time;
                maxFecha = fecha;
            }
        }
        return maxFecha;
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

    function normColorClave(color) {
        var texto = normalizarColor(color);
        var base = normTexto(texto)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\?/g, '');
        var compact = base.replace(/\s+/g, '');
        return COLOR_CLAVE_ALIAS[compact] || COLOR_CLAVE_ALIAS[base] || compact || base;
    }

    function parsearNumeroImagen(valor) {
        var texto = String(valor || '').trim();
        if (!texto) return 0;
        var n = parseInt(texto, 10);
        return isNaN(n) || n <= 0 ? 0 : n;
    }

    function extraerRefImagenProducto(producto) {
        if (!producto) return 0;
        var fuentes = [producto.imagen1, producto.imagen2, producto.id];
        for (var i = 0; i < fuentes.length; i++) {
            var valor = fuentes[i];
            if (valor === undefined || valor === null || valor === '') continue;
            var texto = String(valor);
            var match = texto.match(/(\d+)(?:\.\d+)?\.(?:webp|jpe?g|png|gif|avif)$/i);
            if (match) return parseInt(match[1], 10);
            if (/^\d+$/.test(texto.trim())) return parseInt(texto.trim(), 10);
        }
        return 0;
    }

    function claveProducto(nombre, talla, color, marca, refImagen) {
        var partes = [
            normTexto(nombre),
            normTexto(normalizarTalla(talla)),
            normColorClave(color),
            normTexto(normalizarMarca(marca))
        ];
        var ref = parsearNumeroImagen(refImagen);
        if (ref > 0) partes.push(String(ref));
        return partes.join('|');
    }

    function normalizarSegmento(valor) {
        var clave = String(valor || '').trim().toUpperCase().replace(/\s+/g, ' ');
        if (clave === 'MUJER' || clave === 'WOMAN' || clave === 'WOMEN' || clave === 'FEMENINO' || clave === 'F') {
            return 'Mujer';
        }
        return 'Hombre';
    }

    function hojaUsaColumnaSegmento(filas, IX) {
        IX = IX || indicesInventarioDesdeFilas(filas);
        for (var i = FILA_INICIO; i < filas.length; i++) {
            var f = filas[i];
            var nombre = String(celdaInv(f, IX, 'nombre') || '').trim();
            if (!nombre) continue;
            if (String(celdaInv(f, IX, 'segmento') || '').trim()) return true;
        }
        return false;
    }

    function inferirCategoriaDesdeUbicacion(fila, IX) {
        IX = IX || indicesInventarioDesdeFilas([]);
        var u = String(celdaInv(fila, IX, 'ubicacion') || '').trim().toLowerCase();
        if (u.indexOf('mujer') >= 0) return 'Mujer';
        if (u.indexOf('hombre') >= 0) return 'Hombre';
        return '';
    }

    function catalogoContieneRefImagen(catalogo, ref) {
        if (!Array.isArray(catalogo) || ref <= 0) return false;
        return catalogo.some(function(p) {
            return Number(p.id) === ref;
        });
    }

    /** Misma lógica que scripts/importar-stock.py cuando la columna T está vacía. */
    function inferirCategoriaSinSegmento(fila, IX) {
        IX = IX || indicesInventarioDesdeFilas([]);
        var inferida = inferirCategoriaDesdeUbicacion(fila, IX);
        if (inferida) return inferida;
        var ref = parsearNumeroImagen(celdaInv(fila, IX, 'imagen'));
        if (ref > 0) {
            var hombre = typeof productosHombre !== 'undefined' ? productosHombre : [];
            var mujer = typeof productosMujer !== 'undefined' ? productosMujer : [];
            var enH = catalogoContieneRefImagen(hombre, ref);
            var enM = catalogoContieneRefImagen(mujer, ref);
            if (enH && !enM) return 'Hombre';
            if (enM && !enH) return 'Mujer';
        }
        return 'Hombre';
    }

    function filaPerteneceCategoria(fila, categoria, usarSegmento, IX) {
        IX = IX || indicesInventarioDesdeFilas([]);
        var seg = String(celdaInv(fila, IX, 'segmento') || '').trim();
        if (seg) return normalizarSegmento(seg) === categoria;
        if (!usarSegmento) return true;
        return inferirCategoriaSinSegmento(fila, IX) === categoria;
    }

    function setsToSortedArrays(opciones) {
        function ordenar(arr) {
            return arr.slice().sort(function(a, b) {
                return String(a).localeCompare(String(b), 'es', { sensitivity: 'base' });
            });
        }
        return {
            tallas: ordenar(Array.from(opciones.tallas)),
            tipos: ordenar(Array.from(opciones.tipos)),
            colores: ordenar(Array.from(opciones.colores)),
            marcas: ordenar(Array.from(opciones.marcas))
        };
    }

    function leerFilasDesdeArray(filas, categoria) {
        filas = filas || [];
        var IX = indicesInventarioDesdeFilas(filas);
        var usarSegmento = hojaUsaColumnaSegmento(filas, IX);
        var mapa = new Map();
        var mapaPorRef = new Map();
        var opciones = {
            tallas: new Set(),
            tipos: new Set(),
            colores: new Set(),
            marcas: new Set()
        };
        for (var i = FILA_INICIO; i < filas.length; i++) {
            var f = filas[i];
            var nombre = String(celdaInv(f, IX, 'nombre') || '').trim();
            if (!nombre || nombre.toUpperCase() === 'NOMBRE' || nombre.toUpperCase() === 'ARTICULO') continue;
            if (!filaPerteneceCategoria(f, categoria, usarSegmento, IX)) continue;
            /* Apartados (AB = piezas): se restan del stock público; si quedan 0, no salen en la web. */
            var aaApart = String(celdaInv(f, IX, 'apartadoLabel') || '').trim().toLowerCase();
            var abApart = String(celdaInv(f, IX, 'apartado') || '').trim().toLowerCase();
            var stock = parsearStock(celdaInv(f, IX, 'stock'));
            var qtyApart = 0;
            if (/^\d+$/.test(abApart)) qtyApart = parseInt(abApart, 10);
            else if (abApart === 'si' || abApart === 'sí' || abApart === 'true' || abApart === 'x' ||
                abApart === 'apartado') qtyApart = 1;
            /* AA con valor (APARTADO / cliente) y sin piezas en AB: oculta solo 1. */
            else if (aaApart) qtyApart = 1;
            if (isNaN(qtyApart) || qtyApart < 0) qtyApart = 0;
            if (qtyApart > stock) qtyApart = stock;
            stock = Math.max(0, stock - qtyApart);
            // Stock 0 (vendido o apartado total): no entra al catálogo público.
            if (stock <= 0) continue;
            var talla = normalizarTalla(celdaInv(f, IX, 'talla'));
            var color = normalizarColor(celdaInv(f, IX, 'color'));
            var tipo = normalizarTipo(celdaInv(f, IX, 'tipo'));
            var marca = normalizarMarca(celdaInv(f, IX, 'marca'));
            var precio = parsearPrecio(celdaInv(f, IX, 'precio'));
            var precioMayoreo = parsearPrecio(celdaInv(f, IX, 'precioMayoreo'));
            var precioMayoreo50 = parsearPrecio(celdaInv(f, IX, 'precioMayoreo50'));
            var descuentoMayoreo = parsearPorcentaje(celdaInv(f, IX, 'pctMayoreo20'));
            var descuentoMayoreo50 = parsearPorcentaje(celdaInv(f, IX, 'pctMayoreo50'));
            var mayoreo = parsearMayoreo(celdaInv(f, IX, 'mayoreo'));
            var posicionCarrusel = parsearPosicionCarrusel(celdaInv(f, IX, 'carrusel'));
            var fechaStock = parsearFechaStock(celdaInv(f, IX, 'fechaStock'));
            var refImagen = parsearNumeroImagen(celdaInv(f, IX, 'imagen'));
            var coleccion = normalizarColeccion(celdaInv(f, IX, 'coleccion') || '');
            var rawOferta = celdaInv(f, IX, 'ofertaSemanal');
            var precioOfertaSemanal = parsearPrecioOfertaSemanal(rawOferta, precio);
            var ofertaSemanal = celdaIndicaOfertaSemanal(rawOferta) || precioOfertaSemanal > 0;
            if (ofertaSemanal && precioOfertaSemanal <= 0 && precio > 0) {
                precioOfertaSemanal = Math.round(precio * 0.75 * 100) / 100;
            }
            if (stock > 0) {
                if (talla) opciones.tallas.add(talla);
                if (color) opciones.colores.add(color);
                if (tipo) opciones.tipos.add(tipo);
                if (marca) opciones.marcas.add(marca);
            }
            var clave = claveProducto(nombre, talla, color, marca, refImagen);
            var inventarioFilaId = parseInt(f && f.__inventarioFilaId, 10) || 0;
            var datosFila = {
                nombre: nombre,
                stock: stock,
                precio: precio,
                precioMayoreo: precioMayoreo,
                precioMayoreo50: precioMayoreo50,
                descuentoMayoreo: descuentoMayoreo,
                descuentoMayoreo50: descuentoMayoreo50,
                mayoreo: mayoreo,
                posicionCarrusel: posicionCarrusel,
                fechaStock: fechaStock,
                tipo: tipo,
                color: color,
                marca: marca,
                talla: talla,
                refImagen: refImagen,
                coleccion: coleccion,
                precioOfertaSemanal: precioOfertaSemanal,
                ofertaSemanal: ofertaSemanal,
                inventarioFilaId: inventarioFilaId
            };
            var previo = mapa.get(clave);
            if (previo) {
                previo.stock = Math.min(previo.stock, stock);
                if (precio > 0) previo.precio = precio;
                if (precioMayoreo > 0) previo.precioMayoreo = precioMayoreo;
                if (precioMayoreo50 > 0) previo.precioMayoreo50 = precioMayoreo50;
                if (descuentoMayoreo) previo.descuentoMayoreo = descuentoMayoreo;
                if (descuentoMayoreo50) previo.descuentoMayoreo50 = descuentoMayoreo50;
                previo.mayoreo = previo.mayoreo || mayoreo;
                if (posicionCarrusel > 0) previo.posicionCarrusel = posicionCarrusel;
                previo.fechaStock = fusionarFechaStockIso(previo.fechaStock, fechaStock);
                if (tipo) previo.tipo = tipo;
                if (color) previo.color = color;
                if (marca) previo.marca = marca;
                if (talla) previo.talla = talla;
                if (coleccion) previo.coleccion = coleccion;
                if (precioOfertaSemanal > 0) previo.precioOfertaSemanal = precioOfertaSemanal;
                previo.ofertaSemanal = !!(previo.ofertaSemanal || ofertaSemanal);
                if (inventarioFilaId && !previo.inventarioFilaId) previo.inventarioFilaId = inventarioFilaId;
            } else {
                mapa.set(clave, datosFila);
            }
            if (refImagen > 0) {
                if (!mapaPorRef.has(refImagen)) mapaPorRef.set(refImagen, []);
                mapaPorRef.get(refImagen).push(Object.assign({}, datosFila));
            }
        }
        return { mapa: mapa, mapaPorRef: mapaPorRef, opciones: setsToSortedArrays(opciones) };
    }

    function leerFilasSheet(csvTexto, categoria) {
        return leerFilasDesdeArray(parseCSV(csvTexto), categoria);
    }

    /**
     * Filas Supabase → mismo layout que el CSV cacheado
     * (fila 0 vacía, fila 1 títulos, datos desde FILA_INICIO=2)
     * con __inventarioFilaId = inventario_filas.id.
     */
    function filasDesdeSupabaseRows(rows) {
        var titulos = (typeof window !== 'undefined' && window.ObebeInventarioColumnas)
            ? window.ObebeInventarioColumnas.titulosDefault()
            : [];
        var out = [[], titulos.slice()];
        (rows || []).forEach(function(r) {
            var c = r && r.celdas ? r.celdas : [];
            var f = [];
            for (var i = 0; i < 29; i++) {
                f.push(i < c.length && c[i] != null ? c[i] : '');
            }
            f.__inventarioFilaId = parseInt(r && r.id, 10) || 0;
            out.push(f);
        });
        return out;
    }

    function sincronizarDesdeFilasArray(filas) {
        if (typeof window.preservarColeccionesCatalogo === 'function') {
            window.preservarColeccionesCatalogo();
        }
        window.__obebeSheetSyncOk = true;
        var IXF = indicesInventarioDesdeFilas(filas);
        var maxTime = 0;
        var maxFecha = '';
        for (var fi = FILA_INICIO; fi < (filas || []).length; fi++) {
            var ff = filas[fi];
            var nomF = String(celdaInv(ff, IXF, 'nombre') || '').trim();
            if (!nomF || nomF.toUpperCase() === 'ARTICULO') continue;
            var fechaF = parsearFechaStock(celdaInv(ff, IXF, 'fechaStock'));
            if (!fechaF) continue;
            var timeF = new Date(fechaF + 'T00:00:00').getTime();
            if (!isNaN(timeF) && timeF >= maxTime) {
                maxTime = timeF;
                maxFecha = fechaF;
            }
        }
        var fechaReciente = maxFecha;
        window.fechaStockMasReciente = fechaReciente;
        window.fechaStockMasRecienteEtiqueta = formatearFechaStockEtiqueta(fechaReciente);

        var opcionesSheet = {};
        if (typeof productosHombre !== 'undefined' && Array.isArray(productosHombre)) {
            var datosHombre = leerFilasDesdeArray(filas, 'Hombre');
            sincronizarCatalogo(productosHombre, datosHombre.mapa, datosHombre.mapaPorRef);
            inyectarProductosFaltantesDesdeMapa(productosHombre, datosHombre.mapa, 'Hombre');
            podarCatalogoSegunSheet(productosHombre, datosHombre.mapa, datosHombre.mapaPorRef);
            dedupeCatalogoTrasSync(productosHombre);
            opcionesSheet.Hombre = datosHombre.opciones;
        }
        if (typeof productosMujer !== 'undefined' && Array.isArray(productosMujer)) {
            var datosMujer = leerFilasDesdeArray(filas, 'Mujer');
            sincronizarCatalogo(productosMujer, datosMujer.mapa, datosMujer.mapaPorRef);
            inyectarProductosFaltantesDesdeMapa(productosMujer, datosMujer.mapa, 'Mujer');
            podarCatalogoSegunSheet(productosMujer, datosMujer.mapa, datosMujer.mapaPorRef);
            dedupeCatalogoTrasSync(productosMujer);
            opcionesSheet.Mujer = datosMujer.opciones;
        }
        window.opcionesInventarioSheet = opcionesSheet;
        return opcionesSheet;
    }

    function buscarEnMapa(mapa, nombre, talla, color, marca, refImagen) {
        var ref = parsearNumeroImagen(refImagen);
        var intentos = [];
        if (ref > 0) intentos.push(ref);
        intentos.push(0);

        for (var i = 0; i < intentos.length; i++) {
            var clave = claveProducto(nombre, talla, color, marca, intentos[i]);
            if (mapa.has(clave)) return mapa.get(clave);
        }
        return null;
    }

    function buscarEnMapaPorRef(mapaPorRef, producto, mapa) {
        var ref = extraerRefImagenProducto(producto);
        if (!ref && producto && producto.id) ref = parsearNumeroImagen(producto.id);
        if (!ref || !mapaPorRef || !mapaPorRef.has(ref)) return null;

        var talla = normalizarTalla(producto.tallaBase || String(producto.talla || '').split('-')[0].trim());
        var lista = mapaPorRef.get(ref);
        if (!lista || !lista.length) return null;

        var exacto = buscarEnMapa(mapa, producto.nombre, talla, producto.color, producto.marca, ref);
        if (exacto) return exacto;

        for (var i = 0; i < lista.length; i++) {
            var d = lista[i];
            var claveDatos = claveProducto(d.nombre, d.talla, d.color, d.marca, ref);
            var claveProd = claveProducto(producto.nombre, talla, producto.color, producto.marca, ref);
            if (claveDatos === claveProd) return d;
        }

        var idProducto = parsearNumeroImagen(producto.id);
        for (var r = 0; r < lista.length; r++) {
            var candidato = lista[r];
            if (Number(candidato.refImagen) !== Number(ref)) continue;
            if (idProducto > 0 && Number(candidato.refImagen) !== idProducto) continue;
            if (normalizarTalla(candidato.talla) === talla && normColorClave(candidato.color) === normColorClave(producto.color)) {
                return candidato;
            }
        }

        for (var j = 0; j < lista.length; j++) {
            var fila = lista[j];
            if (Number(fila.refImagen) !== Number(ref)) continue;
            if (normalizarTalla(fila.talla) === talla && normColorClave(fila.color) === normColorClave(producto.color)) {
                return fila;
            }
        }

        if (lista.length === 1 && Number(lista[0].refImagen) === Number(ref)) return lista[0];

        for (var k = 0; k < lista.length; k++) {
            if (Number(lista[k].refImagen) !== Number(ref)) continue;
            if (nombresParecidos(lista[k].nombre, producto.nombre)) return lista[k];
        }

        return null;
    }

    function aplicarDatosSheetEnProducto(p, datos) {
        if (!p || !datos) return;
        p.stock = datos.stock;
        if (datos.precio > 0) p.precio = datos.precio;
        if (datos.precioMayoreo > 0) p.precioMayoreo = datos.precioMayoreo;
        p.precioMayoreo50 = datos.precioMayoreo50 || 0;
        p.descuentoMayoreo = datos.descuentoMayoreo || '';
        p.descuentoMayoreo50 = datos.descuentoMayoreo50 || '';
        p.mayoreo = !!datos.mayoreo;
        p.posicionCarrusel = datos.posicionCarrusel || 0;
        p.fechaStock = datos.fechaStock || '';
        if (datos.tipo) p.tipo = datos.tipo;
        if (datos.color) p.color = datos.color;
        if (datos.marca) p.marca = datos.marca;
        if (datos.talla) {
            p.talla = datos.talla;
            p.tallaBase = datos.talla;
        }
        if (datos.nombre) p.nombre = datos.nombre;
        if (datos.coleccion) p.coleccionCatalogo = datos.coleccion;
        p.precioOfertaSemanal = Number(datos.precioOfertaSemanal) || 0;
        p.ofertaSemanal = !!(datos.ofertaSemanal || p.precioOfertaSemanal > 0);
        if (p.ofertaSemanal && p.precioOfertaSemanal <= 0 && (Number(p.precio) || 0) > 0) {
            p.precioOfertaSemanal = Math.round(Number(p.precio) * 0.75 * 100) / 100;
        }
        if (datos.inventarioFilaId) p.inventarioFilaId = datos.inventarioFilaId;
    }

    function nombresParecidos(nombreA, nombreB) {
        var a = normTexto(nombreA).replace(/[^a-z0-9]+/g, ' ').trim();
        var b = normTexto(nombreB).replace(/[^a-z0-9]+/g, ' ').trim();
        if (!a || !b) return false;
        if (a === b) return true;
        if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return true;
        var wa = a.split(' ').filter(Boolean);
        var wb = b.split(' ').filter(Boolean);
        var n = Math.min(3, wa.length, wb.length);
        if (n < 2) return false;
        for (var i = 0; i < n; i++) {
            if (wa[i] !== wb[i]) return false;
        }
        return true;
    }

    function datosSheetParaProducto(p, mapaSheet, mapaPorRef) {
        if (!p) return null;
        var talla = normalizarTalla(p.tallaBase || String(p.talla || '').split('-')[0].trim());
        var refImagen = extraerRefImagenProducto(p);
        var datos = buscarEnMapa(mapaSheet, p.nombre, talla, p.color, p.marca, refImagen);
        if (!datos && p.id) {
            datos = buscarEnMapa(mapaSheet, p.nombre, talla, p.color, p.marca, p.id);
        }
        if (!datos) {
            datos = buscarEnMapaPorRef(mapaPorRef, p, mapaSheet);
        }
        return datos;
    }

    function claveDatosFila(datos) {
        if (!datos) return '';
        return claveProducto(
            datos.nombre,
            normalizarTalla(datos.talla),
            datos.color,
            datos.marca,
            parsearNumeroImagen(datos.refImagen)
        );
    }

    function claveCatalogoProducto(p) {
        if (!p) return '';
        return claveProducto(
            p.nombre,
            normalizarTalla(p.tallaBase || p.talla),
            p.color,
            p.marca,
            extraerRefImagenProducto(p) || parsearNumeroImagen(p.id)
        );
    }

    function sincronizarCatalogo(catalogo, mapaSheet, mapaPorRef) {
        if (!Array.isArray(catalogo)) return 0;
        var usados = {};
        var actualizados = 0;

        function aplicarSiLibre(p, datos) {
            if (!datos) return false;
            var k = claveDatosFila(datos);
            if (k && usados[k]) return false;
            aplicarDatosSheetEnProducto(p, datos);
            if (k) usados[k] = true;
            actualizados += 1;
            return true;
        }

        // 1) Matches exactos (nombre/talla/color/marca/ref) para no “robar” filas
        catalogo.forEach(function(p) {
            if (!p) return;
            var talla = normalizarTalla(p.tallaBase || String(p.talla || '').split('-')[0].trim());
            var refImagen = extraerRefImagenProducto(p);
            var datos = buscarEnMapa(mapaSheet, p.nombre, talla, p.color, p.marca, refImagen);
            if (!datos && p.id) {
                datos = buscarEnMapa(mapaSheet, p.nombre, talla, p.color, p.marca, p.id);
            }
            aplicarSiLibre(p, datos);
        });

        // 2) Fallback por ref (p. ej. cambió la talla en inventario)
        catalogo.forEach(function(p) {
            if (!p) return;
            var talla = normalizarTalla(p.tallaBase || String(p.talla || '').split('-')[0].trim());
            var refImagen = extraerRefImagenProducto(p);
            var yaExacto = buscarEnMapa(mapaSheet, p.nombre, talla, p.color, p.marca, refImagen);
            if (yaExacto && usados[claveDatosFila(yaExacto)]) return;
            var datos = buscarEnMapaPorRef(mapaPorRef, p, mapaSheet);
            aplicarSiLibre(p, datos);
        });

        return actualizados;
    }

    /** Quita del array productos que ya no tienen fila en INVENTARIO (p. ej. borrados del sheet). */
    function podarCatalogoSegunSheet(catalogo, mapaSheet, mapaPorRef) {
        if (!Array.isArray(catalogo)) return 0;
        var removidos = 0;
        for (var i = catalogo.length - 1; i >= 0; i--) {
            if (!datosSheetParaProducto(catalogo[i], mapaSheet, mapaPorRef)) {
                catalogo.splice(i, 1);
                removidos += 1;
            }
        }
        if (removidos > 0) {
            console.info('[stock-sheet] Productos quitados (no están en el sheet):', removidos);
        }
        return removidos;
    }

    /** Si hubo cambio de talla/color, evita dejar dos cards iguales en la tienda. */
    function dedupeCatalogoTrasSync(catalogo) {
        if (!Array.isArray(catalogo)) return 0;
        var vistos = {};
        var removidos = 0;
        for (var i = catalogo.length - 1; i >= 0; i--) {
            var k = claveCatalogoProducto(catalogo[i]);
            if (!k) continue;
            if (vistos[k]) {
                catalogo.splice(i, 1);
                removidos += 1;
            } else {
                vistos[k] = true;
            }
        }
        if (removidos > 0) {
            console.info('[stock-sheet] Duplicados quitados tras sync:', removidos);
        }
        return removidos;
    }

    function fetchConTimeout(url, opciones, ms) {
        var limite = ms || 12000;
        var controlador = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = setTimeout(function() {
            if (controlador) controlador.abort();
        }, limite);
        var opts = opciones || {};
        if (controlador) opts.signal = controlador.signal;
        return fetch(url, opts).finally(function() {
            clearTimeout(timer);
        });
    }

    // /export entrega la hoja completa. /gviz/tq respeta los filtros activos del
    // Sheet: con un filtro puesto solo devuelve las filas visibles, y el sitio se
    // queda con un punado de productos, sin carrusel y sin opciones de filtro.
    function urlExport(gid) {
        return 'https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID +
            '/export?format=csv&gid=' + gid + '&_=' + Date.now();
    }

    function urlPorNombreDeHoja(nombreHoja) {
        return 'https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID +
            '/gviz/tq?tqx=out:csv&sheet=' + encodeURIComponent(nombreHoja) +
            '&_=' + Date.now();
    }

    function urlCsvHojaCompleta(nombreHoja) {
        var clave = String(nombreHoja || '').trim().toUpperCase();
        var gid = GID_POR_HOJA[clave];
        if (gid !== undefined) return urlExport(gid);
        return urlPorNombreDeHoja(nombreHoja);
    }

    function descargarCsv(url, etiqueta, intento) {
        var n = intento || 0;
        var ms = window.__obebeRedMovil ? 25000 : 15000;
        return fetchConTimeout(url, { cache: 'no-store' }, ms).then(function(res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.text();
        }).catch(function(err) {
            if (n < 2) {
                console.warn('[stock-sheet] reintento', etiqueta, n + 1);
                return descargarCsv(url, etiqueta, n + 1);
            }
            throw err;
        });
    }

    function productoCoincideDatosSheet(producto, datosFila) {
        if (!producto || !datosFila) return false;
        var refProd = extraerRefImagenProducto(producto);
        var refFila = parsearNumeroImagen(datosFila.refImagen);
        if (refProd > 0 && refFila > 0 && refProd === refFila) {
            var tallaP = normalizarTalla(producto.tallaBase || producto.talla);
            var tallaF = normalizarTalla(datosFila.talla);
            if (tallaP && tallaF && tallaP !== tallaF) return false;
            if (datosFila.color && producto.color && normColorClave(datosFila.color) !== normColorClave(producto.color)) {
                return false;
            }
            return true;
        }
        var claveProd = claveProducto(
            producto.nombre,
            normalizarTalla(producto.tallaBase || producto.talla),
            producto.color,
            producto.marca,
            refProd
        );
        var claveFila = claveProducto(
            datosFila.nombre,
            normalizarTalla(datosFila.talla),
            datosFila.color,
            datosFila.marca,
            refFila
        );
        return claveProd === claveFila;
    }

    function crearProductoDesdeDatosSheet(datosFila, categoria) {
        var ref = parsearNumeroImagen(datosFila.refImagen);
        var carpeta = categoria === 'Mujer' ? 'mujer' : 'hombre';
        var imagen1 = ref ? (carpeta + '/' + ref + '.webp') : '';
        var imagen2 = ref ? (carpeta + '/' + ref + '.1.webp') : '';
        return {
            id: ref || datosFila.nombre,
            nombre: datosFila.nombre,
            categoria: categoria,
            precio: datosFila.precio || 0,
            stock: datosFila.stock,
            imagen1: imagen1,
            imagen2: imagen2,
            talla: datosFila.talla,
            tallaBase: datosFila.talla,
            tipo: datosFila.tipo || '',
            color: datosFila.color || '',
            marca: datosFila.marca || '',
            precioMayoreo: datosFila.precioMayoreo || 0,
            precioMayoreo50: datosFila.precioMayoreo50 || 0,
            descuentoMayoreo: datosFila.descuentoMayoreo || '',
            descuentoMayoreo50: datosFila.descuentoMayoreo50 || '',
            mayoreo: !!datosFila.mayoreo,
            posicionCarrusel: datosFila.posicionCarrusel || 0,
            coleccion: datosFila.coleccion || '',
            coleccionCatalogo: datosFila.coleccion || '',
            precioOfertaSemanal: datosFila.precioOfertaSemanal || 0,
            ofertaSemanal: !!(datosFila.ofertaSemanal || (datosFila.precioOfertaSemanal || 0) > 0),
            fechaStock: datosFila.fechaStock || '',
            inventarioFilaId: datosFila.inventarioFilaId || 0
        };
    }

    function inyectarProductosFaltantesDesdeMapa(catalogo, mapa, categoria) {
        if (!catalogo || !mapa) return 0;
        var agregados = 0;
        mapa.forEach(function(datosFila) {
            if (!datosFila) return;
            if (!parsearNumeroImagen(datosFila.refImagen)) return;
            var yaExiste = catalogo.some(function(p) {
                return productoCoincideDatosSheet(p, datosFila);
            });
            if (yaExiste) return;
            catalogo.push(crearProductoDesdeDatosSheet(datosFila, categoria));
            agregados += 1;
        });
        return agregados;
    }

    function sincronizarDesdeCsv(csv) {
        if (typeof window.preservarColeccionesCatalogo === 'function') {
            window.preservarColeccionesCatalogo();
        }
        window.__obebeSheetSyncOk = true;
        var fechaReciente = extraerFechaStockMasReciente(csv);
        window.fechaStockMasReciente = fechaReciente;
        window.fechaStockMasRecienteEtiqueta = formatearFechaStockEtiqueta(fechaReciente);

        var opcionesSheet = {};
        if (typeof productosHombre !== 'undefined' && Array.isArray(productosHombre)) {
            var datosHombre = leerFilasSheet(csv, 'Hombre');
            // Primero actualizar (p. ej. cambio de talla); luego inyectar solo lo que aún falte
            sincronizarCatalogo(productosHombre, datosHombre.mapa, datosHombre.mapaPorRef);
            inyectarProductosFaltantesDesdeMapa(productosHombre, datosHombre.mapa, 'Hombre');
            podarCatalogoSegunSheet(productosHombre, datosHombre.mapa, datosHombre.mapaPorRef);
            dedupeCatalogoTrasSync(productosHombre);
            opcionesSheet.Hombre = datosHombre.opciones;
        }
        if (typeof productosMujer !== 'undefined' && Array.isArray(productosMujer)) {
            var datosMujer = leerFilasSheet(csv, 'Mujer');
            sincronizarCatalogo(productosMujer, datosMujer.mapa, datosMujer.mapaPorRef);
            inyectarProductosFaltantesDesdeMapa(productosMujer, datosMujer.mapa, 'Mujer');
            podarCatalogoSegunSheet(productosMujer, datosMujer.mapa, datosMujer.mapaPorRef);
            dedupeCatalogoTrasSync(productosMujer);
            opcionesSheet.Mujer = datosMujer.opciones;
        }
        window.opcionesInventarioSheet = opcionesSheet;
        try {
            guardarInventarioCacheTienda(csv);
        } catch (eCache) { /* quota u otro */ }
        return opcionesSheet;
    }

    var CACHE_INVENTARIO_CSV_KEY = 'obebe_inventario_csv_v2';
    var CACHE_INVENTARIO_ROWS_KEY = 'obebe_inventario_rows_v1';

    function guardarInventarioCacheTienda(csv) {
        if (!csv || typeof localStorage === 'undefined') return;
        var texto = String(csv);
        if (texto.length < 20 || texto.length > 4500000) return;
        localStorage.setItem(CACHE_INVENTARIO_CSV_KEY, texto);
        localStorage.setItem(CACHE_INVENTARIO_CSV_KEY + '_ts', String(Date.now()));
    }

    function guardarInventarioCacheTiendaRows(rows) {
        if (!rows || !rows.length || typeof localStorage === 'undefined') return;
        try {
            var payload = JSON.stringify(rows);
            if (payload.length < 20 || payload.length > 4500000) return;
            localStorage.setItem(CACHE_INVENTARIO_ROWS_KEY, payload);
            localStorage.setItem(CACHE_INVENTARIO_ROWS_KEY + '_ts', String(Date.now()));
        } catch (e) { /* quota */ }
    }

    function aplicarInventarioCacheTienda() {
        if (typeof localStorage === 'undefined') return false;
        try {
            var rawRows = localStorage.getItem(CACHE_INVENTARIO_ROWS_KEY);
            if (rawRows && rawRows.length > 20) {
                var rows = JSON.parse(rawRows);
                if (Array.isArray(rows) && rows.length) {
                    sincronizarDesdeFilasArray(filasDesdeSupabaseRows(rows));
                    return true;
                }
            }
            var csv = localStorage.getItem(CACHE_INVENTARIO_CSV_KEY);
            if (!csv || csv.length < 20) return false;
            sincronizarDesdeCsv(csv);
            return true;
        } catch (e) {
            return false;
        }
    }

    window.aplicarInventarioCacheTienda = aplicarInventarioCacheTienda;

    function usarSupabaseTienda() {
        var cfg = window.OBEBE_DATA_CONFIG || {};
        if (String(cfg.dataSource || '').toLowerCase() === 'supabase') return true;
        var adm = window.OBEBE_ADMIN_CONFIG || {};
        return String(adm.dataSource || '').toLowerCase() === 'supabase';
    }

    function csvDesdeFilasSupabase(rows) {
        function escCell(v) {
            var s = String(v == null ? '' : v);
            if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
            return s;
        }
        var titulos = (typeof window !== 'undefined' && window.ObebeInventarioColumnas)
            ? window.ObebeInventarioColumnas.titulosDefault()
            : [];
        var lineaTitulos = titulos.length
            ? titulos.map(escCell).join(',')
            : '';
        var lines = ['', lineaTitulos];
        (rows || []).forEach(function(r) {
            var c = r.celdas || [];
            var line = [];
            for (var i = 0; i < 29; i++) {
                line.push(escCell(i < c.length ? c[i] : ''));
            }
            lines.push(line.join(','));
        });
        return lines.join('\n');
    }

    function sincronizarDesdeSupabase() {
        var cfg = window.OBEBE_DATA_CONFIG || {};
        var url = String(cfg.supabaseUrl || '').replace(/\/$/, '');
        var key = String(cfg.supabaseAnonKey || '').trim();
        if (!url || !key) {
            return Promise.reject(new Error('Faltan supabaseUrl o supabaseAnonKey en obebe-data-config.js'));
        }
        // Vista pública sin costos/márgenes (Etapa A). Incluye id para el carrito (Etapa C).
        var api = url + '/rest/v1/inventario_publico?select=id,celdas&order=id.asc&limit=5000';
        return fetchConTimeout(api, {
            cache: 'no-store',
            headers: { apikey: key, Authorization: 'Bearer ' + key }
        }, window.__obebeRedMovil ? 25000 : 15000).then(function(res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        }).then(function(rows) {
            guardarInventarioCacheTiendaRows(rows);
            try {
                guardarInventarioCacheTienda(csvDesdeFilasSupabase(rows));
            } catch (eCsv) { /* ignore */ }
            sincronizarDesdeFilasArray(filasDesdeSupabaseRows(rows));
        });
    }

    window.sincronizarStockDesdeSheets = function() {
        var tieneHombre = typeof productosHombre !== 'undefined' && Array.isArray(productosHombre);
        var tieneMujer = typeof productosMujer !== 'undefined' && Array.isArray(productosMujer);

        if (!tieneHombre && !tieneMujer) {
            return Promise.resolve();
        }

        if (window.__obebeOmitirSyncSheet) {
            window.__obebeSheetSyncOk = true;
            console.info('[stock-sheet] Sync omitido por configuracion local.');
            return Promise.resolve();
        }

        window.__obebeSheetSyncOk = false;

        return sincronizarDesdeSupabase().catch(function(err) {
            window.__obebeSheetSyncOk = false;
            console.warn('[stock-sheet] inventario supabase:', err);
            return null;
        });
    };

    window.refrescarTiendaTrasSyncStock = function() {
        if (!window.__obebeProductosIniciado && !window.__obebeIndexIniciado) return;
        if (typeof actualizarEtiquetaNuevoStock === 'function') actualizarEtiquetaNuevoStock();
        if (typeof window.obebeActualizarTituloPaginaFn === 'function') {
            window.obebeActualizarTituloPaginaFn();
        }
        if (typeof actualizarHeroOfertasSemanales === 'function') actualizarHeroOfertasSemanales();
        if (typeof renderizarCarruselOfertas === 'function') renderizarCarruselOfertas();
        if (typeof renderizarCarruselHombre === 'function') renderizarCarruselHombre('Hombre', false);
        if (typeof renderizarProductosMujer === 'function') renderizarProductosMujer();
        if (document.getElementById('productsGrid') && typeof renderizarTodosLosProductos === 'function') {
            renderizarTodosLosProductos();
        }
        if (document.getElementById('productDetailContainer') && typeof iniciarDetalleProducto === 'function') {
            iniciarDetalleProducto();
        }
        if (typeof actualizarBadgeCarrito === 'function') actualizarBadgeCarrito();
    };
})();
