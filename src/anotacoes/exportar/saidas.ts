// AS SAÍDAS do menu "Exportar…". Nada aqui muda o PDF da pessoa: o que se salva é sempre um arquivo novo.
import { impedeDeAtualizar } from "../../atualizacao/impede.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { tamanhoNaTela } from "../../leitura/medidas.ts";
import { abrirPdf, semPdf } from "../../moldura/abas.ts";
import { copiarDaLeitura } from "../../nada-se-perde/copiar.ts";
import { porqueNaoSalvou } from "../../nada-se-perde/frases.ts";
import { foiRemontado } from "../../nada-se-perde/remontado.ts";
import { avisar } from "../../pecas/Aviso.tsx";
import { criarLoja } from "../../pecas/loja.ts";
import { pastaDaCopia, type Quais } from "../../ponte/copia.ts";
import { ponte } from "../../ponte/index.ts";
import { ErroAoSalvar, salvador, type Salvo } from "../../ponte/salvar.ts";
import { desenharPedaco } from "../area/copiar-imagem.ts";
import { LojaDaAba } from "../pagina/loja-da-aba.ts";
import { paraExportar, type Parte } from "./escolhidas.ts";
import { comoMarkdown } from "./markdown.ts";
import { comoHtml, comoTexto } from "./texto.ts";
import type { Imagem, ParaOWord } from "./word.ts";

export async function copiarTudo(leitura: Leitura): Promise<void> {
  const partes = paraExportar(leitura);
  const como = (tipo: string, escrever: (p: readonly Parte[]) => string) => partes.then((p) => new Blob([escrever(p)], { type: tipo }));
  try {
    // O conteúdo vai como promessa: o pedido precisa sair no próprio clique, e ler as páginas pode demorar mais que ele.
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": como("text/plain", comoTexto), "text/html": como("text/html", comoHtml) })]);
    avisar({ id: "copiado", texto: "Anotações copiadas" });
  } catch (erro) {
    console.error("copiar tudo:", erro);
    avisar({ id: "copiado", texto: "Não deu para copiar" });
  }
}

/** Um de cada vez: enquanto um arquivo sai, o menu não oferece outro. */
export const salvando = criarLoja(false);
impedeDeAtualizar(() => (salvando.ler() ? "Um arquivo ainda está sendo salvo." : null));

/** Antes disto, o trabalho acaba sem a pessoa precisar ler que ele começou. */
const DEMORA = 600;

interface Saida {
  /** O nome sugerido, com o final. */
  nome: string;
  /** Faz o arquivo e o salva. */
  fazer(onde: { pasta: string; nome: string }, parar: AbortSignal): Promise<Salvo & { ressalvas?: string[] }>;
  abrir(salvo: Salvo): void;
  porque(erro: unknown): string;
}

/** Sem o "em “Mudar…”" das frases da janela da cópia: aqui quem escolhe a pasta é a janela do Windows. */
const semMudar = (frase: string) => frase.replace(" em “Mudar…”", "");

async function salvar(leitura: Leitura, saida: Saida): Promise<void> {
  if (salvando.ler()) return;
  salvando.mudar(() => true);
  const parar = new AbortController();
  let tirar: (() => void) | undefined;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  try {
    const sumiu = leitura.anotacoes instanceof LojaDaAba && leitura.anotacoes.motivo() === "sumiu";
    const onde = await salvador.escolherNome(await pastaDaCopia(leitura.caminho, sumiu), saida.nome);
    if (!onde) return;
    relogio = setTimeout(() => (tirar = avisar({ id: "exportando", texto: "Salvando…", acoes: [{ nome: "Cancelar", aoClicar: () => parar.abort() }] })), DEMORA);
    const salvo = await saida.fazer(onde, parar.signal);
    const ressalvas = salvo.ressalvas ?? [];
    avisar({
      texto: [`Salvo: ${salvo.nome}`, ...ressalvas].join(". "),
      naoGravou: ressalvas.length > 0,
      passa: !ressalvas.length,
      acoes: [
        { nome: "Abrir", aoClicar: () => saida.abrir(salvo) },
        { nome: "Mostrar na pasta", aoClicar: () => void ponte.mostrarNaPasta(salvo.caminho).catch(console.error) },
      ],
    });
  } catch (erro) {
    if (parar.signal.aborted) return;
    console.error("exportar:", erro);
    avisar({ texto: semMudar(saida.porque(erro)), naoGravou: true, acoes: [{ nome: "Tentar de novo", aoClicar: () => void salvar(leitura, saida) }] });
  } finally {
    clearTimeout(relogio);
    tirar?.();
    salvando.mudar(() => false);
  }
}

