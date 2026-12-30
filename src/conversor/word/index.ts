// WORD EM PÁGINAS: lê o arquivo do Word, monta as folhas do tamanho certo e as entrega prontas para imprimir em PDF.
// Nada aqui busca coisa alguma fora do arquivo, e nada que venha dentro dele roda.
import { Montador } from "./montar.ts";
import { NaoEDoWord, Pacote } from "./pacote.ts";
import { Paginador, Parou, type Como } from "./paginar.ts";
import { esquecerGuias } from "./tabulacoes.ts";
import { px, type Falta } from "./tipos.ts";

export { NaoEDoWord, Parou };
export { desenharFolha, type Desenho } from "./desenhar.ts";
export { palavrasSumidas } from "./palavras.ts";
export { queWordE } from "./que-word-e.ts";

export interface Recurso {
  nome: string;
  tipo: string;
  bytes: Uint8Array<ArrayBuffer>;
}
export interface Folhas {
  html: string;
  recursos: Recurso[];
  /** O tamanho de cada página, em pontos. */
  tamanhos: { largura: number; altura: number }[];
  /** Com `ateAPagina`: há outras além dessas. */
  temMais: boolean;
  /** O que não deu para fazer igual, com as páginas em que está. */
  faltas: { qual: Falta; quantas: number; paginas: number[] }[];
  /** As letras que o computador não tem. */
  letras: string[];
}

/**
 * Quanto a impressão encolhe as folhas, que se montam com dez pontos de tela para cada ponto do papel. O mesmo número está em
 * src-tauri/caixas/oficina/src/folhas/navegador.rs. Encolher por `transform` daria o mesmo desenho, mas cada página do PDF
 * viraria um bloco só, que os outros programas não sabem mudar.
 */
export const ESCALA = 4 / 30;

/** A folha de estilos comum. */
const COMUM = `
*{margin:0;padding:0}
html,body{font-size:0;line-height:0}
body{font-kerning:none;font-variant-ligatures:none;text-rendering:geometricPrecision;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-synthesis:weight style}
.papel{position:relative;overflow:hidden;background:#fff}
.coluna,.cabeca,.pe,.notas{position:absolute;display:flow-root}
.bloco{white-space:pre-wrap;overflow-wrap:break-word;text-align:start;text-indent:0;font-size:0;line-height:0;hyphens:manual}
span.bloco{display:block}
.quadro{display:flow-root}
p,.p,h1,h2,h3,h4,h5,h6{font-weight:400;font-size:0;line-height:0;position:relative}
span,a,p,.p,h1,h2,h3,h4,h5,h6{text-decoration-skip-ink:none}
a{color:inherit;text-decoration:none}
.t{display:inline-block;overflow-x:clip;overflow-y:visible;white-space:pre;text-align:right;text-indent:0;text-align-last:auto;vertical-align:baseline}
.t:empty::before{content:"\\a0"}
.bloco{--e:0}
.aperta{--e:1}
.fim-da-linha{--e:0}
.volta.so{padding-left:1px}
.rotulo{white-space:pre;text-indent:0}
.alto,.baixo{font-size:.65em;line-height:0}
.alto{vertical-align:.52em}
.baixo{vertical-align:-.22em}
.versalete{font-size:.8em;line-height:0;text-transform:uppercase}
.naLinha{text-indent:0;white-space:pre-wrap}
.ancora{height:0;overflow:visible}
.flut{position:relative;float:left;clear:none}
.flut.direito{float:right}
.emenda{position:absolute;left:0;right:0;z-index:-1}
.capitular{float:left;padding:0!important;margin-bottom:-10px!important}
.capitular.naMargem{width:0;direction:rtl}
.naMargem>span{direction:ltr;unicode-bidi:isolate}
.risco{display:inline-block;vertical-align:.35em;width:100%;border-top:5px solid #000}
.risco.curto{width:1440px}
.separa{border-top:5px solid #000;width:1440px;height:60px;margin-top:60px}
.entre{position:absolute;border-left:5px solid #000;width:0}
.cerca{position:absolute;box-sizing:border-box;pointer-events:none}
table{font-size:0;line-height:0;max-width:none;overflow-wrap:break-word;empty-cells:show}
td{vertical-align:top;white-space:pre-wrap}
td.fora{border:none}
math{font-family:"Cambria Math","STIX Two Math","Latin Modern Math","STIX Math",math;line-height:normal;text-indent:0;font-kerning:auto}
mtd{padding:.25em .4em}
mtd:first-child{padding-left:0}
mtd:last-child{padding-right:0}
`;
const SO_NA_IMPRESSAO = `
.folha{position:relative;overflow:hidden;contain:strict}
`;

const FIGURA = "figuras/";

/** Uma página escondida, no próprio programa, onde se mede. Não roda nada: nem o que o programa quisesse. */
async function abrirLugar(): Promise<{ doc: Document; fechar: () => void }> {
  const moldura = document.createElement("iframe");
  moldura.setAttribute("sandbox", "allow-same-origin");
  moldura.setAttribute("aria-hidden", "true");
  moldura.tabIndex = -1;
  moldura.style.cssText = "position:fixed;left:-20000px;top:0;width:12000px;height:9000px;border:0;visibility:hidden;pointer-events:none";
  // Sem o "doctype", o Chrome mede a altura das linhas do jeito antigo, que não é o da impressão.
  moldura.srcdoc = "<!doctype html>";
  await new Promise<void>((r) => {
    moldura.addEventListener("load", () => r(), { once: true });
    document.body.append(moldura);
  });
  return { doc: moldura.contentDocument!, fechar: () => moldura.remove() };
}

