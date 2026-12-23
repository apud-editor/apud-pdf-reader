/**
 * O contorno do foco nas folhas é só para quem chega pelo Tab: um PDF que abriu, um clique ou a volta para a aba dão o
 * foco sem ele, senão a leitura ficaria com uma moldura preta em volta. Quem o desenha é o `data-pelo-tab`.
 */
export function contornoSoPeloTab(el: HTMLElement): () => void {
  const parar = new AbortController();
  const { signal } = parar;
  let foiTab = false;
  const tira = () => void delete el.dataset.peloTab;
  window.addEventListener("keydown", (e) => void (foiTab = e.key === "Tab" && !e.ctrlKey && !e.altKey), { signal, capture: true });
  window.addEventListener("pointerdown", () => ((foiTab = false), tira()), { signal, capture: true });
  el.addEventListener("focus", () => void (foiTab && (el.dataset.peloTab = "")), { signal });
  el.addEventListener("blur", tira, { signal });
  return () => parar.abort();
}
