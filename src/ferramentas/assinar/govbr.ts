// ASSINAR PELO GOV.BR. O site do governo só se liga direto a sistemas de órgão público: por isso é a pessoa quem leva o PDF
// até ele. O leitor abre o site, reconhece o PDF assinado quando ele chega e o copia, byte por byte, para junto do original.
// O leitor não manda nada, e o original não muda.
import { mostrarAoAbrir } from "../../assinaturas/verificadas.ts";
import { porqueNaoGravou } from "../../anotacoes/pagina/gravacao.ts";
import { perguntaAntesDeSalvar } from "../../configuracoes/escolhas.ts";
import { esperarDeFora } from "../../moldura/abrir.ts";
import { avisar, estaAvisando, haAviso, ouvirAvisos, tirarAviso } from "../../pecas/Aviso.tsx";
import { criarLoja } from "../../pecas/loja.ts";
import { esperarAssinado, SITE_QUE_ASSINA, type EsperaDoAssinado, type PdfAchado } from "../../ponte/assinaturas.ts";
import { ponte, type ArquivoEscolhido } from "../../ponte/index.ts";
import { lojaAberta } from "../../ponte/loja-no-pdf.ts";
import type { Feito, Trabalho } from "../index.ts";

/** O site não aceita mais que 100 MB. Não se sabe se a conta dele é a do Windows, que é a maior das duas: na dúvida, passa. */
export const CABE_NO_SITE = 100 * 2 ** 20;

export function abrirOSite() {
  ponte.abrirEndereco(SITE_QUE_ASSINA).catch((erro: unknown) => {
    console.error("gov.br:", erro);
    avisar({ texto: `Não deu para abrir o navegador. O endereço do site é ${SITE_QUE_ASSINA.replace("https://", "")}`, fica: true });
  });
}

// ─── antes de abrir o site ────────────────────────────────────────────────────────────────────────────────────────

export type Resposta = "salvar" | "sem-elas" | "voltar";
/** "Salvar as alterações antes de assinar?", enquanto a pessoa não responde. `porque`: ela mandou salvar, e não deu. */
export const pergunta = criarLoja<{ porque: string | null; responder(resposta: Resposta): void } | null>(null);

const perguntar = (porque: string | null) =>
  new Promise<Resposta>((resolve) =>
    pergunta.mudar(() => ({
      porque,
      responder(resposta) {
        pergunta.mudar(() => null);
        resolve(resposta);
      },
    })),
  );

/** O que vai para o site é o arquivo da pasta. Se falta nele algo do que a pessoa fez, ela decide. `false`: desistiu. */
export async function podeIrAoSite(caminho: string): Promise<boolean> {
  await lojaAberta(caminho)?.emOrdem();
  if (!perguntaAntesDeSalvar()) await lojaAberta(caminho)?.gravarJa();
  let porque: string | null = null;
  for (;;) {
    // A aba pode ter fechado enquanto a pessoa decidia.
    const loja = lojaAberta(caminho);
    if (!loja?.falta().length) return true;
    const resposta = await perguntar(porque);
    if (resposta !== "salvar") return resposta === "sem-elas";
    if (await loja.gravarJa()) return true;
    porque = porqueNaoGravou(loja.motivo(), loja.oQueFalta());
  }
}

// ─── a espera ─────────────────────────────────────────────────────────────────────────────────────────────────────

const ACHADO = "gov-br-achado";
const CONFERIR = "gov-br-conferir";

/** Um PDF que se está assinando no site. Só há um de cada vez: a ferramenta é uma só. */
export class NoSite {
  readonly #espera: Promise<EsperaDoAssinado>;
  readonly #deixar: (() => void)[] = [];
  #achado: PdfAchado | null = null;
  #aVista = false;
  #acabou = false;

