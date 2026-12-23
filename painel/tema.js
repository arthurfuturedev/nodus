// Escuro ou claro, decidido antes de a página aparecer. Fica num arquivo à parte porque a trava de segurança (CSP) não aceita script dentro do HTML.
// A escolha vale por aparelho. Sem escolha, ou com o armazenamento bloqueado, é escuro.
(() => {
  const CHAVE = 'nodus-tema';
  const COR_DA_BARRA = { escuro: '#0b0e14', claro: '#f5f7fa' }; // a barra do navegador no celular; igual a --tinta em app.css
  const raiz = document.documentElement;

  function aplicar(tema) {
    if (tema === 'claro') raiz.dataset.tema = 'claro';
    else delete raiz.dataset.tema;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COR_DA_BARRA[tema === 'claro' ? 'claro' : 'escuro']);
  }
  function guardado() {
    try {
      return localStorage.getItem(CHAVE);
    } catch {
      return null;
    }
  }

  aplicar(guardado());
  // Outra aba do mesmo aparelho trocou.
  addEventListener('storage', (e) => {
    if (e.key === CHAVE || e.key === null) aplicar(e.newValue);
  });
  window.NODUS_TEMA = {
    atual: () => (raiz.dataset.tema === 'claro' ? 'claro' : 'escuro'),
    mudar(tema) {
      aplicar(tema);
      try {
        localStorage.setItem(CHAVE, tema === 'claro' ? 'claro' : 'escuro');
      } catch {
        // Sem armazenamento: vale até fechar a página.
      }
    },
  };
})();
