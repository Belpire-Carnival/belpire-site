// Runs in <head>, before the page paints, so the intro can cover it from the first frame. The intro plays
// once per browser tab session, never under reduced motion, and the page works fine if this never runs.
(function () {
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (sessionStorage.getItem('family.intro.seen')) return;
    sessionStorage.setItem('family.intro.seen', '1');
    document.documentElement.classList.add('intro-on');
  } catch (e) { /* storage blocked: skip the intro */ }
})();
