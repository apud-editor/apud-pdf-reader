// AS PASTAS DE MENTIRA, só para o `npm run dev`: `?estante=cheia` (as do protótipo) ou `?estante=2000` (para medir).
// `?abertos=3` são três PDFs abertos e nenhuma pasta; com `&parou=2`, o último parou na página 2; com `&nome=…` e
// `&paginas=…`, ele se chama assim e tem tantas páginas. Os PDFs são inventados na hora. Não vai no programa.
import { paradas, type Parada } from "../../leitura/onde-parou.ts";
import { ponte } from "../../ponte/index.ts";
import type { FichaDoPdf, PonteDasPastas, Recusa } from "../../ponte/pastas.ts";
import { favoritos } from "../escolhas.ts";
import { pdfInventado, type Inventado } from "./pdf-inventado.ts";

interface Falso extends Inventado {
  pasta: string;
  /** Há quantos dias mudou ou foi aberto. */
  dias: number;
  parou?: number;
  defeito?: Recusa | "senha.pdf" | "estragado.pdf";
}

const DIA = 86_400_000;
const hoje = Date.now() - DIA / 24;

const HORTA = "/testes/pdfs/horta.pdf";
const CHEIA: Falso[] = [
  { titulo: "Contrato de aluguel", pasta: "Casa", paginas: 2, parou: 1, dias: 0 },
  { titulo: "Manual da máquina de lavar", pasta: "Casa", paginas: 48, dias: 0 },
  { titulo: "Apostila de estatística", pasta: "Faculdade", paginas: 120, parou: 31, dias: 1, cor: [0.55, 0.69, 0.79] },
  { titulo: "O alienista", pasta: "Livros", paginas: 64, parou: 9, dias: 1 },
  { titulo: "Edital do concurso", pasta: "Downloads", paginas: 22, dias: 2 },
  { titulo: "Receitas da família", pasta: "Casa", paginas: 30, parou: 7, dias: 6 },
  { titulo: "Guia de trilhas", pasta: "Livros", paginas: 40, dias: 9, cor: [0.83, 0.9, 0.93], cheia: true },
  { titulo: "História do Brasil", pasta: "Livros", paginas: 210, parou: 88, dias: 12, cor: [0.66, 0.29, 0.19], cheia: true },
  { titulo: "Planta do apartamento 32", pasta: "Casa", paginas: 1, dias: 15, deitada: true },
  { titulo: "Cifras de violão", pasta: "Downloads", paginas: 12, dias: 20 },
  { titulo: "Nota fiscal", pasta: "Downloads", paginas: 1, dias: 25, defeito: "estragado.pdf" },
  { titulo: "Imposto de renda", pasta: "Casa", paginas: 9, dias: 34, defeito: "senha.pdf" },
  { titulo: "Relatório da obra com um nome bem comprido, desses que não cabem em duas linhas de jeito nenhum", pasta: "Downloads", paginas: 18, dias: 400 },
  { titulo: "Fotos da viagem", pasta: "Downloads", paginas: 80, dias: 60, defeito: "na-nuvem" },
];

const pedido = new URLSearchParams(location.search);
const quantos = Number(pedido.get("estante"));
const MUITOS = (n: number): Falso[] =>
  Array.from({ length: n }, (_, i) => ({
    titulo: `Documento ${i + 1}`,
    pasta: ["Casa", "Downloads", "Faculdade", "Livros"][i % 4]!,
    paginas: 1 + ((i * 7) % 20),
    dias: i / 5,
    cor: [0.4 + ((i * 3) % 7) / 12, 0.4 + ((i * 5) % 7) / 12, 0.4 + (i % 7) / 12],
    cheia: i % 3 === 0,
  }));

