/* Analytics: Microsoft Clarity (heatmaps, session replays) + Google Analytics 4 (traffic, conversions).
   Both load only when their IDs are set in assets/contact.js. No names or phone numbers are ever sent. */
const Analytics = (() => {
  const C = (typeof CONTACT !== 'undefined' && CONTACT) || {};
  const ga = /^G-[A-Z0-9]+$/.test(C.ga4Id || '') ? C.ga4Id : '';
  const cl = /^[a-z0-9]{6,20}$/i.test(C.clarityId || '') ? C.clarityId : '';

  if (ga) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', ga, { allow_google_signals: false });
    const s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ga;
    document.head.appendChild(s);
  }
  if (cl) {
    (function (c, l, a, r, i, t, y) {
      c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = 'https://www.clarity.ms/tag/' + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, 'clarity', 'script', cl);
  }

  const once = new Set();
  function track(name, params, onlyOnce) {
    if (onlyOnce) { if (once.has(name)) return; once.add(name); }
    try {
      if (ga) window.gtag('event', name, params || {});
      if (cl) window.clarity('event', name);
    } catch (_) {}
  }
  /** Attach a label to the current visit in Clarity (e.g. the order number) so its replay can be found. */
  function tag(key, value) { try { if (cl) window.clarity('set', key, String(value)); } catch (_) {} }
  return { track, tag, enabled: !!(ga || cl) };
})();
