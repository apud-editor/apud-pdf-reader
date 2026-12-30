// O QUE A PESSOA PRECISA SABER DA GRAVAÇÃO, em palavras simples: que algo não foi gravado, por quê, e o que dá para fazer.
import { avisar, estaAvisando, tirarAviso } from "../../pecas/Aviso.tsx";
import { aJanelaFicou, type OQueFalta } from "../../ponte/loja-no-pdf.ts";
import type { Motivo } from "../../ponte/oficina.ts";
import type { LojaDaAba } from "./loja-da-aba.ts";

export const SO_ANOTOU: OQueFalta = { anotou: true, preencheu: false };

/** "O que você ___". O que vai no arquivo são as anotações, os campos de um formulário ou os dois. */
const fez = ({ anotou, preencheu }: OQueFalta) => (!preencheu ? "anotou" : anotou ? "preencheu e anotou" : "preencheu");
const naoGravou = (oQue: OQueFalta, em = "") => (oQue.preencheu ? `O que você ${fez(oQue)}${em} não foi gravado.` : `Suas anotações${em} não foram gravadas.`);

/** O que acontece se a pessoa fechar assim mesmo. */
export const seFechar = (oQue: OQueFalta) => `Se fechar agora, ${oQue.preencheu ? "vai se perder" : "elas se perdem"}.`;
/** Enquanto a aba espera a gravação para fechar. */
export const gravandoAinda = (nome: string, oQue: OQueFalta) => `Gravando ${oQue.preencheu ? `o que você ${fez(oQue)} em` : "as anotações de"} “${nome}”…`;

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
export function porqueNaoGravou(motivo: Motivo | null, oQue: OQueFalta, nome?: string): string {
  const pdf = nome ? `“${nome}”` : ESTE;
  if (naoAdianta(motivo)) return `${pdf} não aceita ${oQue.soSePreenche ? "anotações" : "mudanças"}. ${naoGravou(oQue)}`;
  const porque = motivo && PORQUE[motivo]?.(pdf);
  if (porque) return `${porque} ${naoGravou(oQue)}`;
  return naoGravou(oQue, nome && ` em ${pdf}`);
}

/** A versão nova não tem mais onde pôr o que a pessoa fez: as anotações cairiam na página errada, ou em nenhuma. */
export const porqueNaoCabe = (tirou: "páginas" | "campos", oQue: OQueFalta, nome?: string) => `Outro programa tirou ${tirou} ${nome ? `de “${nome}”` : "deste PDF"}. ${naoGravou(oQue)}`;
export const oQueTirou = (loja: Pick<LojaDaAba, "perdeuPaginas" | "perdeuCampos">) => (loja.perdeuPaginas() ? "páginas" : loja.perdeuCampos() ? "campos" : null);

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
const vigias = new WeakMap<LojaDaAba, () => void>();
/** Diz de novo por que não gravou, mesmo que a pessoa já tenha fechado o aviso: ela acabou de mandar salvar. */
export const mostrarPorqueNaoGravou = (loja: LojaDaAba) => vigias.get(loja)?.();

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
    const tirou = oQueTirou(loja);
    if (tirou) return void avisar({ id, naoGravou: true, texto: porqueNaoCabe(tirou, loja.oQueFalta(), nome()), acoes: [copia] });
    // O PDF assinado, já na primeira anotação: a saída é anotar numa cópia, e o que ela já escreveu vai junto.
    if (motivo === "assinado" && !loja.oQueFalta().preencheu)
      return void avisar({ id, naoGravou: true, texto: `Anotar ${nome() ? `em “${nome()}”` : "neste PDF"} invalidaria a assinatura.`, acoes: [{ nome: "Anotar numa cópia…", aoClicar: salvarCopia }] });
    const antes = motivo === "mudou-no-disco" ? [{ nome: "Gravar na versão nova", aoClicar: () => void naVersaoNova() }] : naoAdianta(motivo) ? [] : [deNovo];
    avisar({ id, naoGravou: true, texto: porqueNaoGravou(motivo, loja.oQueFalta(), nome()), acoes: [...antes, copia] });
  };

  const mudou = () => {
    const estado = loja.estado();
    const agora = loja.semLer() !== null ? `sem ler ${loja.semLer()}` : estado === "erro" || estado === "nao-aceita" ? `${loja.motivo()} ${fez(loja.oQueFalta())}` : null;
    if (agora === avisado) return;
    avisado = agora;
    if (agora) mostrar();
    else tirarAviso(id);
  };
  const aoFicar = () => {
    // O que está por salvar não falhou: sobre ele a janela pergunta.
    if (!loja.falta() || loja.porSalvar()) return;
    const estado = loja.estado();
    const oQue = loja.oQueFalta();
    const porque = estado === "gravando" ? `Ainda falta gravar o que você ${fez(oQue)}${nome() ? ` em “${nome()}”` : ""}.` : porqueNaoGravou(loja.motivo(), oQue, nome());
    avisar({ id, naoGravou: true, texto: `${porque} Para sair assim mesmo, feche a janela de novo.`, acoes: [copia] });
  };
  const parar = loja.ouvir(mudou);
  aJanelaFicou.add(aoFicar);
  vigias.set(loja, mostrar);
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
