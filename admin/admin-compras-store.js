(function (global) {
    'use strict';

    var KEY = 'obebe_compras_v1';
    var KEY_TS = 'obebe_compras_ts_v1';
    var KEY_DELETED = 'obebe_compras_deleted_v1';
    var KEY_BACKUP_AUD = 'obebe_compras_backup_auditoria_v1';
    var COL_AUDITORIA = 25;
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

    function contarConAuditoria(arr) {
        var n = 0;
        (arr || []).forEach(function (r) {
            var c = r && r.celdas;
            if (Array.isArray(c) && String(c[COL_AUDITORIA] || '').trim()) n += 1;
        });
        return n;
    }

    function respaldarSiPierdeAuditoria(nuevoArr, opts) {
        if (opts && opts.permitirReducirAuditoria) return;
        try {
            var prev = leerJson();
            var prevAud = contarConAuditoria(prev);
            var nuevoAud = contarConAuditoria(nuevoArr);
            if (prevAud > 0 && nuevoAud < prevAud) {
                localStorage.setItem(KEY_BACKUP_AUD, JSON.stringify({
                    guardadoEn: Date.now(),
                    prevAuditoria: prevAud,
                    nuevoAuditoria: nuevoAud,
                    filas: prev
                }));
            }
        } catch (e) { /* ignore */ }
    }

    /**
     * Guarda Compras en localStorage.
     * opts.silencioso = true: NO actualiza obebe_compras_ts_v1 ni dispara subida a la nube
     * (evita que semillas o limpiezas locales pisen datos reales guardados en Supabase).
     */
    function guardar(arr, opts) {
        opts = opts || {};
        try {
            var lista = arr || [];
            respaldarSiPierdeAuditoria(lista, opts);
            localStorage.setItem(KEY, JSON.stringify(lista));
            if (!opts.silencioso) {
                localStorage.setItem(KEY_TS, String(Date.now()));
                if (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.notifyComprasSaved) {
                    ObebeAdminModulosCloud.notifyComprasSaved();
                }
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
        /* No inflar actualizadoEn=0 con Date.now(): las semillas tienen 0/1 para perder contra ediciones reales. */
        var ts = row.actualizadoEn != null ? (Number(row.actualizadoEn) || 0) : 0;
        var editMan = Number(row.editadoManualEn) || 0;
        var out = {
            id: row.id || uid(),
            celdas: celdas,
            actualizadoEn: ts,
            earlyAccess: !!row.earlyAccess,
            earlyAccessEn: row.earlyAccessEn || null,
            earlyAccessSuspendidoPorPedido: !!row.earlyAccessSuspendidoPorPedido,
            mayoreoPublicarPendiente: !!row.mayoreoPublicarPendiente,
            mayoreoPublicarPendienteEn: row.mayoreoPublicarPendienteEn || null,
            apartadoManual: apartadoManual,
            enTienda: !!row.enTienda,
            enTiendaEn: row.enTiendaEn || null
        };
        if (editMan > 0) out.editadoManualEn = editMan;
        return out;
    }

    function getAll() {
        return leerJson().map(normalizar);
    }

    function reemplazar(arr, opts) {
        guardar((arr || []).map(normalizar), opts);
        return getAll();
    }

    function leerBorradasLocal() {
        try {
            var raw = localStorage.getItem(KEY_DELETED);
            var o = raw ? JSON.parse(raw) : {};
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function marcarEliminadas(ids) {
        var list = Array.isArray(ids) ? ids : [ids];
        if (!list.length) return;
        var map = leerBorradasLocal();
        var now = Date.now();
        list.forEach(function (id) {
            var k = String(id || '').trim();
            if (!k) return;
            map[k] = now;
            if (global.ObebeAdminModulosCloud && ObebeAdminModulosCloud.marcarCompraBorrada) {
                ObebeAdminModulosCloud.marcarCompraBorrada(k, now);
            }
        });
        try {
            localStorage.setItem(KEY_DELETED, JSON.stringify(map));
        } catch (e) { /* ignore */ }
    }

    function refsPublicadasLocal() {
        try {
            var raw = localStorage.getItem('obebe_compras_refs_publicadas_v1');
            var o = raw ? JSON.parse(raw) : {};
            return o && typeof o === 'object' ? o : {};
        } catch (e) {
            return {};
        }
    }

    function absorberDetectadas(lista) {
        lista = lista || (global.OBEBE_COMPRAS_DETECTADAS || []);
        if (!Array.isArray(lista) || !lista.length) return 0;
        var todos = getAll();
        var refs = {};
        var idsExistentes = {};
        var publicadas = refsPublicadasLocal();
        var borradas = leerBorradasLocal();
        todos.forEach(function (r) {
            var ref = String(r.celdas[0] || '').trim();
            if (ref) refs[ref] = true;
            if (r.id) idsExistentes[r.id] = true;
        });
        var n = 0;
        lista.forEach(function (row) {
            var norm = normalizar(row);
            var ref = String(norm.celdas[0] || '').trim();
            if (!ref || refs[ref] || idsExistentes[norm.id] || publicadas[ref]) return;
            if (borradas[norm.id]) return;
            refs[ref] = true;
            idsExistentes[norm.id] = true;
            /* Semilla estática: actualizadoEn = 1 para que cualquier edición real en la nube le gane. */
            norm.actualizadoEn = 1;
            todos.push(norm);
            n += 1;
        });
        /* Silencioso: absorber el archivo compras-detectadas.js NO debe pisar Supabase antes del sync. */
        if (n) guardar(todos, { silencioso: true });
        return n;
    }

    function leerRespaldoAuditoria() {
        try {
            var raw = localStorage.getItem(KEY_BACKUP_AUD);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    global.ObebeComprasStore = {
        getAll: getAll,
        reemplazar: reemplazar,
        absorberDetectadas: absorberDetectadas,
        guardar: guardar,
        marcarEliminadas: marcarEliminadas,
        leerBorradasLocal: leerBorradasLocal,
        leerRespaldoAuditoria: leerRespaldoAuditoria
    };
})(window);
