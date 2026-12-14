(function (global) {
    'use strict';

    /**
     * OBEBE · Mayoreo · Crear usuario mayoreo.
     * Crea clientes de mayoreo con el mismo panel que NATY (inventario, pedidos, ventas, clientes),
     * con datos aislados por cliente. Toda la seguridad real vive en la Edge Function admin-api:
     * solo un admin autenticado puede crear/activar/cambiar claves, y se reconfirma su contraseña.
     */

    var raiz = null;
    var usuarios = [];
    var cargando = false;
    var mensajeLista = '';

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function api(action, payload) {
        return global.ObebeAdminBackend.callAdminApi(action, payload || {});
    }

    function slugCliente(texto) {
        return String(texto || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '');
    }

    function claveValida(c) {
        return /^[a-z0-9]{2,24}$/.test(c);
    }

    function emailValido(e) {
        return /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(e) && e.length <= 120;
    }

    function errorPassword(p) {
        if (p.length < 10) return 'La contraseña debe tener al menos 10 caracteres.';
        if (p.length > 72) return 'La contraseña no puede pasar de 72 caracteres.';
        if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return 'La contraseña debe incluir letras y números.';
        return '';
    }

    function generarPassword() {
        var letras = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
        var digitos = '23456789';
        var todo = letras + digitos;
        var buf = new Uint32Array(16);
        global.crypto.getRandomValues(buf);
        var out = [];
        for (var i = 0; i < 14; i++) out.push(todo.charAt(buf[i] % todo.length));
        /* Garantiza al menos una letra y un número. */
        out[0] = letras.charAt(buf[14] % letras.length);
        out[1] = digitos.charAt(buf[15] % digitos.length);
        return out.sort(function () { return 0.5 - Math.random(); }).join('');
    }

    function fechaCorta(iso) {
        if (!iso) return '—';
        var d = new Date(iso);
        if (isNaN(d.getTime())) return '—';
        return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
    }

    function ojo(id) {
        return '<button type="button" class="admin-password-toggle" data-mu-eye="' + id + '" aria-label="Mostrar contraseña" title="Mostrar/ocultar contraseña">👁</button>';
    }

    /* Campo de contraseña con ojito. readonly hasta enfocar: evita que el navegador autocompleta la contraseña guardada. */
    function campoPass(id, etiqueta, autocomplete, extra) {
        return '<div class="admin-field"><label for="' + id + '">' + etiqueta + '</label>' +
            '<div class="admin-password-field">' +
            '<input id="' + id + '" name="' + id + '" type="password" maxlength="72" autocomplete="' + autocomplete + '" ' +
            'readonly data-mu-quitar-ro="1" required>' + ojo(id) + '</div>' + (extra || '') + '</div>';
    }

    function activarOjos(root) {
        root.querySelectorAll('[data-mu-eye]').forEach(function (b) {
            b.addEventListener('click', function () {
                var inp = root.querySelector('#' + b.getAttribute('data-mu-eye'));
                if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
            });
        });
        root.querySelectorAll('[data-mu-quitar-ro]').forEach(function (inp) {
            function quitar() { inp.removeAttribute('readonly'); }
            inp.addEventListener('focus', quitar);
            inp.addEventListener('pointerdown', quitar);
        });
    }

    function htmlFormulario() {
        return '<div class="admin-panel admin-mu-form-panel">' +
            '<div class="admin-panel-head"><h3>Crear usuario mayoreo</h3></div>' +
            '<form id="adminMuForm" class="admin-vr-modal-body admin-mu-form" autocomplete="off" novalidate>' +
            '<div class="admin-field-row admin-mu-row">' +
            '<div class="admin-field"><label for="adminMuNombre">Nombre del cliente</label>' +
            '<input id="adminMuNombre" type="text" maxlength="40" autocomplete="off" required placeholder="Ej. Juan Pérez"></div>' +
            '<div class="admin-field"><label for="adminMuClave">Clave del cliente</label>' +
            '<input id="adminMuClave" type="text" maxlength="24" autocomplete="off" required placeholder="juanperez"></div>' +
            '<div class="admin-field"><label for="adminMuEmail">Correo de acceso</label>' +
            '<input id="adminMuEmail" type="email" maxlength="120" autocomplete="off" required placeholder="cliente@correo.com"></div>' +
            '</div>' +
            '<div class="admin-field-row admin-mu-row">' +
            campoPass('adminMuPass', 'Contraseña inicial', 'new-password') +
            campoPass('adminMuPass2', 'Repetir contraseña', 'new-password') +
            campoPass('adminMuAdminPass', 'Tu contraseña de administrador', 'new-password') +
            '</div>' +
            '<p class="admin-mu-ayuda admin-muted-text">Mínimo 10 caracteres, con letras y números. ' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" id="adminMuGenerar">Generar segura</button></p>' +
            '<p id="adminMuError" class="admin-login-error admin-mu-error" role="alert"></p>' +
            '<div class="admin-vr-modal-actions admin-mu-actions">' +
            '<button type="submit" class="admin-btn admin-btn-success admin-vr-modal-save" id="adminMuCrear">Crear usuario</button></div>' +
            '</form>' +
            '<div id="adminMuResultado"></div></div>';
    }
    function htmlLista() {
        if (cargando) return '<p class="admin-muted-text" style="padding:1rem">Cargando usuarios…</p>';
        var msg = mensajeLista
            ? '<p class="admin-banner info" style="margin:0.5rem 1rem">' + esc(mensajeLista) + '</p>' : '';
        if (!usuarios.length) {
            return msg + '<p class="admin-muted-text" style="padding:1rem">Aún no hay usuarios de mayoreo.</p>';
        }
        var rows = usuarios.map(function (u) {
            return '<tr>' +
                '<td><strong>' + esc(u.nombre) + '</strong></td>' +
                '<td><code>' + esc(u.clienteKey) + '</code></td>' +
                '<td>' + esc(u.email) + '</td>' +
                '<td>' + (u.activo ? '<span style="color:#3ecf8e;font-weight:600">Activo</span>' :
                    '<span style="color:#f87171;font-weight:600">Desactivado</span>') + '</td>' +
                '<td>' + esc(fechaCorta(u.creadoEn)) + '</td>' +
                '<td class="admin-vr-acciones">' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-mu-pass="' + esc(u.userId) + '">Cambiar contraseña</button> ' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-mu-ver="' + esc(u.userId) + '">Ver contraseña</button> ' +
                '<button type="button" class="admin-btn ' + (u.activo ? 'admin-btn-danger' : 'admin-btn-success') +
                ' admin-btn-sm" data-mu-toggle="' + esc(u.userId) + '">' +
                (u.activo ? 'Desactivar' : 'Activar') + '</button></td></tr>';
        }).join('');
        return msg + '<div class="admin-table-wrap"><table class="admin-table"><thead><tr>' +
            '<th>Cliente</th><th>Clave</th><th>Correo</th><th>Estado</th><th>Creado</th><th></th>' +
            '</tr></thead><tbody>' + rows + '</tbody></table></div>';
    }

    function pintarLista() {
        var box = document.getElementById('adminMuLista');
        if (!box) return;
        box.innerHTML = htmlLista();
        box.querySelectorAll('[data-mu-toggle]').forEach(function (b) {
            b.addEventListener('click', function () { alternarActivo(b.getAttribute('data-mu-toggle')); });
        });
        box.querySelectorAll('[data-mu-ver]').forEach(function (b) {
            b.addEventListener('click', function () { verPassword(b.getAttribute('data-mu-ver')); });
        });
        box.querySelectorAll('[data-mu-pass]').forEach(function (b) {
            b.addEventListener('click', function () { abrirCambioPassword(b.getAttribute('data-mu-pass')); });
        });
    }

    function cargarLista() {
        cargando = true;
        pintarLista();
        return api('listMayoreoUsers').then(function (res) {
            usuarios = (res && res.usuarios) || [];
            mensajeLista = '';
        }).catch(function (err) {
            usuarios = [];
            mensajeLista = 'No se pudo cargar la lista: ' + ((err && err.message) || err) +
                '. Si es la primera vez, despliega admin-api (deploy-admin-api.ps1).';
        }).then(function () {
            cargando = false;
            pintarLista();
            /* OBEBE sincroniza un paquete por cliente registrado. */
            if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.refrescarClientesRegistrados) {
                ObebeAdminMayoreoCloud.refrescarClientesRegistrados().catch(function () { /* ignore */ });
            }
        });
    }

    function alternarActivo(userId) {
        var u = usuarios.filter(function (x) { return x.userId === userId; })[0];
        if (!u) return;
        var nuevo = !u.activo;
        var paso = nuevo
            ? Promise.resolve({ pw: '' })
            : solicitarPasswordInline('Desactivar a ' + u.nombre,
                '<p class="admin-muted-text">No podrá entrar al panel (sus datos se conservan).</p>');
        paso.then(function (r) {
            if (!r) return null;
            return api('setMayoreoUserActive', { userId: userId, active: nuevo, adminPassword: r.pw })
                .then(function () {
                    mensajeLista = u.nombre + (nuevo ? ' activado.' : ' desactivado.');
                    return cargarLista();
                });
        }).catch(function (err) {
            mensajeLista = (err && err.message) || 'No se pudo cambiar el estado.';
            pintarLista();
        });
    }

    /**
     * Modal con contraseña del administrador (se envía al servidor, que la valida contra Supabase Auth).
     * Resuelve { pw, nueva } o null si cancelan.
     */
    function solicitarPasswordInline(titulo, extraHtml, validarNueva) {
        return new Promise(function (resolve) {
            var back = document.createElement('div');
            back.className = 'admin-vr-modal-root';
            back.innerHTML =
                '<div class="admin-vr-modal-backdrop"></div>' +
                '<div class="admin-vr-modal admin-mu-modal" role="dialog" aria-modal="true">' +
                '<div class="admin-vr-modal-head"><h3>' + esc(titulo) + '</h3></div>' +
                '<form class="admin-vr-modal-body" autocomplete="off">' +
                (extraHtml || '') +
                campoPass('adminMuModalAdmin', 'Tu contraseña de administrador', 'new-password') +
                '<p class="admin-login-error" id="adminMuModalErr" role="alert"></p>' +
                '<div class="admin-vr-modal-actions">' +
                '<button type="button" class="admin-btn admin-btn-danger" data-mu-cancel="1">Cancelar</button>' +
                '<button type="submit" class="admin-btn admin-btn-success admin-vr-modal-save">Confirmar</button></div>' +
                '</form></div>';
            document.body.appendChild(back);
            activarOjos(back);
            var gen = back.querySelector('[data-mu-generar]');
            if (gen) {
                gen.addEventListener('click', function () {
                    var p = generarPassword();
                    ['adminMuModalNueva', 'adminMuModalNueva2'].forEach(function (id) {
                        var el = back.querySelector('#' + id);
                        if (el) { el.value = p; el.type = 'text'; }
                    });
                });
            }
            document.body.classList.add('admin-vr-modal-open');
            var input = back.querySelector('#adminMuModalAdmin');
            function cerrar(val) {
                document.body.classList.remove('admin-vr-modal-open');
                if (back.parentNode) back.parentNode.removeChild(back);
                resolve(val);
            }
            back.querySelector('[data-mu-cancel]').addEventListener('click', function () { cerrar(null); });
            back.querySelector('.admin-vr-modal-backdrop').addEventListener('click', function () { cerrar(null); });
            back.querySelector('form').addEventListener('submit', function (ev) {
                ev.preventDefault();
                var errEl = back.querySelector('#adminMuModalErr');
                var pw = input.value;
                if (!pw) { errEl.textContent = 'Escribe tu contraseña.'; return; }
                var nuevaEl = back.querySelector('#adminMuModalNueva');
                var nueva = nuevaEl ? nuevaEl.value : '';
                if (nuevaEl) {
                    var rep = back.querySelector('#adminMuModalNueva2');
                    var e = errorPassword(nueva);
                    if (!e && rep && rep.value !== nueva) e = 'Las contraseñas no coinciden.';
                    if (e) { errEl.textContent = e; return; }
                }
                cerrar({ pw: pw, nueva: nueva });
            });
            var p1 = back.querySelector('#adminMuModalNueva');
            if (p1) p1.focus(); else if (input) input.focus();
        });
    }

    /* Animación de carga global de OBEBE mientras dura la petición. */
    function conCarga(promesa, mensaje) {
        if (global.ObebeAdminDialog && ObebeAdminDialog.mientras) {
            return ObebeAdminDialog.mientras(promesa, mensaje);
        }
        return promesa;
    }

    function mostrarPasswordModal(u, res) {
        var back = document.createElement('div');
        back.className = 'admin-vr-modal-root';
        var pw = res && res.password;
        back.innerHTML =
            '<div class="admin-vr-modal-backdrop"></div>' +
            '<div class="admin-vr-modal admin-mu-modal" role="dialog" aria-modal="true">' +
            '<div class="admin-vr-modal-head"><h3>Contraseña de ' + esc(u.nombre) + '</h3></div>' +
            '<div class="admin-vr-modal-body">' +
            '<p class="admin-muted-text">Correo: <strong>' + esc(u.email) + '</strong></p>' +
            (pw
                ? '<pre id="adminMuPwVista" style="white-space:pre-wrap;user-select:all;text-align:center;margin:0 0 0.9rem;font-size:1rem">' + esc(pw) + '</pre>'
                : '<p class="admin-muted-text">Esta contraseña no está guardada (el usuario se creó antes de esta función). ' +
                  'Usa «Cambiar contraseña» para definir una nueva y poder verla después.</p>') +
            '<div class="admin-vr-modal-actions">' +
            (pw ? '<button type="button" class="admin-btn admin-btn-ghost" data-mu-copiar="1">Copiar</button>' : '') +
            '<button type="button" class="admin-btn admin-btn-success admin-vr-modal-save" data-mu-cerrar="1">Cerrar</button></div>' +
            '</div></div>';
        document.body.appendChild(back);
        document.body.classList.add('admin-vr-modal-open');
        function cerrar() {
            document.body.classList.remove('admin-vr-modal-open');
            if (back.parentNode) back.parentNode.removeChild(back);
        }
        back.querySelector('[data-mu-cerrar]').addEventListener('click', cerrar);
        back.querySelector('.admin-vr-modal-backdrop').addEventListener('click', cerrar);
        var cp = back.querySelector('[data-mu-copiar]');
        if (cp) {
            cp.addEventListener('click', function () {
                if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(pw).then(function () { cp.textContent = 'Copiado'; });
                }
            });
        }
    }

    function verPassword(userId) {
        var u = usuarios.filter(function (x) { return x.userId === userId; })[0];
        if (!u) return;
        solicitarPasswordInline('Ver contraseña de ' + u.nombre, '').then(function (r) {
            if (!r) return null;
            return conCarga(api('getMayoreoUserPassword', { userId: userId, adminPassword: r.pw }), 'Buscando contraseña…').then(function (res) {
                mostrarPasswordModal(u, res);
            });
        }).catch(function (err) {
            mensajeLista = (err && err.message) || 'No se pudo obtener la contraseña.';
            pintarLista();
        });
    }

    function abrirCambioPassword(userId) {
        var u = usuarios.filter(function (x) { return x.userId === userId; })[0];
        if (!u) return;
        var extra =
            campoPass('adminMuModalNueva', 'Nueva contraseña para ' + esc(u.nombre), 'new-password',
                '<small class="admin-muted-text">Mínimo 10 caracteres, con letras y números. ' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-mu-generar="1">Generar segura</button></small>') +
            campoPass('adminMuModalNueva2', 'Repetir nueva contraseña', 'new-password');
        solicitarPasswordInline('Cambiar contraseña', extra).then(function (r) {
            if (!r) return null;
            return conCarga(api('resetMayoreoUserPassword', {
                userId: userId,
                password: r.nueva,
                adminPassword: r.pw
            }), 'Cambiando contraseña…').then(function () {
                mensajeLista = 'Contraseña de ' + u.nombre + ' actualizada. Compártela por un canal seguro.';
                pintarLista();
            });
        }).catch(function (err) {
            mensajeLista = (err && err.message) || 'No se pudo cambiar la contraseña.';
            pintarLista();
        });
    }
    function mostrarResultado(u, password) {
        var box = document.getElementById('adminMuResultado');
        if (!box) return;
        var texto = 'Panel: ' + global.location.origin + '/admin/\nUsuario (correo): ' + u.email +
            '\nContraseña: ' + password;
        box.innerHTML =
            '<div class="admin-banner info" style="margin:1rem">' +
            '<strong>Usuario creado: ' + esc(u.nombre) + '</strong>' +
            '<pre id="adminMuCred" style="white-space:pre-wrap;user-select:all;margin:0.5rem 0">' + esc(texto) + '</pre>' +
            '<p class="admin-muted-text" style="margin:0 0 0.5rem">Guarda o envía estas credenciales ahora: ' +
            'la contraseña no se vuelve a mostrar.</p>' +
            '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" id="adminMuCopiar">Copiar</button></div>';
        var btn = document.getElementById('adminMuCopiar');
        if (btn) {
            btn.addEventListener('click', function () {
                if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(texto).then(function () { btn.textContent = 'Copiado'; });
                }
            });
        }
    }

    function onSubmit(ev) {
        ev.preventDefault();
        var err = document.getElementById('adminMuError');
        var btn = document.getElementById('adminMuCrear');
        function val(id) { return (document.getElementById(id) || {}).value || ''; }
        var nombre = val('adminMuNombre').replace(/\s+/g, ' ').trim();
        var clave = slugCliente(val('adminMuClave') || nombre);
        var email = val('adminMuEmail').trim().toLowerCase();
        var pass = val('adminMuPass');
        var pass2 = val('adminMuPass2');
        var adminPass = val('adminMuAdminPass');
        err.textContent = '';
        if (nombre.length < 2 || nombre.length > 40 || /[<>"`\\]/.test(nombre)) {
            err.textContent = 'Nombre inválido (2 a 40 caracteres, sin símbolos < > " ` \\).';
            return;
        }
        if (!claveValida(clave)) {
            err.textContent = 'La clave debe tener de 2 a 24 letras o números.';
            return;
        }
        if (!emailValido(email)) {
            err.textContent = 'Correo inválido.';
            return;
        }
        var ep = errorPassword(pass);
        if (ep) { err.textContent = ep; return; }
        if (pass !== pass2) { err.textContent = 'Las contraseñas no coinciden.'; return; }
        if (!adminPass) { err.textContent = 'Escribe tu contraseña de administrador.'; return; }
        if (usuarios.some(function (u) { return u.clienteKey === clave; })) {
            err.textContent = 'Ya existe un cliente con la clave "' + clave + '".';
            return;
        }
        ObebeAdminDialog.confirm({
            title: 'Crear usuario',
            message: '¿Estás seguro de crear el usuario de mayoreo "' + nombre + '" (' + email + ')?',
            confirmText: 'Sí, crear',
            cancelText: 'Cancelar',
            variant: 'warn'
        }).then(function (ok) {
            if (!ok) return null;
            return crearUsuario();
        });

        function crearUsuario() {
        if (btn) btn.disabled = true;
        return api('createMayoreoUser', {
            nombre: nombre,
            clienteKey: clave,
            email: email,
            password: pass,
            adminPassword: adminPass
        }).then(function (res) {
            var u = res && res.usuario;
            if (!u) throw new Error('Respuesta inválida del servidor.');
            mostrarResultado(u, pass);
            var form = document.getElementById('adminMuForm');
            if (form) form.reset();
            mensajeLista = 'Usuario ' + u.nombre + ' creado.';
            return cargarLista().then(function () {
                /* Publica de inmediato el early access en el paquete del nuevo cliente. */
                if (global.ObebeAdminMayoreoCloud && ObebeAdminMayoreoCloud.pushMayoreoNatyNow) {
                    ObebeAdminMayoreoCloud.pushMayoreoNatyNow().catch(function () { /* ignore */ });
                }
            });
        }).catch(function (e) {
            err.textContent = (e && e.message) || 'No se pudo crear el usuario.';
        }).then(function () {
            if (btn) btn.disabled = false;
            var ap = document.getElementById('adminMuAdminPass');
            if (ap) ap.value = '';
        });
        }
    }

    function mount(container) {
        raiz = container;
        raiz.innerHTML = htmlFormulario() +
            '<div class="admin-panel" style="margin-top:1rem">' +
            '<div class="admin-panel-head"><h3>Usuarios de mayoreo</h3></div>' +
            '<div id="adminMuLista"></div></div>';
        var nombre = document.getElementById('adminMuNombre');
        var clave = document.getElementById('adminMuClave');
        var claveEditada = false;
        nombre.addEventListener('input', function () {
            if (!claveEditada) clave.value = slugCliente(nombre.value).slice(0, 24);
        });
        clave.addEventListener('input', function () {
            claveEditada = true;
            var s = slugCliente(clave.value).slice(0, 24);
            if (clave.value !== s) clave.value = s;
        });
        var pass = document.getElementById('adminMuPass');
        var pass2 = document.getElementById('adminMuPass2');
        activarOjos(raiz);
        document.getElementById('adminMuGenerar').addEventListener('click', function () {
            var p = generarPassword();
            pass.value = p;
            pass2.value = p;
            pass.type = 'text';
            pass2.type = 'text';
        });
        document.getElementById('adminMuForm').addEventListener('submit', onSubmit);
        cargarLista();
    }

    global.ObebeAdminMayoreoUsuarios = { mount: mount };
})(window);
