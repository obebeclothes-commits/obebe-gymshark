/**
 * Google Analytics 4 — obebe.store
 * Carga diferida: no bloquea el primer pintado (PageSpeed).
 * ID: G-H32BPMR4ZZ
 */
(function (w, d) {
    'use strict';
    var MEASUREMENT_ID = 'G-H32BPMR4ZZ';
    if (!MEASUREMENT_ID || w.__obebeGaIniciado) return;
    w.__obebeGaIniciado = true;

    function iniciar() {
        w.dataLayer = w.dataLayer || [];
        function gtag() {
            w.dataLayer.push(arguments);
        }
        w.gtag = gtag;
        gtag('js', new Date());
        gtag('config', MEASUREMENT_ID, { send_page_view: true });

        var s = d.createElement('script');
        s.async = true;
        s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(MEASUREMENT_ID);
        (d.head || d.documentElement).appendChild(s);
    }

    function programar() {
        if (w.requestIdleCallback) {
            w.requestIdleCallback(iniciar, { timeout: 4000 });
        } else {
            setTimeout(iniciar, 2500);
        }
    }

    if (d.readyState === 'complete') {
        programar();
    } else {
        w.addEventListener('load', programar, { once: true });
    }
})(window, document);
