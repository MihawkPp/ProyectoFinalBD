/* global document, matchMedia */
// Aplica el tema antes de pintar para evitar parpadeo (archivo aparte: la CSP no permite scripts en línea).
(function () {
  try {
    var t = localStorage.getItem('tema') || 'sistema';
    var dark = t === 'oscuro' || (t === 'sistema' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('lara', t === 'lara');
  } catch {
    // Sin acceso a localStorage (modo privado estricto): se queda el tema claro.
  }
})();
