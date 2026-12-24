// O caminho de um PDF até o Word: ler cada página, entender o conjunto, escrever.
import type { PdfEmWord, ValeConferir } from "../contratos/conversor.ts";
import { entender, semRepetir } from "./entender/index.ts";
import type { Documento } from "./entender/documento.ts";
import { separar, type PaginaSeparada } from "./entender/separar.ts";
import { escrever } from "./escrever/index.ts";
import { LeitorDoPdf, type FolhaLida } from "./ler/index.ts";
import { abrir, type MotorDoPdf } from "./ler/pdfjs.ts";
import { paraPedacos } from "./ler/reconhecido.ts";
import type { Comentario } from "./ler/tipos.ts";

export type Pedido = Parameters<PdfEmWord>[0];

/** Lê e entende, sem escrever: é o que os testes olham. */
export async function lerEEntender(motor: MotorDoPdf, pedido: Pedido): Promise<Documento> {
  const { parar } = pedido;
  parar?.throwIfAborted();
  const { doc, estragos, fechar } = await abrir(motor, pedido.pdf, pedido.senha);
  try {
    const leitor = new LeitorDoPdf(motor.pdfjs, doc, estragos);
    const escolhidas = pedido.paginas ? [...new Set(pedido.paginas)].filter((n) => Number.isInteger(n) && n >= 1 && n <= doc.numPages).sort((a, b) => a - b) : Array.from({ length: doc.numPages }, (_, i) => i + 1);
    const paginas: PaginaSeparada[] = [];
    const comentarios: Comentario[] = [];
    const conferir: ValeConferir[] = [];
    for (const [i, numero] of escolhidas.entries()) {
      parar?.throwIfAborted();
      try {
        const folha = await leitor.pagina(numero);
        try {
          const pagina = await prepararPagina(folha, pedido, conferir);
          if (folha.lida.estragada) conferir.push({ pagina: numero, motivo: "pagina-nao-abriu" });
          paginas.push(pagina);
          comentarios.push(...folha.lida.comentarios);
        } finally {
          folha.soltar();
        }
      } catch {
        parar?.throwIfAborted();
        // Uma página que não abre não derruba as outras: fica em branco no lugar dela, e a pessoa é avisada.
        conferir.push({ pagina: numero, motivo: "pagina-nao-abriu" });
        paginas.push(emBranco(numero, paginas.at(-1)));
      }
      pedido.aoAndar?.(i + 1, escolhidas.length);
    }
    parar?.throwIfAborted();
    return entender({ paginas, comentarios, sobre: await leitor.sobre(), totalDoPdf: doc.numPages, conferir });
  } finally {
    await fechar();
  }
}

async function prepararPagina(folha: FolhaLida, pedido: Pedido, conferir: ValeConferir[]): Promise<PaginaSeparada> {
  const { numero } = folha.lida;
  const pagina = separar(folha.lida);
  if (pagina.ehImagem) {
    const texto = await pedido.reconhecido?.(numero);
    const textos = texto ? paraPedacos(texto.blocos, texto.escala / folha.escala) : [];
    if (textos.length) return { ...pagina, textos, figuras: [], ehImagem: false, reconhecida: true };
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

function emBranco(numero: number, modelo: PaginaSeparada | undefined): PaginaSeparada {
  return { numero, largura: modelo?.largura ?? 595.3, altura: modelo?.altura ?? 841.9, textos: [], grades: [], quadros: [], paineis: [], reguas: [], figuras: [], figurasDaGrade: [], estrutura: null, tracosDaPagina: [], fundosDaPagina: [], ehImagem: false, reconhecida: false };
}

export function criarPdfEmWord(motor: MotorDoPdf): PdfEmWord {
  return async (pedido) => {
    const documento = await lerEEntender(motor, pedido);
    const { arquivo, conferir } = await escrever(documento);
    pedido.parar?.throwIfAborted();
    return { arquivo, conferir: semRepetir([...documento.conferir, ...conferir]) };
  };
}