const ABERTOS = (n: number): Falso[] => {
  const [primeiro, ...resto] = CHEIA.filter((f) => !f.defeito).slice(0, n);
  if (!primeiro) return [];
  const ultimo: Falso = {
    ...primeiro,
    titulo: pedido.get("nome") ?? "Guia de plantas para a varanda e a janela",
    paginas: Number(pedido.get("paginas") ?? 26),
    parou: Number(pedido.get("parou") ?? 1),
    cor: [0.78, 0.48, 0.34],
    cheia: true,
  };
  return [ultimo, ...resto.map((f, i) => ({ ...f, parou: f.parou ?? 1, dias: i + 1 }))];
};

const qual = pedido.get("estante");
const abertos = Number(pedido.get("abertos"));
const falsos = abertos ? ABERTOS(abertos) : qual === "cheia" ? CHEIA : quantos ? MUITOS(quantos) : [];
const RAIZ = "C:\\Pessoa\\";
const caminhoDe = (f: Falso) => `${RAIZ}${f.pasta}\\${f.titulo}.pdf`;
const porCaminho = new Map(falsos.map((f) => [caminhoDe(f), f]));
const fichaDe = (f: Falso): FichaDoPdf => ({
  caminho: caminhoDe(f),
  nome: `${f.titulo}.pdf`,
  tamanho: f.titulo.length * 1000 + f.paginas,
  mudou: Math.round(hoje - f.dias * DIA),
  naNuvem: f.defeito === "na-nuvem",
});

let escolhidas = falsos.length && !abertos ? ["Casa", "Downloads", "Faculdade", "Livros"].map((p) => RAIZ + p) : [];
if (qual === "cheia") escolhidas.push("E:\\Pen drive");

if (falsos.length && (abertos || !paradas.ler().length)) {
  const parada = (caminho: string, nome: string, pagina: number, paginas: number, quando: number): Parada => ({
    caminho,
    nome,
    pagina,
    paginas,
    lugar: { pagina },
    zoom: 1,
    ajuste: "largura",
    quando: new Date(quando).toISOString(),
  });
  paradas.mudar(() => [
    ...(abertos ? [] : [parada(HORTA, "Horta em vasos.pdf", 2, 6, Date.now() - 60_000)]),
    ...falsos.filter((f) => f.parou).map((f) => parada(caminhoDe(f), `${f.titulo}.pdf`, f.parou!, f.paginas, hoje - f.dias * DIA)),
  ]);
  favoritos.mudar(() => (qual === "cheia" ? [CHEIA[3]!, CHEIA[5]!].map((f) => ({ caminho: caminhoDe(f), nome: `${f.titulo}.pdf` })) : []));
}

const demora = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const pastasDeMentira: PonteDasPastas = {
  escolhidas: async () => [...escolhidas],
  async escolher() {
    const nova = `${RAIZ}Escolhida`;
    if (!escolhidas.includes(nova)) escolhidas = [...escolhidas, nova];
    return nova;
  },
  async tirar(caminho) {
    escolhidas = escolhidas.filter((e) => e !== caminho);
  },
  async listar(caminho) {
    await demora(30);
    if (!caminho.startsWith(RAIZ)) throw "sumiu" satisfies Recusa;
    return { pdfs: falsos.filter((f) => RAIZ + f.pasta === caminho).map(fichaDe), cortada: false };
  },
  async ficha(caminho) {
    if (caminho === HORTA) return { caminho, nome: "horta.pdf", tamanho: 1, mudou: hoje, naNuvem: false };
    const f = porCaminho.get(caminho);
    if (!f) throw "sumiu" satisfies Recusa;
    return fichaDe(f);
  },
  async lerSemBaixar(caminho) {
    if (caminho === HORTA) return ponte.lerArquivo(HORTA);
    const f = porCaminho.get(caminho);
    if (!f) throw "sumiu" satisfies Recusa;
    if (f.defeito === "na-nuvem") throw f.defeito;
    return f.defeito ? ponte.lerArquivo(`/testes/pdfs/${f.defeito}`) : pdfInventado(f);
  },
  aoVoltar(aviso) {
    window.addEventListener("focus", aviso);
    return () => window.removeEventListener("focus", aviso);
  },
};
