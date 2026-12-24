// O QUE A PESSOA PRECISA SABER DA GRAVAÇÃO, em palavras simples: que algo não foi gravado, por quê, e o que dá para fazer.
import { avisar, estaAvisando, tirarAviso } from "../../pecas/Aviso.tsx";
import { aJanelaFicou } from "../../ponte/loja-no-pdf.ts";
import type { Motivo } from "../../ponte/oficina.ts";
import type { LojaDaAba } from "./loja-da-aba.ts";

const NAO_GRAVADAS = "Suas anotações não foram gravadas.";

/** `pdf` é "Este PDF" ou, quando ele não está na frente, o nome dele. */
const PORQUE: Partial<Record<Motivo, (pdf: string) => string>> = {
  "so-leitura": (pdf) => `O Windows não deixa mudar ${pdf === ESTE ? "este PDF" : pdf}.`,
  trancado: (pdf) => `Outro programa está usando ${pdf === ESTE ? "este PDF" : pdf}.`,
  "mudou-no-disco": (pdf) => `Outro programa mudou ${pdf === ESTE ? "este PDF" : pdf}.`,
  sumiu: (pdf) => `${pdf} não está mais na pasta em que estava.`,
  "sem-espaco": () => "O disco está cheio.",
};
const ESTE = "Este PDF";

/** O próprio PDF não aceita anotações, e tentar de novo daria no mesmo. */
const NUNCA: readonly Motivo[] = ["pede-senha", "senha-errada", "estragado", "estrutura", "assinado", "protegido", "grande-demais"];

export const naoAdianta = (motivo: Motivo | null) => motivo !== null && NUNCA.includes(motivo);

/** Por que não gravou. `nome`: o do PDF, quando ele não está na frente. */
export function porqueNaoGravou(motivo: Motivo | null, nome?: string): string {
  const pdf = nome ? `“${nome}”` : ESTE;
  if (naoAdianta(motivo)) return `${pdf} não aceita mudanças. ${NAO_GRAVADAS}`;
  const porque = motivo && PORQUE[motivo]?.(pdf);
  if (porque) return `${porque} ${NAO_GRAVADAS}`;
  return nome ? `Suas anotações em ${pdf} não foram gravadas.` : NAO_GRAVADAS;
}

/** Pôr as anotações na versão nova as deixaria na página errada, ou em nenhuma. */
export const porquePerdeuPaginas = (nome?: string) => `Outro programa tirou páginas ${nome ? `de “${nome}”` : "deste PDF"}. ${NAO_GRAVADAS}`;

interface Vigia {
  loja: LojaDaAba;
  /** O nome do PDF, quando a aba dele não está na frente. */
  nome(): string | undefined;
  /** Depois de juntar o que faltava à versão que outro programa gravou, as páginas na tela são as antigas. */
  abrirDeNovo(): void;
  /** Abre a janela "Salvar uma cópia". */
  salvarCopia(): void;
}

let quantos = 0;

/** Avisa quando algo não foi gravado, e tira o aviso quando passa a estar. */
export function vigiarAGravacao({ loja, nome, abrirDeNovo, salvarCopia }: Vigia): { mostrar(): void; esconder(): void; trocarDeAba(): void; parar(): void } {
  const id = `gravacao-${++quantos}`;
  let avisado: string | null = null;

  const tentar = async () => {
    if (!(await loja.tentarDeNovo())) mostrar();
  };
  const naVersaoNova = async () => {
    if (await loja.gravarNaVersaoNova()) abrirDeNovo();
    else mostrar();
  };
  const deNovo = { nome: "Tentar de novo", aoClicar: () => void tentar() };
  const copia = { nome: "Salvar uma cópia…", aoClicar: salvarCopia };
  const mostrar = () => {
    const motivo = loja.motivo();
    if (loja.semLer() !== null) {
      const texto = nome() ? `Não deu para abrir as anotações de “${nome()}”. O que você anotar nele não será gravado.` : "Não deu para abrir as anotações deste PDF. O que você anotar nele não será gravado.";
      return void avisar({ id, naoGravou: true, texto, acoes: [deNovo, copia] });
    }
    const estado = loja.estado();
    if (estado !== "erro" && estado !== "nao-aceita") return;
    if (loja.perdeuPaginas()) return void avisar({ id, naoGravou: true, texto: porquePerdeuPaginas(nome()), acoes: [copia] });
    const antes = motivo === "mudou-no-disco" ? [{ nome: "Gravar na versão nova", aoClicar: () => void naVersaoNova() }] : naoAdianta(motivo) ? [] : [deNovo];
    avisar({ id, naoGravou: true, texto: porqueNaoGravou(motivo, nome()), acoes: [...antes, copia] });
  };

  const mudou = () => {
    const estado = loja.estado();
    const agora = loja.semLer() !== null ? `sem ler ${loja.semLer()}` : estado === "erro" || estado === "nao-aceita" ? `${loja.motivo()}` : null;
    if (agora === avisado) return;
    avisado = agora;
    if (agora) mostrar();
    else tirarAviso(id);
  };
  const aoFicar = () => {
    if (!loja.falta()) return;
    const estado = loja.estado();
    const porque = estado === "gravando" ? `Ainda falta gravar o que você anotou${nome() ? ` em “${nome()}”` : ""}.` : porqueNaoGravou(loja.motivo(), nome());
    avisar({ id, naoGravou: true, texto: `${porque} Para sair assim mesmo, feche a janela de novo.`, acoes: [copia] });
  };
  const parar = loja.ouvir(mudou);
  aJanelaFicou.add(aoFicar);
  mudou();
  return {
    mostrar,
    /** A pergunta ao fechar diz a mesma coisa, e com mais escolhas. */
    esconder: () => tirarAviso(id),
    /** O aviso diz "este PDF" ou o nome dele: muda quando a aba vem para a frente ou sai dela. */
    trocarDeAba: () => estaAvisando(id) && mostrar(),
    parar() {
      parar();
      aJanelaFicou.delete(aoFicar);
      tirarAviso(id);
    },
  };
}
