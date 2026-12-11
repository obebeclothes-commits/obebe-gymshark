(function (global) {
    'use strict';

    function esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/"/g, '&quot;');
    }

    function fmt(n) {
        return ObebeAdminData.formatoMoney(n || 0);
    }

    function anchoBarra(n, max) {
        var v = Math.abs(Number(n) || 0);
        if (!(max > 0) || !(v > 0)) return 0;
        return Math.max(4, Math.min(100, Math.round((v / max) * 100)));
    }

    function ladoPiramide(valorTxt, n, max, lado) {
        var ancho = anchoBarra(n, max);
        var barra = ancho
            ? '<span class="admin-hist-piramide-barra" style="width:' + ancho + '%"></span>'
            : '';
        return '<div class="admin-hist-piramide-lado admin-hist-piramide-lado--' + lado + '">' +
            '<span class="admin-hist-piramide-val">' + valorTxt + '</span>' +
            '<span class="admin-hist-piramide-track">' + barra + '</span></div>';
    }

    function htmlDashboard(d) {
        d = d || {};
        var h = d.historico || {};
        var a = d.actual || {};
        var filas = [
            { cat: 'Valor', actual: fmt(a.valorRetail), hist: fmt(h.valorRetail), aN: a.valorRetail, hN: h.valorRetail },
            { cat: 'Piezas', actual: String(a.prendas || 0), hist: String(h.prendas || 0), aN: a.prendas, hN: h.prendas },
            { cat: 'Invertido', actual: fmt(a.invertido), hist: fmt(h.invertido), aN: a.invertido, hN: h.invertido },
            { cat: 'Ganancia', actual: fmt(a.gananciaPotencial), hist: fmt(d.gananciaHistorica), aN: a.gananciaPotencial, hN: d.gananciaHistorica },
            { cat: 'Vendido', actual: '—', hist: fmt(d.totalVendidoRetail), aN: 0, hN: d.totalVendidoRetail }
        ];
        var rows = filas.map(function (f) {
            var max = Math.max(Math.abs(Number(f.aN) || 0), Math.abs(Number(f.hN) || 0));
            return '<div class="admin-hist-piramide-fila">' +
                ladoPiramide(f.actual, f.aN, max, 'actual') +
                '<div class="admin-hist-piramide-cat">' + esc(f.cat) + '</div>' +
                ladoPiramide(f.hist, f.hN, max, 'hist') +
                '</div>';
        }).join('');
        return '<div class="admin-panel admin-panel--flat"><div class="admin-panel-head"><h3>Comparativa</h3></div>' +
            '<div class="admin-hist-piramide">' +
            '<div class="admin-hist-piramide-leyenda"><span>Actual</span><span></span><span>Histórico</span></div>' +
            rows + '</div></div>';
    }

    function mount(container, opts) {
        opts = opts || {};
        var filasLive = opts.filas || [];
        var ventas = opts.ventas || [];
        var filtro = '';

        function pintarDashboard() {
            var el = document.getElementById('adminHistBdDash');
            if (!el) return;
            var dash = ObebeAdminData.calcularDashboardHistoricoInventario(filasLive, ventas);
            el.innerHTML = htmlDashboard(dash);
        }

        function pintar() {
            pintarDashboard();
            var list = ObebeAdminData.filtrarHistoricoBd(
                ObebeAdminData.listarHistoricoInventario(filasLive, ventas),
                filtro
            );
            var tbody = list.map(function (row) {
                var e = row.entry;
                var liveF = filasLive.find(function (f) { return f.filaSheet === e.filaSheet; });
                var img = ObebeAdminData.urlImagenFilaInventario(liveF || {
                    ref: e.ref,
                    fotoUrl: e.celdas && e.celdas[9] ? e.celdas[9] : '',
                    segmento: e.segmento,
                    nombre: e.nombre
                });
                var imgHtml = img
                    ? '<img src="' + esc(img) + '" alt="" class="admin-inv-thumb" loading="lazy" onerror="typeof adminMayoreoImgFallback===\'function\'&&adminMayoreoImgFallback(this)">'
                    : '<span class="admin-mayoreo-thumb-empty admin-inv-thumb"></span>';
                var estado = row.agotado
                    ? '<span class="admin-tag admin-tag-danger">Agotado</span>'
                    : '<span class="admin-tag admin-tag-ok">Activo</span>';
                return '<tr><td class="admin-inv-thumb-cell">' + imgHtml + '</td>' +
                    '<td>#' + (e.ref || '—') + '</td><td>' + esc(e.nombre) + '</td>' +
                    '<td>' + esc(e.talla) + '</td><td>' + esc(e.color) + '</td>' +
                    '<td>' + esc(e.marca) + '</td><td>' + esc(e.tipo) + '</td>' +
                    '<td>' + row.cantidadVista + '</td>' +
                    '<td>' + ObebeAdminData.formatoMoney(e.precio || 0) + '</td>' +
                    '<td>' + estado + '</td></tr>';
            }).join('');

            document.getElementById('adminHistBdTable').innerHTML =
                '<div class="admin-table-wrap"><table class="admin-table"><thead><tr>' +
                '<th>Foto</th><th>Ref</th><th>Nombre</th><th>Talla</th><th>Color</th><th>Marca</th>' +
                '<th>Tipo</th><th>Cant.</th><th>Precio</th><th>Estado</th></tr></thead><tbody>' +
                (tbody || '<tr><td colspan="10">Sin registros todavía.</td></tr>') +
                '</tbody></table></div>';
            var cnt = document.getElementById('adminHistBdCount');
            if (cnt) cnt.textContent = list.length + ' registro(s) en histórico';
        }

        container.innerHTML =
            '<div id="adminHistBdDash"></div>' +
            '<div class="admin-panel"><div class="admin-panel-head"><h3>Histórico de inventario</h3>' +
            '<input type="search" class="admin-search" id="adminHistBdSearch" placeholder="Buscar…"></div>' +
            '<p id="adminHistBdCount" class="admin-muted-text" style="padding:0 1rem 0.5rem;margin:0"></p>' +
            '<div id="adminHistBdTable"></div></div>';

        pintar();
        document.getElementById('adminHistBdSearch').addEventListener('input', function (e) {
            filtro = e.target.value;
            pintar();
        });
    }

    global.ObebeAdminInventarioHistorico = { mount: mount };
})(window);
