// LER UM PDF PARA COMPARAR: uma página de cada vez, com o leitor do conversor.
import { separar, type PaginaSeparada } from "../conversor/entender/separar.ts";
import { LeitorDoPdf, type AnotacaoDoPdf, type FolhaLida } from "../conversor/ler/index.ts";
import { abrir, type DocumentoPdf, type MotorDoPdf } from "../conversor/ler/pdfjs.ts";
import { desentortar, emPe, paraPedacos } from "../conversor/ler/reconhecido.ts";
import type { PaginaLida } from "../conversor/ler/tipos.ts";
import type { PedidoDeWord } from "../contratos/conversor.ts";
import { comOsCampos } from "./campos.ts";
import type { Folha } from "./documento.ts";
import { LETRAS_DE_UM_DESENHO } from "./em-ordem.ts";
import type { Figura } from "./figuras.ts";

export interface ParaLer {
  pdf: ArrayBuffer;
  senha?: string;
  /** Lê o texto de uma página que é imagem. Sem isto, ela fica de fora. */
  reconhecido?: PedidoDeWord["reconhecido"];
  /** Páginas que se perderam num PDF estragado. Estão em branco em `pdf`, e o branco não é o que havia nelas. */
  perdidas?: readonly number[];
}

interface Ajuda {
  receber(folha: Folha): void;
  parar?: AbortSignal | undefined;
  /** Desenha as figuras, e fotografa cada página, para também se compararem. Precisa de um navegador. */
  comFiguras?: boolean;
  aoAbrir?(paginas: number): void;
}

/** O que não é de página nenhuma. */
export interface LidoAFora {
  anexos: string[];
}

export async function lerParaComparar(motor: MotorDoPdf, { pdf, senha, reconhecido, perdidas = [] }: ParaLer, { receber, parar, comFiguras, aoAbrir }: Ajuda): Promise<LidoAFora> {
  parar?.throwIfAborted();
  const { doc, estragos, fechar } = await abrir(motor, pdf, senha);
  try {
    aoAbrir?.(doc.numPages);
    const leitor = new LeitorDoPdf(motor.pdfjs, doc, estragos);
    const comAnexo: string[] = [];
    for (let numero = 1; numero <= doc.numPages; numero++) {
      parar?.throwIfAborted();
      receber(perdidas.includes(numero) ? queNaoAbriu(numero) : await umaFolha(leitor, numero, reconhecido, !!comFiguras, comAnexo, parar));
    }
    return { anexos: await anexosDe(doc, comAnexo) };
  } finally {
    await fechar();
  }
}

async function umaFolha(leitor: LeitorDoPdf, numero: number, reconhecido: ParaLer["reconhecido"], comFiguras: boolean, comAnexo: string[], parar?: AbortSignal): Promise<Folha> {
  let lida: FolhaLida | null = null;
  try {
    lida = await leitor.pagina(numero);
    comAnexo.push(...lida.anotacoes.flatMap((a) => a.fileId ?? []));
    const folha = await comoFolha(lida, reconhecido);
    if (comFiguras && !folha.fora && !folha.separada.reconhecida) {
      const figuras = await desenhadas(lida, folha.separada, parar);
      if (figuras) folha.figuras = figuras;
    }
    if (comFiguras && folha.fora !== "nao-abriu") {
      folha.foto = await lida.fotografar(PONTOS_DA_FOTO);
      if (!folha.separada.reconhecida && !folha.fora && lida.escondeLetras()) folha.duvidas = [...(folha.duvidas ?? []), "letras"];
    }
    // O resto do que se leu (traços, fundos, a estrutura) já fez o seu papel: não viaja para o trabalhador.
    return { ...folha, lida: { numero, textos: folha.lida.textos }, separada: { ...folha.separada, figuras: folha.separada.figuras.map((f) => ({ ...f, oQue: "tudo" as const })), figurasDaGrade: [], fundosDaPagina: [], estrutura: null } };
  } catch (erro) {
    parar?.throwIfAborted();
    // Uma página que não abre não derruba as outras: fica fora da comparação, e a pessoa é avisada.
    console.error(`ler a página ${numero}:`, erro);
    return queNaoAbriu(numero);
  } finally {
    lida?.soltar();
  }
}

/** Em cada ponto da página: o bastante para o "3" e o "8" de uma letra pequena não se confundirem. */
const PONTOS_DA_FOTO = 1.5;
/** Com este lado já se lê um número escrito numa planta. */
const LADO_DA_FIGURA = 900;
/** Mais fino que isto, em pontos, não é figura. */
const RISCO = 3;

/** Nulo quando uma não se deixou desenhar, ou quando o desenho é a página inteira: aí, das figuras, não se pode dizer nada. */
async function desenhadas(lida: FolhaLida, pg: PaginaSeparada, parar?: AbortSignal): Promise<Folha["figuras"] | null> {
  const saida: Omit<Figura, "pagina">[] = [];
  for (const f of [...pg.figuras, ...pg.figurasDaGrade]) {
    parar?.throwIfAborted();
    // Uma cor lisa atrás do texto não é figura.
    if (f.solta === "atras" && f.densidade <= 0.5) continue;
    // Nem um risco: ele se confere com o resto da tinta da página.
    if (Math.min(f.x2 - f.x1, f.y2 - f.y1) < RISCO) continue;
    if (f.palavras.length > LETRAS_DE_UM_DESENHO) return null;
    const caixa = { x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2 };
    try {
      const deReserva = lida.lida.textos.some((t) => t.letra.deReserva && t.base > f.y1 && t.base < f.y2 && t.xs[0]! < f.x2 && t.xs.at(-1)! > f.x1);
      saida.push({ caixa, deReserva, imagem: await lida.desenhar(caixa, f.oQue, { densidade: LADO_DA_FIGURA / Math.max(1, f.x2 - f.x1, f.y2 - f.y1), temFoto: f.temFoto, transparente: false }) });
    } catch (erro) {
      parar?.throwIfAborted();
      console.error(`desenhar uma figura da página ${pg.numero}:`, erro);
      return null;
    }
  }
  return saida;
}

