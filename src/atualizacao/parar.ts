/**
 * Enquanto se grava e o instalador abre, ninguém muda nada: uma tecla depois da última gravação se perderia. Tirar o foco
 * faz os campos entregarem o que têm. Devolve como soltar, com o foco de volta, para quando a atualização não aconteceu.
 */
export function pararATela(): () => void {
  const foco = document.activeElement;
  if (foco instanceof HTMLElement) foco.blur();
  const jaEstava = document.body.hasAttribute("inert");
  document.body.setAttribute("inert", "");
  // Os atalhos (Ctrl+Z, por exemplo) ouvem a janela inteira, e o `inert` não os cala.
  const parar = new AbortController();
  const cala = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  for (const tipo of ["keydown", "keyup", "paste", "cut", "drop"]) window.addEventListener(tipo, cala, { capture: true, signal: parar.signal });
  return () => {
    parar.abort();
    if (!jaEstava) document.body.removeAttribute("inert");
    if (foco instanceof HTMLElement && foco.isConnected) foco.focus({ preventScroll: true });
  };
}
