(function (global) {
    'use strict';

    var KEY = 'obebe_compras_v1';
    var NUM = 29;

    function leerJson() {
        try {
            var raw = localStorage.getItem(KEY);
            if (!raw) return [];
            var arr = JSON.parse(raw);
            return Array.isArray(arr) ? arr : [];
        } catch (e) {
            return [];
        }
    }

    function guardar(arr) {
        try {
            localStorage.setItem(KEY, JSON.stringify(arr || []));
            localStorage.setItem('obebe_compras_ts_v1', String(Date.now()));
            if (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.notifyComprasSaved) {
                ObebeAdminModulosCloud.notifyComprasSaved();
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    function uid() {
        return 'com-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    }

    function celdasVacias() {
        var out = [];
        var i;
        for (i = 0; i < NUM; i++) out.push('');
        return out;
    }

    function normalizar(row) {
        row = row || {};
        var celdas = celdasVacias();
        var src = Array.isArray(row.celdas) ? row.celdas : [];
        var i;
        for (i = 0; i < NUM; i++) celdas[i] = src[i] == null ? '' : String(src[i]);
        var abRaw = String(celdas[27] || '').trim().toLowerCase();
        var apartadoManual = !!row.apartadoManual ||
            (/^\d+$/.test(abRaw) && parseInt(abRaw, 10) > 0) ||
            /^(si|sí|true|x|apartado)$/i.test(abRaw) ||
            String(celdas[26] || '').trim().toLowerCase() === 'apartado';
        return {
            id: row.id || uid(),
            celdas: celdas,
            actualizadoEn: row.actualizadoEn || Date.now(),
            earlyAccess: !!row.earlyAccess,
            earlyAccessEn: row.earlyAccessEn || null,
            earlyAccessSuspendidoPorPedido: !!row.earlyAccessSuspendidoPorPedido,
            mayoreoPublicarPendiente: !!row.mayoreoPublicarPendiente,
            mayoreoPublicarPendienteEn: row.mayoreoPublicarPendienteEn || null,
            apartadoManual: apartadoManual,
            enTienda: !!row.enTienda,
            enTiendaEn: row.enTiendaEn || null
        };
    }

    function getAll() {
        return leerJson().map(normalizar);
    }

    function reemplazar(arr) {
        guardar((arr || []).map(normalizar));
        return getAll();
    }

    function refsInventarioConocidas() {
        var map = {};
        try {
            var st = global.ObebeAdminData && ObebeAdminData.getEstado
                ? ObebeAdminData.getEstado()
                : null;
            var inv = (st && st.filas) || [];
            var col = 0;
            if (global.ObebeAdminData && ObebeAdminData.idxInventario) {
                var idx = ObebeAdminData.idxInventario();
                col = idx.imagen != null ? idx.imagen : 0;
            }
            inv.forEach(function (f) {
                var r = parseInt(f && f.ref, 10);
                if (isNaN(r) || r < 1) {
                    r = parseInt(f && f.celdas && f.celdas[col], 10);
                }
                if (!isNaN(r) && r > 0) map[String(r)] = true;
            });
        } catch (e) { /* ignore */ }
        return map;
    }

    function absorberDetectadas(lista) {
        lista = lista || (global.OBEBE_COMPRAS_DETECTADAS || []);
        if (!Array.isArray(lista) || !lista.length) return 0;
        var todos = getAll();
        var refs = {};
        var enInv = refsInventarioConocidas();
        todos.forEach(function (r) {
            var ref = String(r.celdas[0] || '').trim();
            if (ref) refs[ref] = true;
        });
        var n = 0;
        lista.forEach(function (row) {
            var norm = normalizar(row);
            var ref = String(norm.celdas[0] || '').trim();
            if (!ref || refs[ref] || enInv[ref]) return;
            refs[ref] = true;
            norm.actualizadoEn = Date.now();
            todos.push(norm);
            n += 1;
        });
        if (n) guardar(todos);
        return n;
    }

    global.ObebeComprasStore = {
        getAll: getAll,
        reemplazar: reemplazar,
        absorberDetectadas: absorberDetectadas,
        guardar: guardar
    };
})(window);
