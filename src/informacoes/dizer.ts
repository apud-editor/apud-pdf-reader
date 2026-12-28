// As informações do PDF, nas palavras da pessoa.
import type { Anotacao, EstadoDaGravacao } from "../contratos/anotacoes.ts";
import type { Pagina, PdfAberto } from "../contratos/pdf.ts";

const numero = (v: number, casas: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: casas });

/** Como o Windows mostra: 1 KB são 1024 bytes. */
export function tamanhoDoArquivo(bytes: number): string {
  if (bytes < 1024) return bytes === 1 ? "1 byte" : `${bytes} bytes`;
  if (bytes < 999.5 * 1024) return `${numero(bytes / 1024, 0)} KB`;
  if (bytes < 999.95 * 1024 ** 2) return `${numero(bytes / 1024 ** 2, 1)} MB`;
  return `${numero(bytes / 1024 ** 3, 1)} GB`;
}

const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Hoje, às 9h40", "Ontem, às 21h", "12 de março de 2026". */
export function quando(data: Date, agora = new Date()): string {
  const dias = Math.round((dia(agora) - dia(data)) / 86_400_000);
  if (dias !== 0 && dias !== 1) return data.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  const [h, min] = [data.getHours(), data.getMinutes()];
  return `${dias ? "Ontem" : "Hoje"}, ${h === 1 ? "à" : "às"} ${h}h${min ? String(min).padStart(2, "0") : ""}`;
}

/** Os nomes que o Windows mostra, e os que ele guarda no disco. */
const PASTAS: Record<string, string> = {
  documents: "Documentos",
  desktop: "Área de Trabalho",
  pictures: "Imagens",
  music: "Músicas",
  videos: "Vídeos",
};

/** "Documentos › Casa". O que é da pessoa começa na pasta dela, e não em "C:". */
export function ondeEsta(caminho: string): string {
  const partes = caminho.split(/[\\/]/).filter((p) => p && p !== "?");
  partes.pop();
  const dela = /^[a-z]:$/i.test(partes[0] ?? "") && /^(users|usuários)$/i.test(partes[1] ?? "") && partes.length > 3 && !/^public$/i.test(partes[2]!);
  const curtas = dela ? partes.slice(3) : partes;
  // Dentro do OneDrive, as pastas do Windows têm os mesmos nomes.
  const traduz = (p: string, i: number) => (dela && (i === 0 || (i === 1 && /^onedrive/i.test(curtas[0]!))) ? (PASTAS[p.toLowerCase()] ?? p) : p);
  return curtas.map(traduz).join(" › ") || "—";
}

/** Largura e altura em milímetros, em pé. */
const PAPEIS: readonly [nome: string, largura: number, altura: number][] = [
  ["A3", 297, 420],
  ["A4", 210, 297],
  ["A5", 148, 210],
  ["A6", 105, 148],
  ["B5", 176, 250],
  ["Carta", 215.9, 279.4],
  ["Ofício", 215.9, 355.6],
  ["Ofício", 216, 330],
];
const MM = 25.4 / 72;
/** Cada programa arredonda o papel a seu modo. */
const FOLGA = 2;

type Medida = Pick<Pagina, "largura" | "altura" | "giro" | "unidade">;

function medir({ largura, altura, giro, unidade = 1 }: Medida) {
  const [l, a] = [largura * unidade * MM, altura * unidade * MM];
  return giro % 180 ? { l: a, a: l } : { l, a };
}

function papel(p: Medida): string {
  const { l, a } = medir(p);
  const [menor, maior] = [Math.min(l, a), Math.max(l, a)];
  const achado = PAPEIS.find(([, x, y]) => Math.abs(menor - x) <= FOLGA && Math.abs(maior - y) <= FOLGA);
  if (achado) return `em ${achado[0]}`;
  return `de ${numero(l / 10, 1)} × ${numero(a / 10, 1)} cm`;
}

/** "em A4", ou nada quando nenhuma página abre. Num PDF comprido, para assim que acha dois papéis. */
export async function papelDoPdf(pdf: PdfAberto, parar?: AbortSignal): Promise<string | null> {
  let achado: string | null = null;
  for (let de = 1; de <= pdf.paginas && !parar?.aborted; de += 50) {
    const numeros = Array.from({ length: Math.min(50, pdf.paginas - de + 1) }, (_, i) => de + i);
    for (const p of await Promise.all(numeros.map((n) => pdf.pagina(n).catch(() => null)))) {
      if (!p) continue;
      const este = papel(p);
      if (achado && achado !== este) return "de tamanhos diferentes";
      achado = este;
    }
  }
  return achado;
}

/** O que a pessoa destacou no leitor: grifos, sublinhados e áreas. O que veio de outro programa não é "seu". */
export const seusGrifos = (lista: readonly Anotacao[]) =>
  lista.filter((a) => !a.deFora && (a.tipo === "sublinhado" || ((a.tipo === "grifo" || a.tipo === "area") && a.cor !== null))).length;

export function dizerGrifos(quantos: number, estado: EstadoDaGravacao): string {
  if (!quantos) return "Nenhum";
  const s = quantos === 1 ? "" : "s";
  if (estado === "gravado") return `${quantos}, gravado${s} neste PDF`;
  // A caminho do arquivo, ou à espera de a pessoa salvar: o número basta.
  return estado === "gravando" || estado === "por-salvar" ? String(quantos) : `${quantos}, ainda não gravado${s} neste PDF`;
}
