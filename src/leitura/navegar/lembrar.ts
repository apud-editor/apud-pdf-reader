// VOLTAR AO LUGAR E AO TAMANHO em que a pessoa parou, e ir guardando onde ela está. Uma chamada por PDF aberto.
//
// Quem escolheu começar pela primeira página, nas Configurações, volta só ao tamanho. O lugar continua guardado: enquanto
// a pessoa não anda, vale o antigo, e "Continuar a ler" leva a ele.
import { escolhas } from "../../configuracoes/escolhas.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { continuarDaqui, ouvirAbas, vaiContinuar } from "../../moldura/abas.ts";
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
  const ondeParou = parada && lugarDe(parada, pdf.paginas);
  /** Está no começo por escolha, e ainda não andou. */
  let noComeco = !!ondeParou && escolhas.ler().comecar === "primeira" && !vaiContinuar(caminho);
  const alvo = () => (noComeco ? { lugar: { pagina: 1 }, ida: {} } : ondeParou);
  let vistoNoComeco: ReturnType<typeof comandos.vista> | undefined;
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
    if (noComeco && parada) {
      const antes = vistoNoComeco;
      vistoNoComeco = comandos.vista();
      // Aumentar a página também mexe no alto da janela, e não é andar.
      const andou = pagina > 1 || (!!antes && antes.zoom === vistoNoComeco.zoom && (antes.lugar.x !== l.x || antes.lugar.y !== l.y));
      if (!andou) return guardarParada({ ...(paradaDe(caminho) ?? parada), nome, paginas: pdf.paginas, zoom, ajuste, quando: new Date().toISOString() });
      noComeco = false;
      // Daqui em diante, abrir de novo é voltar ao lugar.
      continuarDaqui(caminho);
    }
    const lugar = { pagina: l.pagina, ...(numero(l.x) && { x: l.x }), ...(numero(l.y) && { y: l.y }) };
    guardarParada({ caminho, nome, paginas: pdf.paginas, pagina, lugar, zoom, ajuste, quando: new Date().toISOString() });
  };

  const volta = () => {
    if (fase !== "voltando") return;
    const para = alvo();
    if (parada && para) {
      if (parada.ajuste === "largura") comandos.ajustarLargura();
      else if (parada.ajuste === "pagina") comandos.paginaInteira();
      else if (numero(parada.zoom)) comandos.mudarZoom(parada.zoom);
      // O tamanho mexeu no alto da janela: agora, sim, o ponto exato.
      comandos.irPara(para.lugar, para.ida);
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
  // "Continuar a ler" num PDF que já está aberto no começo.
  const pararDeOuvirAsAbas = ouvirAbas(() => {
    if (!noComeco || !vaiContinuar(caminho)) return;
    noComeco = false;
    comandos.irPara(ondeParou!.lugar, ondeParou!.ida);
  });
  // Já vai para lá: a mesa começa pela página certa, sem mostrar a primeira.
  const primeiro = alvo();
  if (primeiro) comandos.irPara(primeiro.lugar, primeiro.ida);

  window.addEventListener("pagehide", guarda);
  return () => {
    parar();
    pararDeOuvirAsAbas();
    window.removeEventListener("pagehide", guarda);
    guarda();
    fase = "esperando";
  };
}