export async function wordEmFolhas(bytes: Uint8Array, como: Como = {}): Promise<Folhas> {
  const pacote = new Pacote(bytes);
  const { doc, fechar } = await abrirLugar();
  let m: Montador | null = null;
  try {
    doc.documentElement.lang = "pt-BR";
    const comum = doc.createElement("style");
    comum.textContent = COMUM;
    doc.head.append(comum);
    m = new Montador(doc, pacote);
    doc.documentElement.lang = m.lingua;
    esquecerGuias();
    const folhas = await new Paginador(m, { ...como, dicas: como.dicas ?? feitoNoWord(pacote) }).correr(m.corpo());
    await Promise.all(m.figuras.imagens.map((i) => i.pronta));
    if (como.parar?.aborted) throw new Parou();

    const recursos: Recurso[] = [...m.figuras.recursos.map((r) => ({ ...r, tipo: r.tipo })), ...m.letras.recursos.map((r) => ({ ...r, tipo: "font/ttf" }))].map((r, i) => ({ endereco: r.endereco, nome: `${FIGURA}${i + 1}`, tipo: r.tipo, bytes: r.bytes }));
    const nomes = new Map((recursos as (Recurso & { endereco: string })[]).map((r) => [r.endereco, r.nome]));
    const trocar = (t: string) => t.replace(/blob:[^"')\s&]+/g, (e) => nomes.get(e) ?? "");

    const faltas = new Map<Falta, number[]>();
    const tamanhos: Folhas["tamanhos"] = [];
    const paginas = new Map<string, string>();
    const partes: string[] = [];
    for (const [i, f] of folhas.entries()) {
      for (const e of f.papel.querySelectorAll<HTMLElement>("[data-falta]")) {
        const qual = e.dataset.falta as Falta;
        faltas.set(qual, [...(faltas.get(qual) ?? []), i + 1]);
      }
      const { largura, altura } = f.secao;
      tamanhos.push({ largura, altura });
      const chave = `${largura}x${altura}`;
      let nome = paginas.get(chave);
      if (!nome) paginas.set(chave, (nome = `p${paginas.size + 1}`));
      f.e.classList.add(nome);
      emTexto(f.e);
      partes.push(trocar(f.e.outerHTML));
    }
    const tamanho = [...paginas].map(([chave, nome]) => {
      const [l, a] = chave.split("x");
      // Um fio a menos na altura: o papel do PDF se arredonda, e a sobra abriria uma página em branco.
      return `@page ${nome}{size:${l}pt ${a}pt;margin:0}\n.${nome}{page:${nome};width:${px(Number(l))};height:calc(${px(Number(a))} - 2px)}\n`;
    });
    const estilos = `${m.letras.texto}${COMUM}${SO_NA_IMPRESSAO}${tamanho.join("")}.folha+.folha{break-before:page}\n${m.texto}`;
    const html = `<!doctype html><html lang="${m.lingua.replace(/[^\w-]/g, "")}"><head><meta charset="utf-8"><title></title><style>${trocar(estilos)}</style></head><body>${partes.join("\n")}</body></html>`;
    return { html, recursos: recursos.map(({ nome, tipo, bytes: b }) => ({ nome, tipo, bytes: b })), tamanhos, temMais: como.ateAPagina !== undefined && folhas.length > como.ateAPagina, faltas: [...faltas].map(([qual, p]) => ({ qual, quantas: p.length, paginas: [...new Set(p)] })), letras: [...m.letras.trocadas.keys()] };
  } finally {
    m?.figuras.soltar();
    m?.letras.soltar();
    fechar();
  }
}

/**
 * Prepara a folha para virar texto. Ao ler de volta, o navegador fecha um `<p>` assim que encontra dentro dele outro bloco, e um
 * `<a>` quando encontra outro: o texto de uma caixa que está na linha sairia de dentro dela.
 */
function emTexto(folha: HTMLElement) {
  const trocar = (e: Element, por: string) => {
    const novo = e.ownerDocument.createElement(por);
    for (const { name, value } of e.attributes) novo.setAttribute(name, value);
    novo.append(...e.childNodes);
    e.replaceWith(novo);
    return novo;
  };
  for (const p of folha.querySelectorAll("p")) {
    if (!p.querySelector("p,h1,h2,h3,h4,h5,h6,div,table")) continue;
    const novo = trocar(p, "div");
    novo.classList.add("p");
    novo.setAttribute("role", "paragraph");
  }
  for (const a of folha.querySelectorAll("a a")) trocar(a, "span").removeAttribute("href");
}

/** Só o Word de verdade anota onde cada página dele começou. */
function feitoNoWord(pacote: Pacote): boolean {
  return /<(?:\w+:)?Application>Microsoft (Office )?Word/i.test(new TextDecoder().decode(pacote.bytes("docProps/app.xml") ?? new Uint8Array()));
}