/** A cópia do PDF, com todas as anotações ou só com as que estão aparecendo. Quem a faz é a mesma de "Salvar uma cópia…". */
export function exportarPdf(leitura: Leitura, anotacoes: Quais): Promise<void> {
  return salvar(leitura, {
    nome: `${semPdf(leitura.nome)} (com anotações).pdf`,
    async fazer({ pasta, nome }, parar) {
      const loja = leitura.anotacoes instanceof LojaDaAba ? leitura.anotacoes : null;
      // Se a cópia muda o arquivo, a assinatura dele não vale nela.
      const perdeAAssinatura = !!loja?.assinado() && !foiRemontado(leitura.pdf) && (anotacoes !== "todas" || loja.falta());
      const copia = await copiarDaLeitura(leitura, { pasta, nome, anotacoes, parar });
      const n = copia.ficaram.length;
      const ressalvas = [
        ...(n ? [`${n === 1 ? "Uma anotação ficou" : `${n} anotações ficaram`} de fora, porque a página não existe mais`] : []),
        ...(perdeAAssinatura ? ["A cópia fica sem a assinatura digital. O original continua assinado"] : []),
      ];
      return { ...copia, ressalvas };
    },
    abrir: ({ caminho, nome }) => abrirPdf(caminho, nome),
    porque: (erro) => porqueNaoSalvou(erro).texto,
  });
}

/** Só as das áreas. Uma que não se desenha fica de fora, e a pessoa é avisada. */
async function desenharAreas(leitura: Leitura, partes: readonly Parte[], parar: AbortSignal) {
  const imagens = new Map<string, Imagem>();
  let faltaram = 0;
  for (const { anotacao: a } of partes.flatMap((p) => p.itens)) {
    if (a.tipo !== "area") continue;
    parar.throwIfAborted();
    try {
      const folha = await leitura.pdf.pagina(a.pagina);
      const { largura, altura } = tamanhoNaTela({ ...folha, largura: a.quadro.x2 - a.quadro.x1, altura: a.quadro.y2 - a.quadro.y1 }, 1);
      const png = await desenharPedaco(leitura, a);
      imagens.set(a.id, { dados: new Uint8Array(await png.arrayBuffer()), largura, altura });
    } catch (erro) {
      console.error("área:", erro);
      faltaram++;
    }
  }
  return { imagens, faltaram };
}

/** Num trabalhador à parte. Nos testes não há um, e monta-se aqui mesmo. */
async function emOutraLinha(dados: ParaOWord, parar: AbortSignal): Promise<ArrayBuffer> {
  if (typeof Worker === "undefined") return (await import("./word.ts")).montarWord(dados);
  const linha = new Worker(new URL("./word.worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<ArrayBuffer>((sim, nao) => {
      parar.addEventListener("abort", () => nao(parar.reason), { once: true });
      linha.onmessage = ({ data }: MessageEvent<{ feito?: ArrayBuffer; erro?: string }>) => (data.feito ? sim(data.feito) : nao(new Error(data.erro)));
      linha.onerror = (e) => nao(new Error(e.message));
      linha.postMessage(dados);
    });
  } finally {
    linha.terminate();
  }
}

/** O Word e o Markdown se abrem no programa que o Windows escolheu para eles. */
const noOutroPrograma: Pick<Saida, "abrir" | "porque"> = {
  abrir: ({ caminho, nome }) =>
    void salvador.abrir(caminho).catch((erro) => {
      console.error("abrir:", erro);
      const motivo = erro instanceof ErroAoSalvar ? erro.motivo : null;
      const frase = motivo === "sumiu" ? `Não encontrei ${nome}` : motivo === "sem-programa" ? `Nenhum programa deste computador abre ${nome}` : `Não deu para abrir ${nome}`;
      avisar({ texto: frase });
    }),
  porque: (erro) => (erro instanceof ErroAoSalvar ? porqueNaoSalvou(erro).texto : "Não deu para salvar. Tente de novo."),
};

/** Um arquivo só, de texto: as áreas vão pelo nome e pelo comentário, sem a imagem, como em "Copiar tudo". */
export function exportarMarkdown(leitura: Leitura): Promise<void> {
  const pedidas = paraExportar(leitura);
  pedidas.catch(() => {});
  return salvar(leitura, {
    ...noOutroPrograma,
    nome: `${semPdf(leitura.nome)} (anotações).md`,
    async fazer({ pasta, nome }, parar) {
      const bytes = new TextEncoder().encode(comoMarkdown(semPdf(leitura.nome), await pedidas));
      const [salvo] = await salvador.salvar(pasta, [{ nome, bytes }], parar);
      return salvo!;
    },
  });
}

export function exportarWord(leitura: Leitura): Promise<void> {
  // Já no clique: o que vai é o que estava aparecendo, mesmo que a pessoa demore na janela do nome.
  const pedidas = paraExportar(leitura);
  pedidas.catch(() => {});
  return salvar(leitura, {
    ...noOutroPrograma,
    nome: `${semPdf(leitura.nome)} (anotações).docx`,
    async fazer({ pasta, nome }, parar) {
      const partes = await pedidas;
      const { imagens, faltaram } = await desenharAreas(leitura, partes, parar);
      parar.throwIfAborted();
      const feito = await emOutraLinha({ titulo: semPdf(leitura.nome), partes, imagens }, parar);
      const [salvo] = await salvador.salvar(pasta, [{ nome, bytes: new Uint8Array(feito) }], parar);
      const ressalvas = faltaram ? [faltaram === 1 ? "Uma área ficou sem a imagem" : `${faltaram} áreas ficaram sem a imagem`] : [];
      return { ...salvo!, ressalvas };
    },
  });
}
