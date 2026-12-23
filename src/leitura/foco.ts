/** Põe o foco sem mostrar o contorno: ele é para quem chega pelo Tab, não para um PDF que abriu ou um clique. */
export function focarSemContorno(el: HTMLElement) {
  if (document.activeElement === el && el.dataset.semContorno === undefined && el.matches(":focus-visible")) return;
  el.dataset.semContorno = "";
  el.addEventListener("blur", () => delete el.dataset.semContorno, { once: true });
  el.focus({ preventScroll: true });
}
