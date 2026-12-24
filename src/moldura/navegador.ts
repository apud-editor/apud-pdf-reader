// O PROGRAMA NÃO É UM NAVEGADOR. A janela do Windows traz os atalhos e o menu do botão direito dele: recarregar (que
// fecharia todas as abas), procurar e imprimir a própria interface, salvar a página. Aqui eles se calam.

/** Os atalhos do navegador. Quando o programa ganhar um deles (procurar, imprimir), ele continua sendo ouvido. */
const DO_NAVEGADOR = /^(F3|F5|F7|F11|(Ctrl|Shift|Ctrl\+Shift)\+F5|Ctrl\+(Shift\+)?[FGPRS]|Ctrl\+[HJNU])$/;

export function calarONavegador(): () => void {
  const parar = new AbortController();
  const { signal } = parar;
  const cala = (e: KeyboardEvent) => {
    // Com Alt é outra coisa: o AltGr, que escreve letras, chega como Ctrl e Alt.
    if (e.altKey) return;
    const tecla = e.key.length === 1 ? e.key.toUpperCase() : e.key;
    if (DO_NAVEGADOR.test([e.ctrlKey && "Ctrl", e.shiftKey && "Shift", tecla].filter(Boolean).join("+"))) e.preventDefault();
  };
  // Tem de ser o último a ouvir: quem usa o atalho no programa desiste se ele já vier calado. Por isso ele volta para o
  // fim da fila a cada tecla.
  const paraOFim = () => {
    window.removeEventListener("keydown", cala);
    window.addEventListener("keydown", cala, { signal });
  };
  window.addEventListener("keydown", paraOFim, { signal, capture: true });
  // Nos campos de texto e sobre um trecho selecionado o menu fica: é por ele que se cola e se copia.
  const escolheu = (e: Event) => (e.target instanceof Element && e.target.closest("input, textarea")) || getSelection()?.isCollapsed === false;
  window.addEventListener("contextmenu", (e) => !escolheu(e) && e.preventDefault(), { signal });
  return () => parar.abort();
}
