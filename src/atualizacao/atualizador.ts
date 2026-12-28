// A ATUALIZAÇÃO DO PROGRAMA: quando procurar, quando avisar e a ordem do que acontece no "Atualizar".
//
// - Procura alguns segundos depois de abrir e, com o programa aberto, uma vez por dia. Se falhar, silêncio: a falha só
//   aparece em Configurações, para quem pediu.
// - Nada se baixa nem se instala sem o clique.
// - Ao atualizar: baixa (a pessoa continua lendo), pergunta o que fazer com os PDFs por salvar, para a tela, grava o que é
//   para gravar e só então instala. Se algo não pode ser gravado, não instala: a pessoa lê por quê, e o programa segue
//   aberto. Quem fecha a pergunta desiste de atualizar agora.
import { emTelaCheia, ouvirTelaCheia } from "../moldura/tela-cheia.ts";
import { avisar, estaAvisando, haAviso, ouvirAvisos, tirarAviso } from "../pecas/Aviso.tsx";
import { criarLoja, type Loja } from "../pecas/loja.ts";
import type { PonteDaAtualizacao } from "../ponte/atualizacao.ts";
import { gravarTudo as gravarOsPdfs, perguntarAntesDeSair } from "../ponte/loja-no-pdf.ts";
import { oQueImpede } from "./impede.ts";
import { pararATela } from "./parar.ts";

export type Estado =
  | { tipo: "parado" }
  | { tipo: "procurando" }
  | { tipo: "em-dia" }
  | { tipo: "falhou" }
  | { tipo: "nova"; versao: string }
  | { tipo: "baixando"; versao: string; porcento: number }
  | { tipo: "fechando"; versao: string };

export interface Atualizador {
  estado: Loja<Estado>;
  /** Procura. `emSilencio`: o programa procurou sozinho, e só fala se houver. */
  procurar(emSilencio?: boolean): Promise<void>;
  atualizar(): Promise<void>;
  /** A tela que mostra a resposta abriu de novo: a da outra vez não vale mais. */
  esquecerAResposta(): void;
  /** Começa a procurar sozinho. Devolve como parar. */
  ligar(): () => void;
}

export const DEPOIS_DE_ABRIR = 8_000;
export const UM_DIA = 24 * 60 * 60 * 1000;
/** De quanto em quanto tempo se vê se já passou um dia: o relógio de espera para quando o computador dorme. */
const OLHAR = 60 * 60 * 1000;

const AVISO = "atualizacao";
const PARADO: Estado = { tipo: "parado" };
/** Um campo que só entrega o que tem ao perder o foco já entregou, e a tela já sabe. */
const ASSENTAR = 50;
/** O aviso do que anda some sozinho em poucos segundos; repeti-lo o mantém. */
const REPETIR = 2_000;
const NAO_GRAVOU = "O que você fez num PDF não foi gravado.";

/** Chama `faz` quando não houver outro aviso na tela, nem um PDF na tela cheia. Devolve como desistir. */
function quandoLivre(faz: () => void): () => void {
  let espera = true;
  const tenta = () => {
    if (!espera || haAviso() || emTelaCheia()) return;
    desistir();
    faz();
  };
  // Quem tirou um aviso pode estar pondo outro no lugar.
  const daquiAPouco = () => queueMicrotask(tenta);
  const parar = [ouvirAvisos(daquiAPouco), ouvirTelaCheia(daquiAPouco)];
  const desistir = () => {
    espera = false;
    parar.forEach((p) => p());
  };
  tenta();
  return desistir;
}

const motivoDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function criarAtualizador(ponte: PonteDaAtualizacao, gravarTudo: () => Promise<boolean> = gravarOsPdfs, perguntar = perguntarAntesDeSair): Atualizador {
  const estado = criarLoja<Estado>(PARADO);
  const mudar = (novo: Estado) => estado.mudar(() => novo);
  const ocupado = () => ["baixando", "fechando"].includes(estado.ler().tipo);

  /** Uma vez por abertura do programa. Quem o fechou acha a versão em Configurações. */
  let avisou = false;
  let desistirDeAvisar: (() => void) | undefined;
  const avisarQueHa = () => {
    if (avisou) return;
    desistirDeAvisar?.();
    desistirDeAvisar = quandoLivre(() => {
      avisou = true;
      avisar({ id: AVISO, texto: "Há uma versão nova do Apud PDF Reader", acoes: [{ nome: "Atualizar", aoClicar: () => void atualizar() }] });
    });
  };

  let ultima = 0;
  async function umaProcura(emSilencio: boolean) {
    if (ocupado()) return;
    const antes = estado.ler();
    if (!emSilencio) mudar({ tipo: "procurando" });
    let versao: string | null;
    try {
      versao = await ponte.procurar();
    } catch (erro) {
      console.warn("procurar atualização:", erro);
      if (!ocupado() && !emSilencio) mudar({ tipo: "falhou" });
      return;
    }
    if (ocupado()) return;
    ultima = Date.now();
    if (versao) {
      mudar({ tipo: "nova", versao });
      if (emSilencio) avisarQueHa();
      return;
    }
    // A versão achada antes pode ter sido retirada: o aviso dela sai.
    desistirDeAvisar?.();
    tirarAviso(AVISO);
    if (!emSilencio) mudar({ tipo: "em-dia" });
    else if (antes.tipo === "nova") mudar(PARADO);
  }
  // Uma procura de cada vez: a que chega espera a de antes.
  let fila = Promise.resolve();
  const procurar = (emSilencio = false) => (fila = fila.then(() => umaProcura(emSilencio)));

  /** O endereço e a assinatura vêm da procura: se o download falhou, talvez já sejam outros. */
  let procurarAntes = false;
  async function procurarDeNovo(): Promise<string> {
    const versao = await ponte.procurar().catch((erro) => {
      console.warn("procurar atualização:", erro);
      throw new Error("confira a internet");
    });
    if (!versao) throw new Error("ela não está mais disponível");
    return versao;
  }

  async function atualizar() {
    const achada = estado.ler();
    if (achada.tipo !== "nova") return;
    let { versao } = achada;
    desistirDeAvisar?.();
    avisou = true;
    // Com o aviso na tela, é nele que a pessoa acompanha; em Configurações, é na linha da versão.
    const dizer = (texto: string) => avisar({ id: AVISO, texto });
    // O que já se baixou não se baixa outra vez: a pessoa resolve o que falta e tenta de novo.
    const desistir = (texto: string) => {
      mudar({ tipo: "nova", versao });
      avisar({ id: AVISO, texto, acoes: [{ nome: "Tentar de novo", aoClicar: () => void atualizar() }] });
    };

    mudar({ tipo: "baixando", versao, porcento: 0 });
    dizer("Baixando a versão nova…");
    const relogio = setInterval(() => estaAvisando(AVISO) && dizer("Baixando a versão nova…"), REPETIR);
    try {
      if (procurarAntes) mudar({ tipo: "baixando", versao: (versao = await procurarDeNovo()), porcento: 0 });
      await ponte.baixar(versao, (porcento) => estado.ler().tipo === "baixando" && mudar({ tipo: "baixando", versao, porcento }));
      procurarAntes = false;
    } catch (erro) {
      procurarAntes = true;
      return desistir(`Não deu para baixar a versão nova: ${motivoDe(erro)}.`);
    } finally {
      clearInterval(relogio);
    }

    mudar({ tipo: "fechando", versao });
    // Já baixou: atrás da pergunta, o aviso diria o contrário.
    tirarAviso(AVISO);
    const resposta = await perguntar();
    if (resposta === "voltou") return mudar({ tipo: "nova", versao });
    if (resposta === "falhou") return desistir(`O programa não foi atualizado. ${oQueImpede() ?? NAO_GRAVOU}`);
    dizer("Fechando para atualizar…");
    const soltarATela = pararATela();
    const soltar = () => {
      soltarATela();
      void resposta.voltar();
    };
    try {
      // O que ela não quis salvar não impede.
      await resposta.largar();
      await new Promise((r) => setTimeout(r, ASSENTAR));
      const gravou = await gravarTudo();
      const porque = oQueImpede() ?? (gravou ? null : NAO_GRAVOU);
      if (porque) {
        soltar();
        return desistir(`O programa não foi atualizado. ${porque}`);
      }
      await ponte.instalar(versao);
    } catch (erro) {
      soltar();
      desistir(`O programa não foi atualizado: ${motivoDe(erro)}.`);
    }
  }

  return {
    estado,
    procurar,
    atualizar,
    esquecerAResposta: () => estado.mudar((e) => (e.tipo === "em-dia" || e.tipo === "falhou" ? PARADO : e)),
    ligar() {
      const sozinho = () => {
        ultima = Date.now();
        void procurar(true);
      };
      const aoAbrir = setTimeout(sozinho, DEPOIS_DE_ABRIR);
      const deVezEmQuando = setInterval(() => ultima && Date.now() - ultima >= UM_DIA && sozinho(), OLHAR);
      return () => {
        clearTimeout(aoAbrir);
        clearInterval(deVezEmQuando);
        desistirDeAvisar?.();
      };
    },
  };
}
