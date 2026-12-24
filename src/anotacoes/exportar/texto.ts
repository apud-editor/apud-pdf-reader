// "COPIAR TUDO": o trecho, a página e o comentário. Vai como texto simples e com formatação.
import { GRIFO } from "./cores.ts";
import { escrito, type Item, type Parte } from "./escolhidas.ts";

const pagina = ({ anotacao: { pagina }, ate }: Item) => (pagina === null ? "" : ` (p. ${pagina}${ate === pagina ? "" : `–${ate}`})`);

export const comoTexto = (partes: readonly Parte[]): string =>
  partes
    .flatMap((p) => p.itens)
    .map((item) => {
      const { principal, comentario } = escrito(item);
      return `${principal}${pagina(item)}${comentario && `\n${comentario}`}`;
    })
    .join("\n\n");

const emHtml = (texto: string) =>
  texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r\n?|\n/g, "<br>");

export const comoHtml = (partes: readonly Parte[]): string =>
  partes
    .flatMap((p) => p.itens)
    .map((item) => {
      const a = item.anotacao;
      const { principal, comentario } = escrito(item);
      let trecho = emHtml(principal);
      if (a.tipo === "grifo" && a.cor) trecho = `<span style="background-color:#${GRIFO[a.cor]}">${trecho}</span>`;
      else if (a.tipo === "sublinhado") trecho = `<u>${trecho}</u>`;
      const embaixo = comentario ? `<p style="margin:2pt 0 0 18pt">${emHtml(comentario)}</p>` : "";
      return `<p style="margin:12pt 0 0">${trecho}${pagina(item)}</p>${embaixo}`;
    })
    .join("");