  constructor(
    readonly caminho: string,
    senha: string,
    private readonly aoChegar: (pdf: ArrayBuffer) => void,
  ) {
    this.#espera = esperarAssinado(caminho, senha, (achado) => this.#achou(achado));
    this.#espera.catch(() => {});
    this.#deixar.push(
      esperarDeFora((arquivo) => this.#seForEle(arquivo)),
      ouvirAvisos(() => this.#oAvisoMudou()),
    );
  }

  /** O que já estava nas pastas foi visto: daqui em diante, o que aparecer é novo. Rejeita se o original não se leu. */
  comecou = (): Promise<unknown> => this.#espera;

  parar() {
    this.#acabou = true;
    this.#achado = null;
    for (const deixa of this.#deixar) deixa();
    tirarAviso(ACHADO);
    tirarAviso(CONFERIR);
    this.#espera.then((e) => e.parar()).catch(() => {});
  }

  #achou(achado: PdfAchado) {
    if (this.#acabou) return;
    this.#achado = achado;
    this.#mostrar(achado);
  }

  #mostrar(achado: PdfAchado) {
    this.#aVista = true;
    avisar({
      id: ACHADO,
      texto: `Encontrei${achado.juntoDoOriginal ? "" : " em Downloads"}: ${achado.nome}`,
      acoes: [{ nome: "Abrir", aoClicar: () => void this.#seForEle(achado).then((foi) => foi || this.#naoAbriu(achado)) }],
      nomeDoFechar: "Não é este",
      fica: true,
    });
  }

  /** Os avisos aparecem um de cada vez. O achado volta quando o que passou na frente sai; o que a pessoa fechou, não. */
  #oAvisoMudou() {
    if (!this.#achado || estaAvisando(ACHADO)) return;
    if (haAviso()) this.#aVista = false;
    else if (this.#aVista) this.#achado = null;
    else this.#mostrar(this.#achado);
  }

  #naoAbriu({ nome }: ArquivoEscolhido) {
    if (!this.#acabou) avisar({ id: CONFERIR, texto: `Não deu para abrir ${nome}` });
  }

  async #usar({ caminho }: ArquivoEscolhido) {
    const pdf = await ponte.lerArquivo(caminho);
    if (!this.#acabou) this.aoChegar(pdf);
  }

  /** Com dois cliques no Windows, só interessa o que se espera: qualquer outro se abre como sempre. */
  async #seForEle(arquivo: ArquivoEscolhido): Promise<boolean> {
    try {
      if ((await (await this.#espera).conferir(arquivo.caminho)) !== "e-ele" || this.#acabou) return false;
      await this.#usar(arquivo);
      return true;
    } catch (erro) {
      console.error("gov.br:", erro);
      return false;
    }
  }

  /** O que a pessoa solta na tela ou escolhe: se não serve, ela fica sabendo por quê. */
  async receber(arquivos: readonly ArquivoEscolhido[]): Promise<void> {
    const arquivo = arquivos.at(-1);
    if (!arquivo) return;
    try {
      const espera = await this.#espera;
      const vereditos = await Promise.all(arquivos.map((a) => espera.conferir(a.caminho)));
      if (this.#acabou) return;
      const ele = vereditos.indexOf("e-ele");
      if (ele >= 0) return await this.#usar(arquivos[ele]!);
      if (vereditos.at(-1) === "sem-assinatura") return void avisar({ id: CONFERIR, texto: "Este PDF não está assinado. Escolha o que você baixou do site.", fica: true });
      const usar = { nome: "Usar este", aoClicar: () => void this.#usar(arquivo).catch(() => this.#naoAbriu(arquivo)) };
      avisar({ id: CONFERIR, texto: "Este PDF está assinado, mas não é igual ao que você mandou. Confira se é o certo.", acoes: [usar] });
    } catch (erro) {
      console.error("gov.br:", erro);
      this.#naoAbriu(arquivo);
    }
  }
}

let noSite: NoSite | null = null;
/** O PDF assinado já veio: o que não der certo daí em diante é guardá-lo. */
let chegou = false;
export const jaChegou = () => chegou;
export const receberNaEspera = (arquivos: readonly ArquivoEscolhido[]) => void noSite?.receber(arquivos);

/** O trabalho da ferramenta: começa quando o site se abre, e só termina quando o PDF assinado chega, ou a pessoa desiste. */
export async function esperarDoSite({ arquivos: [original], parar }: Pick<Trabalho<unknown>, "arquivos" | "parar">): Promise<Feito> {
  parar.throwIfAborted();
  chegou = false;
  let este: NoSite | null = null;
  try {
    const pdf = await new Promise<ArrayBuffer>((resolve, rejeita) => {
      parar.addEventListener("abort", () => rejeita(parar.reason as Error), { once: true });
      este = noSite = new NoSite(original!.caminho, original!.senha ?? "", resolve);
      // Primeiro se vê o que já há nas pastas, e só depois o site se abre.
      este.comecou().then(() => !parar.aborted && abrirOSite(), rejeita);
    });
    chegou = true;
    // Nada de PDFium nem de PDF.js no caminho: um byte diferente, e a assinatura não vale.
    return { arquivos: [new Uint8Array(pdf)], aoAbrir: ({ caminho }) => mostrarAoAbrir(caminho) };
  } finally {
    (este as NoSite | null)?.parar();
    if (noSite === este) noSite = null;
  }
}
