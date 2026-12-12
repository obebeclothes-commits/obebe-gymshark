(function (global) {
    'use strict';

    var pendingResolve = null;
    var dialogMode = 'confirm';
    var boundKey = false;

    function ensureRoot() {
        var root = document.getElementById('adminDialogRoot');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'adminDialogRoot';
        root.className = 'admin-dialog-root admin-hidden';
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML =
            '<div class="admin-dialog-backdrop" data-admin-dialog-dismiss="1"></div>' +
            '<div class="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="adminDialogTitle" aria-describedby="adminDialogMessage">' +
            '<div class="admin-dialog-icon" id="adminDialogIcon" aria-hidden="true"></div>' +
            '<h3 class="admin-dialog-title" id="adminDialogTitle"></h3>' +
            '<p class="admin-dialog-message" id="adminDialogMessage"></p>' +
            '<div class="admin-dialog-actions">' +
            '<button type="button" class="admin-btn admin-btn-ghost" id="adminDialogCancel">Cancelar</button>' +
            '<button type="button" class="admin-btn admin-btn-danger" id="adminDialogConfirm">Eliminar</button>' +
            '</div></div>';
        document.body.appendChild(root);

        root.querySelector('[data-admin-dialog-dismiss]').addEventListener('click', function () {
            close(null);
        });
        document.getElementById('adminDialogCancel').addEventListener('click', function () {
            close(false);
        });
        document.getElementById('adminDialogConfirm').addEventListener('click', function () {
            close(dialogMode === 'alert' ? undefined : true);
        });

        if (!boundKey) {
            boundKey = true;
            document.addEventListener('keydown', function (ev) {
                if (ev.key === 'Escape' && pendingResolve) close(null);
            });
        }
        return root;
    }

    function close(result) {
        var root = document.getElementById('adminDialogRoot');
        if (!root) return;
        root.classList.add('admin-hidden');
        root.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('admin-dialog-open');
        var fn = pendingResolve;
        pendingResolve = null;
        dialogMode = 'confirm';
        if (fn) fn(result);
    }

    function openDialog(opts, mode) {
        opts = opts || {};
        dialogMode = mode;
        var root = ensureRoot();
        var variant = opts.variant || (mode === 'alert' ? 'warn' : 'danger');
        var iconEl = document.getElementById('adminDialogIcon');
        var titleEl = document.getElementById('adminDialogTitle');
        var msgEl = document.getElementById('adminDialogMessage');
        var btnCancel = document.getElementById('adminDialogCancel');
        var btnConfirm = document.getElementById('adminDialogConfirm');

        iconEl.className = 'admin-dialog-icon admin-dialog-icon--' + variant;
        iconEl.textContent = variant === 'danger' ? '🗑' : '!';
        titleEl.textContent = opts.title || (mode === 'alert' ? 'Aviso' : '¿Confirmar?');
        msgEl.textContent = opts.message || '';

        if (mode === 'alert') {
            btnCancel.classList.add('admin-hidden');
            btnConfirm.textContent = opts.confirmText || 'Entendido';
            btnConfirm.className = 'admin-btn admin-btn-primary';
        } else {
            btnCancel.classList.remove('admin-hidden');
            btnCancel.textContent = opts.cancelText || 'Cancelar';
            btnConfirm.textContent = opts.confirmText || 'Confirmar';
            btnConfirm.className = 'admin-btn ' + (
                opts.confirmSuccess ? 'admin-btn-success' :
                (variant === 'danger' ? 'admin-btn-danger' : 'admin-btn-primary')
            );
            btnCancel.className = 'admin-btn ' + (opts.cancelDanger ? 'admin-btn-danger' : 'admin-btn-ghost');
        }

        return new Promise(function (resolve) {
            pendingResolve = resolve;
            root.classList.remove('admin-hidden');
            root.setAttribute('aria-hidden', 'false');
            document.body.classList.add('admin-dialog-open');
            (mode === 'alert' ? btnConfirm : btnCancel).focus();
        });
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

    function bindMostrarPassword(inputId, toggleId) {
        var passInp = document.getElementById(inputId);
        var passToggle = document.getElementById(toggleId);
        if (!passToggle || !passInp) return;
        passToggle.innerHTML = svgIconoPassword(false);
        passToggle.onclick = function () {
            var mostrar = passInp.type === 'password';
            passInp.type = mostrar ? 'text' : 'password';
            passToggle.setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
            passToggle.setAttribute('title', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
            passToggle.innerHTML = svgIconoPassword(mostrar);
        };
    }

    function confirm(opts) {
        return openDialog(opts, 'confirm');
    }

    function alert(opts) {
        if (typeof opts === 'string') opts = { message: opts };
        return openDialog(opts, 'alert');
    }

    function confirmPassword(opts) {
        opts = opts || {};
        var root = ensureRoot();
        var msgEl = document.getElementById('adminDialogMessage');
        var titleEl = document.getElementById('adminDialogTitle');
        var btnCancel = document.getElementById('adminDialogCancel');
        var btnConfirm = document.getElementById('adminDialogConfirm');
        var iconEl = document.getElementById('adminDialogIcon');

        iconEl.className = 'admin-dialog-icon admin-dialog-icon--danger';
        iconEl.textContent = '🔒';
        titleEl.textContent = opts.title || 'Confirmar con contraseña OBEBE';
        msgEl.innerHTML = '<span class="admin-dialog-message-plain">' +
            String(opts.message || 'Para eliminar artículos del inventario.') + '</span>' +
            '<div class="admin-field admin-dialog-pw-field">' +
            '<label for="adminDialogPasswordInput">Contraseña</label>' +
            '<div class="admin-password-field">' +
            '<input type="password" id="adminDialogPasswordInput" autocomplete="current-password" class="admin-dialog-pw-input">' +
            '<button type="button" id="adminDialogPasswordToggle" class="admin-password-toggle" aria-label="Mostrar contraseña" title="Mostrar contraseña"></button>' +
            '</div></div><p id="adminDialogPasswordError" class="admin-login-error" role="alert"></p>';

        btnCancel.classList.remove('admin-hidden');
        btnCancel.textContent = opts.cancelText || 'Cancelar';
        btnConfirm.textContent = opts.confirmText || 'Eliminar';
        btnConfirm.className = 'admin-btn admin-btn-danger';

        function finishDialog() {
            root.classList.add('admin-hidden');
            root.setAttribute('aria-hidden', 'true');
            document.body.classList.remove('admin-dialog-open');
            msgEl.textContent = '';
            pendingResolve = null;
        }

        return new Promise(function (resolve) {
            function onCancel() {
                finishDialog();
                resolve(null);
            }
            function onConfirm() {
                var errEl = document.getElementById('adminDialogPasswordError');
                var input = document.getElementById('adminDialogPasswordInput');
                var pw = input ? input.value : '';
                if (!global.ObebeAdminAuth || typeof ObebeAdminAuth.verificarPasswordActual !== 'function') {
                    if (errEl) errEl.textContent = 'No se pudo verificar la sesión.';
                    return;
                }
                var btnOk = document.getElementById('adminDialogPasswordOk');
                if (btnOk) btnOk.disabled = true;
                ObebeAdminAuth.verificarPasswordActual(pw).then(function (ok) {
                    if (btnOk) btnOk.disabled = false;
                    if (!ok) {
                        if (errEl) errEl.textContent = 'Contraseña incorrecta.';
                        if (input) input.focus();
                        return;
                    }
                    finishDialog();
                    resolve(true);
                }).catch(function () {
                    if (btnOk) btnOk.disabled = false;
                    if (errEl) errEl.textContent = 'No se pudo verificar la contraseña.';
                });
            }
            pendingResolve = function (confirmed) {
                if (confirmed) onConfirm();
                else onCancel();
            };
            root.classList.remove('admin-hidden');
            root.setAttribute('aria-hidden', 'false');
            document.body.classList.add('admin-dialog-open');
            bindMostrarPassword('adminDialogPasswordInput', 'adminDialogPasswordToggle');
            var inputFocus = document.getElementById('adminDialogPasswordInput');
            if (inputFocus) inputFocus.focus();
        });
    }

    function hoyIsoLocal() {
        var d = new Date();
        var m = String(d.getMonth() + 1);
        var dd = String(d.getDate());
        return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (dd.length < 2 ? '0' + dd : dd);
    }

    function hoyDmyLocal() {
        var iso = hoyIsoLocal().split('-');
        return iso[2] + '/' + iso[1] + '/' + iso[0];
    }

    /** Valida dd/mm/aaaa (fecha real). Devuelve el texto normalizado o ''. */
    function normalizarDmy(txt) {
        var m = String(txt || '').trim().match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
        if (!m) return '';
        var d = parseInt(m[1], 10);
        var mes = parseInt(m[2], 10);
        var a = parseInt(m[3], 10);
        var dt = new Date(a, mes - 1, d);
        if (dt.getFullYear() !== a || dt.getMonth() !== mes - 1 || dt.getDate() !== d) return '';
        return (d < 10 ? '0' + d : String(d)) + '/' + (mes < 10 ? '0' + mes : String(mes)) + '/' + a;
    }

    /** Pide una fecha. Resuelve 'dd/mm/aaaa' o null si cancelan. */
    function pedirFecha(opts) {
        opts = opts || {};
        var root = ensureRoot();
        var msgEl = document.getElementById('adminDialogMessage');
        var titleEl = document.getElementById('adminDialogTitle');
        var btnCancel = document.getElementById('adminDialogCancel');
        var btnConfirm = document.getElementById('adminDialogConfirm');
        var iconEl = document.getElementById('adminDialogIcon');

        dialogMode = 'confirm';
        iconEl.className = 'admin-dialog-icon admin-dialog-icon--ok';
        iconEl.textContent = '📅';
        titleEl.textContent = opts.title || 'Fecha';
        msgEl.innerHTML = '<span class="admin-dialog-message-plain" id="adminDialogFechaMsg"></span>' +
            '<div class="admin-field admin-dialog-pw-field">' +
            '<label for="adminDialogFechaInput" id="adminDialogFechaLabel"></label>' +
            '<input type="date" id="adminDialogFechaInput" class="admin-dialog-pw-input" ' +
            'autocomplete="off" required>' +
            '</div><p id="adminDialogFechaError" class="admin-login-error" role="alert"></p>';
        document.getElementById('adminDialogFechaMsg').textContent = opts.message || '';
        document.getElementById('adminDialogFechaLabel').textContent = opts.label || 'Fecha';
        var input = document.getElementById('adminDialogFechaInput');
        /* Calendario nativo: se abre al tocar el campo. Internamente es ISO; se devuelve dd/mm/aaaa. */
        var valorIni = String(opts.valorInicial || '').trim();
        var mIni = valorIni.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        input.value = mIni
            ? mIni[3] + '-' + (mIni[2].length < 2 ? '0' : '') + mIni[2] + '-' + (mIni[1].length < 2 ? '0' : '') + mIni[1]
            : hoyIsoLocal();
        input.onclick = function () {
            try { if (input.showPicker) input.showPicker(); } catch (e) { /* ignore */ }
        };
        input.onkeydown = function (ev) {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                document.getElementById('adminDialogConfirm').click();
            }
        };

        btnCancel.classList.remove('admin-hidden');
        btnCancel.textContent = opts.cancelText || 'Cancelar';
        btnCancel.className = 'admin-btn admin-btn-ghost';
        btnConfirm.textContent = opts.confirmText || 'Aceptar';
        btnConfirm.className = 'admin-btn admin-btn-success';

        return new Promise(function (resolve) {
            function mostrar() {
                root.classList.remove('admin-hidden');
                root.setAttribute('aria-hidden', 'false');
                document.body.classList.add('admin-dialog-open');
            }
            function alCerrar(confirmado) {
                if (confirmado !== true) {
                    msgEl.textContent = '';
                    resolve(null);
                    return;
                }
                var mIso = String(input.value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
                var v = mIso ? normalizarDmy(mIso[3] + '/' + mIso[2] + '/' + mIso[1]) : '';
                if (!v) {
                    var errEl = document.getElementById('adminDialogFechaError');
                    if (errEl) errEl.textContent = 'Elige una fecha válida en el calendario.';
                    pendingResolve = alCerrar;
                    mostrar();
                    input.focus();
                    return;
                }
                msgEl.textContent = '';
                resolve(v);
            }
            pendingResolve = alCerrar;
            mostrar();
            input.focus();
        });
    }

    var busyN = 0;
    var busyHideTimer = null;

    function ensureBusyRoot() {
        var root = document.getElementById('adminBusyRoot');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'adminBusyRoot';
        root.className = 'admin-busy-root admin-hidden';
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML =
            '<div class="admin-busy-backdrop"></div>' +
            '<div class="admin-busy-card" role="status" aria-live="polite">' +
            '<div class="admin-busy-spinner" aria-hidden="true"></div>' +
            '<p id="adminBusyText">Cargando…</p></div>';
        document.body.appendChild(root);
        return root;
    }

    function mostrarOcupado(mensaje) {
        if (busyHideTimer) {
            clearTimeout(busyHideTimer);
            busyHideTimer = null;
        }
        busyN += 1;
        var root = ensureBusyRoot();
        var txt = document.getElementById('adminBusyText');
        if (txt) txt.textContent = mensaje || 'Cargando…';
        root.classList.remove('admin-hidden');
        root.setAttribute('aria-hidden', 'false');
        document.body.classList.add('admin-busy-open');
    }

    function forzarOcultarOcupado() {
        if (busyHideTimer) {
            clearTimeout(busyHideTimer);
            busyHideTimer = null;
        }
        busyN = 0;
        var root = document.getElementById('adminBusyRoot');
        if (root) {
            root.classList.add('admin-hidden');
            root.setAttribute('aria-hidden', 'true');
        }
        document.body.classList.remove('admin-busy-open');
    }

    function ocultarOcupado() {
        busyN = Math.max(0, busyN - 1);
        if (busyN > 0) return;
        busyHideTimer = setTimeout(function () {
            busyHideTimer = null;
            if (busyN > 0) return;
            var root = document.getElementById('adminBusyRoot');
            if (!root) return;
            root.classList.add('admin-hidden');
            root.setAttribute('aria-hidden', 'true');
            document.body.classList.remove('admin-busy-open');
        }, 160);
    }

    function mientras(promesa, mensaje) {
        mostrarOcupado(mensaje);
        return Promise.resolve(promesa).then(function (v) {
            ocultarOcupado();
            return v;
        }, function (err) {
            ocultarOcupado();
            throw err;
        });
    }

    global.ObebeAdminDialog = {
        confirm: confirm,
        alert: alert,
        confirmPassword: confirmPassword,
        pedirFecha: pedirFecha,
        mostrarOcupado: mostrarOcupado,
        ocultarOcupado: ocultarOcupado,
        forzarOcultarOcupado: forzarOcultarOcupado,
        mientras: mientras
    };
})(window);