type FolhaInteira = Folha & { lida: PaginaLida };

async function comoFolha({ lida: comoVeio, escala, naPagina, virada, campos, anotacoes, ligacoes, reclamou }: FolhaLida, reconhecido: ParaLer["reconhecido"]): Promise<FolhaInteira> {
  // Os traços e as cores que alguém pôs por cima do texto não são do texto: disso cuidam as anotações.
  const lida = { ...comoVeio, textos: comOsCampos(comoVeio.textos, campos).map(({ grifo: _g, riscado: _r, sublinhado: _s, comentarios: _c, ...p }) => p) };
  const separada = separar(lida);
  const folha: FolhaInteira = { lida, separada, naPagina, virada, campos: campos.map((c) => c.caixa), anotacoes: anotacoes.filter((a) => !["Link", "Widget", "Popup", "FreeText"].includes(a.subtype)).map(porInteiro), links: ligacoes };
  if (lida.estragada) return { ...folha, fora: "nao-abriu" };
  if (reclamou) folha.duvidas = ["pela-metade"];
  if (!separada.ehImagem && !(semTexto(separada) && !lida.textos.some((t) => !t.invisivel) && temDesenho(lida))) return folha;
  const texto = await reconhecido?.(lida.numero);
  if (!texto) return { ...folha, fora: "imagem" };
  const daImagem = texto.escala / escala;
  const { largura, altura } = separada;
  const giro = texto.giro ?? 0;
  const textos = paraPedacos(desentortar(emPe(texto.blocos, giro, { largura: largura * daImagem, altura: altura * daImagem }), texto.inclinacao), daImagem);
  // As palavras de uma folha de lado foram postas em pé para se lerem; o lugar delas na página é o de antes.
  const volta = giro === 90 ? [0, -1, 1, 0, 0, altura] : giro === 180 ? [-1, 0, 0, -1, largura, altura] : giro === 270 ? [0, 1, -1, 0, largura, 0] : [1, 0, 0, 1, 0, 0];
  const [l, a] = giro % 180 ? [altura, largura] : [largura, altura];
  return {
    lida: { ...lida, largura: l, altura: a, textos, tracos: [], fundos: [], desenhos: [], imagens: [], estrutura: null },
    separada: { ...separada, largura: l, altura: a, textos, figuras: [], grades: [], quadros: [], paineis: [], reguas: [], figurasDaGrade: [], tracosDaPagina: [], fundosDaPagina: [], ehImagem: false, reconhecida: true },
    naPagina: vezes(naPagina, volta),
  };
}

/** Tudo o que faz uma anotação ser ela: duas iguais nisto são a mesma, ainda que o arquivo tenha sido salvo de novo. */
function porInteiro(a: AnotacaoDoPdf): string {
  const { id: _i, ...resto } = a as AnotacaoDoPdf & Record<string, unknown>;
  const semNumeros = (v: unknown): unknown => (typeof v === "number" ? Math.round(v) : ArrayBuffer.isView(v) ? Array.from(v as Uint8Array, Math.round) : v);
  const de = ["subtype", "rect", "contentsObj", "titleObj", "color", "quadPoints", "inkLists", "vertices", "lineCoordinates", "borderStyle", "backgroundColor", "name"];
  return JSON.stringify(de.map((k) => semNumeros((resto as Record<string, unknown>)[k])), (_, v) => semNumeros(v));
}

/** Os arquivos que vão dentro do PDF: o nome de cada um e o resumo do que há nele. */
async function anexosDe(doc: DocumentoPdf, dasPaginas: readonly string[]): Promise<string[]> {
  const nomes = [...((await doc.getAttachments().catch(() => null))?.keys() ?? []), ...dasPaginas];
  return Promise.all(
    nomes.map(async (nome) => {
      const dentro = await doc.getAttachmentContent(nome).catch(() => null);
      if (!dentro) return `${nome} não se leu`;
      const resumo = new Uint8Array(await crypto.subtle.digest("SHA-256", dentro as Uint8Array<ArrayBuffer>));
      return `${dentro.length} ${Array.from(resumo, (b) => b.toString(16).padStart(2, "0")).join("")}`;
    }),
  );
}

const semTexto = (p: PaginaSeparada) => !p.textos.some((t) => t.texto.trim());
/** Sem nenhuma letra e com desenho: pode ser um texto todo feito de curvas. Uma página em branco não tem nada. */
const temDesenho = (l: PaginaLida) => l.imagens.length + l.desenhos.length > 0;

/** Primeiro `n`, depois `m`. */
const vezes = (m: readonly number[], n: readonly number[]) => [m[0]! * n[0]! + m[2]! * n[1]!, m[1]! * n[0]! + m[3]! * n[1]!, m[0]! * n[2]! + m[2]! * n[3]!, m[1]! * n[2]! + m[3]! * n[3]!, m[0]! * n[4]! + m[2]! * n[5]! + m[4]!, m[1]! * n[4]! + m[3]! * n[5]! + m[5]!];

function queNaoAbriu(numero: number): Folha {
  const [largura, altura] = [595.3, 841.9];
  const lida: PaginaLida = { numero, largura, altura, textos: [], tracos: [], fundos: [], desenhos: [], imagens: [], estrutura: null, comentarios: [], rabiscos: [], estragada: true };
  return { lida: { numero, textos: [] }, separada: separar(lida), naPagina: [1, 0, 0, -1, 0, altura], fora: "nao-abriu" };
}
