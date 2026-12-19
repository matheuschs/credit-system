// aplica o tema salvo (ou o do sistema) antes da página aparecer, para não piscar
(function () {
  var theme;
  try { theme = localStorage.getItem('theme'); } catch (e) { theme = null; }
  if (theme !== 'light' && theme !== 'dark') theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
}());
