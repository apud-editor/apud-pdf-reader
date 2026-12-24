// O caminho de um PDF até o Word: ler cada página, entender o conjunto, escrever.
import type { PdfEmWord, ValeConferir } from "../contratos/conversor.ts";
import type { Acabador, Resto } from "./acabar.ts";
import { separar, type PaginaSeparada } from "./entender/separar.ts";
import { LeitorDoPdf, type FolhaLida } from "./ler/index.ts";
import { abrir, type MotorDoPdf } from "./ler/pdfjs.ts";
import { desentortar, emPe, paraPedacos } from "./ler/reconhecido.ts";
import type { Comentario } from "./ler/tipos.ts";

export type Pedido = Parameters<PdfEmWord>[0];

export function criarPdfEmWord(motor: MotorDoPdf, novoAcabador: () => Acabador): PdfEmWord {
  return async (pedido) => {
    const acabador = novoAcabador();
    try {
      const resto = await ler(motor, pedido, acabador);
      return await ouParar(acabador.acabar(resto), pedido.parar);
    } finally {
      acabador.fechar();
    }
  };
}

/** Quem cancela não espera o que já começou. */
function ouParar<T>(trabalho: Promise<T>, parar?: AbortSignal): Promise<T> {
  return new Promise((certo, errado) => {
    parar?.throwIfAborted();
    parar?.addEventListener("abort", () => errado(parar.reason as Error), { once: true });
    trabalho.then(certo, errado);
  });
}

async function ler(motor: MotorDoPdf, pedido: Pedido, acabador: Pick<Acabador, "pagina">): Promise<Resto> {
  const { parar } = pedido;
  parar?.throwIfAborted();
  const { doc, estragos, fechar } = await abrir(motor, pedido.pdf, pedido.senha);
  try {
    const leitor = new LeitorDoPdf(motor.pdfjs, doc, estragos);
    const escolhidas = pedido.paginas ? [...new Set(pedido.paginas)].filter((n) => Number.isInteger(n) && n >= 1 && n <= doc.numPages).sort((a, b) => a - b) : Array.from({ length: doc.numPages }, (_, i) => i + 1);
    let anterior: Pick<PaginaSeparada, "largura" | "altura"> | undefined;
    const entregar = (pagina: PaginaSeparada) => {
      anterior = { largura: pagina.largura, altura: pagina.altura };
      acabador.pagina(pagina);
    };
    const comentarios: Comentario[] = [];
    const conferir: ValeConferir[] = [];
    for (const [i, numero] of escolhidas.entries()) {
      parar?.throwIfAborted();
      try {
        const folha = await leitor.pagina(numero);
        try {
          const pagina = await prepararPagina(folha, pedido, conferir);
          if (folha.lida.estragada) conferir.push({ pagina: numero, motivo: "pagina-nao-abriu" });
          entregar(pagina);
          comentarios.push(...folha.lida.comentarios);
        } finally {
          folha.soltar();
        }
      } catch {
        parar?.throwIfAborted();
        // Uma página que não abre não derruba as outras: fica em branco no lugar dela, e a pessoa é avisada.
        conferir.push({ pagina: numero, motivo: "pagina-nao-abriu" });
        entregar(emBranco(numero, anterior));
      }
      pedido.aoAndar?.(i + 1, escolhidas.length);
    }
    parar?.throwIfAborted();
    return { comentarios, sobre: await leitor.sobre(), totalDoPdf: doc.numPages, conferir };
  } finally {
    await fechar();
  }
}

async function prepararPagina(folha: FolhaLida, pedido: Pedido, conferir: ValeConferir[]): Promise<PaginaSeparada> {
  const { numero } = folha.lida;
  const pagina = separar(folha.lida);
  if (pagina.ehImagem) {
    const texto = await pedido.reconhecido?.(numero);
    const escala = texto ? texto.escala / folha.escala : 1;
    const { largura, altura } = pagina;
    const giro = texto?.giro ?? 0;
    const textos = texto ? paraPedacos(desentortar(emPe(texto.blocos, giro, { largura: largura * escala, altura: altura * escala }), texto.inclinacao), escala) : [];
    if (textos.length) return { ...pagina, ...(giro % 180 && { largura: altura, altura: largura }), textos, figuras: [], tracosDaPagina: [], fundosDaPagina: [], ehImagem: false, reconhecida: true };
    conferir.push({ pagina: numero, motivo: "pagina-virou-imagem" });
  }
  const comFundo = pagina.figuras.some((f) => f.solta === "atras");
  for (const f of [...pagina.figuras, ...pagina.figurasDaGrade]) {
    pedido.parar?.throwIfAborted();
    try {
      f.imagem = await folha.desenhar(f, f.oQue, { densidade: f.densidade, temFoto: f.temFoto, transparente: f.oQue !== "tudo" && (f.solta !== null || (comFundo && !f.temFoto)) });
    } catch {
      // Sem o desenho, ficam as palavras dele.
      conferir.push({ pagina: numero, motivo: "desenho-virou-imagem" });
    }
  }
  return pagina;
}

function emBranco(numero: number, modelo: Pick<PaginaSeparada, "largura" | "altura"> | undefined): PaginaSeparada {
  return { numero, largura: modelo?.largura ?? 595.3, altura: modelo?.altura ?? 841.9, textos: [], grades: [], quadros: [], paineis: [], reguas: [], figuras: [], figurasDaGrade: [], estrutura: null, tracosDaPagina: [], fundosDaPagina: [], ehImagem: false, reconhecida: false };
}
