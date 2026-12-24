// VOLTAR AO LUGAR E AO TAMANHO em que a pessoa parou, e ir guardando onde ela está. Uma chamada por PDF aberto.
import type { Leitura } from "../../encaixes/index.ts";
import { comandosDe } from "../comandos.ts";
import { mesaDe } from "../mesa.ts";
import { guardarParada, paradaDe, type Parada } from "../onde-parou.ts";

/** Enquanto a pessoa rola, guarda no máximo uma vez a cada tanto. O último lugar sempre fica. */
export const ESPERA = 1000;

const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Para onde ir. Se o PDF mudou e a página não existe mais, a última. */
function lugarDe(p: Parada, paginas: number) {
  const { pagina, x, y } = p.lugar;
  if (!numero(pagina) || pagina < 1) return null;
  if (pagina > paginas) return { lugar: { pagina: paginas }, ida: {} };
  return { lugar: { pagina, ...(numero(x) && { x }), ...(numero(y) && { y }) }, ida: { folga: 0 } };
}

/** Chame antes de as folhas entrarem na tela. Devolve como parar; ao parar, guarda o lugar pela última vez. */
export function lembrarOndeParou(leitura: Pick<Leitura, "pdf" | "caminho" | "nome">): () => void {
  const { caminho, nome, pdf } = leitura;
  const comandos = comandosDe(leitura);
  const parada = paradaDe(caminho);
  const alvo = parada && lugarDe(parada, pdf.paginas);
  let fase: "esperando" | "voltando" | "lendo" = "esperando";
  let relogio: ReturnType<typeof setTimeout> | undefined;

  const guarda = () => {
    clearTimeout(relogio);
    relogio = undefined;
    // Antes de as folhas aparecerem, a vista diz "página 1": guardá-la apagaria o lugar certo.
    if (fase !== "lendo") return;
    const { pagina, lugar: l, letra } = comandos.vista();
    // No "Só o texto" o tamanho é o da letra, que é igual para todos os PDFs. O desta folha é o que ela tinha.
    const { zoom, ajuste } = letra ? mesaDe(pdf).vista() : comandos.vista();
    const lugar = { pagina: l.pagina, ...(numero(l.x) && { x: l.x }), ...(numero(l.y) && { y: l.y }) };
    guardarParada({ caminho, nome, paginas: pdf.paginas, pagina, lugar, zoom, ajuste, quando: new Date().toISOString() });
  };

  const volta = () => {
    if (fase !== "voltando") return;
    if (parada && alvo) {
      if (parada.ajuste === "largura") comandos.ajustarLargura();
      else if (parada.ajuste === "pagina") comandos.paginaInteira();
      else if (numero(parada.zoom)) comandos.mudarZoom(parada.zoom);
      // O tamanho mexeu no alto da janela: agora, sim, o ponto exato.
      comandos.irPara(alvo.lugar, alvo.ida);
    }
    fase = "lendo";
    guarda();
  };

  const parar = comandos.ouvir(() => {
    if (fase === "lendo") relogio ??= setTimeout(guarda, ESPERA);
    else if (fase === "esperando") {
      // A primeira notícia chega quando as folhas já têm onde ficar. O tamanho só vale depois disso, e a mesa ainda está
      // no meio da conta dela: espera ela acabar. Tudo cabe antes de a tela ser pintada.
      fase = "voltando";
      queueMicrotask(volta);
    }
  });
  // Já vai para lá: a mesa começa pela página certa, sem mostrar a primeira.
  if (alvo) comandos.irPara(alvo.lugar, alvo.ida);

  window.addEventListener("pagehide", guarda);
  return () => {
    parar();
    window.removeEventListener("pagehide", guarda);
    guarda();
    fase = "esperando";
  };
}
