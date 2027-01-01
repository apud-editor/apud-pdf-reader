// "COPIAR TUDO": o trecho, a página, o comentário e as respostas, com o nome de quem escreveu. Vai como texto simples e com formatação.
import { comONome, quemEscreveu } from "../conversas.ts";
import { GRIFO } from "./cores.ts";
import { escrito, paginasDo, type Parte } from "./escolhidas.ts";

export const comoTexto = (partes: readonly Parte[]): string =>
  partes
    .flatMap((p) => p.itens)
    .map((item) => {
      const { principal, comentario } = escrito(item);
      return [`${principal}${paginasDo(item)}`, comentario, ...item.respostas.map(comONome)].filter(Boolean).join("\n");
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
      const respostas = item.respostas.map((r) => `<p style="margin:2pt 0 0 36pt"><b>${emHtml(quemEscreveu(r))}:</b> ${emHtml(r.texto.trim())}</p>`).join("");
      return `<p style="margin:12pt 0 0">${trecho}${paginasDo(item)}</p>${embaixo}${respostas}`;
    })
    .join("");
