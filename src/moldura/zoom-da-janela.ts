// A JANELA NÃO SE AMPLIA. Para a pinça do touchpad chegar à página, o WebView2 precisa estar com o zoom ligado
// (`zoomHotkeysEnabled`, no tauri.conf.json), e isso liga junto o zoom do programa inteiro. Aqui ele se cala: quem
// aumenta é só o PDF, por quem já ouve a roda e o teclado na leitura.

const DO_ZOOM = new Set(["+", "=", "-", "_", "0"]);
// Com Alt é outra coisa: o AltGr, que escreve "§", chega como Ctrl e Alt.
const doZoom = (e: KeyboardEvent) => e.ctrlKey && !e.altKey && DO_ZOOM.has(e.key);

export function travarOZoomDaJanela(): () => void {
  const parar = new AbortController();
  const { signal } = parar;

  // A pinça chega como roda com Ctrl. O evento segue o caminho dele: as folhas e o "Só o texto" continuam a ouvi-lo.
  window.addEventListener("wheel", (e) => void (e.ctrlKey && e.preventDefault()), { signal, capture: true, passive: false });

  const cala = (e: KeyboardEvent) => void (doZoom(e) && e.preventDefault());
  const antesDeTodos = (e: KeyboardEvent) => {
    // Tem de ser o último a ouvir: quem usa o atalho no programa desiste se ele já vier calado. Por isso ele volta para o
    // fim da fila a cada tecla.
    window.removeEventListener("keydown", cala);
    window.addEventListener("keydown", cala, { signal });
    if (!doZoom(e)) return;
    // Quem para a tecla no caminho (um menu, uma janela, um campo) não deixaria que ela chegasse ao fim da fila.
    const para = e.stopPropagation;
    e.stopPropagation = () => {
      e.preventDefault();
      para.call(e);
    };
  };
  window.addEventListener("keydown", antesDeTodos, { signal, capture: true });

  // Na tela de toque: o dedo rola, e a pinça não amplia a janela.
  const raiz = document.documentElement.style;
  raiz.touchAction = "pan-x pan-y";

  return () => {
    parar.abort();
    raiz.touchAction = "";
  };
}
