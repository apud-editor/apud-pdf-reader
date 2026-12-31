// A FICHA DE CADA FERRAMENTA: o nome, o grupo e o lugar de todas já estão aqui, como no protótipo. Quem faz a ferramenta
// usa a ficha dela em `ferramenta(FICHAS["dividir"], …)`; enquanto ninguém usa, ela não aparece em lugar nenhum.
import type { EncaixeDe } from "../encaixes/index.ts";
import { aoAcharImagens, textoLidoDe } from "../leitura/escaneado/texto-lido.ts";

export type Ficha = Pick<EncaixeDe<"ferramenta">, "id" | "ordem" | "grupo" | "nome" | "noMenu" | "aparece" | "quandoMudar">;

export const FICHAS = {
  juntar: { id: "juntar", ordem: 10, grupo: "organizar", nome: "Juntar PDFs", noMenu: "Juntar com outro PDF…" },
  dividir: { id: "dividir", ordem: 20, grupo: "organizar", nome: "Dividir", noMenu: "Dividir…" },
  organizar: { id: "organizar", ordem: 30, grupo: "organizar", nome: "Organizar páginas", noMenu: "Organizar páginas…" },
  diminuir: { id: "diminuir", ordem: 40, grupo: "organizar", nome: "Diminuir o tamanho", noMenu: "Diminuir o tamanho…" },
  numerar: { id: "numerar", ordem: 50, grupo: "organizar", nome: "Numerar páginas", noMenu: "Numerar páginas…" },
  "pdf-em-word": { id: "pdf-em-word", ordem: 110, grupo: "converter", nome: "PDF em Word", noMenu: "Converter em Word…" },
  "pdf-em-imagens": { id: "pdf-em-imagens", ordem: 120, grupo: "converter", nome: "PDF em imagens", noMenu: "Converter em imagens…" },
  "pdf-em-excel": { id: "pdf-em-excel", ordem: 130, grupo: "converter", nome: "PDF em Excel", noMenu: "Converter em Excel…" },
  // Estas começam por outro arquivo: não servem para o PDF que está aberto.
  "word-em-pdf": { id: "word-em-pdf", ordem: 140, grupo: "converter", nome: "Word em PDF", noMenu: "Word em PDF…", aparece: () => false },
  "imagens-em-pdf": { id: "imagens-em-pdf", ordem: 150, grupo: "converter", nome: "Imagens em PDF", noMenu: "Imagens em PDF…", aparece: () => false },
  cobrir: { id: "cobrir", ordem: 210, grupo: "proteger", nome: "Cobrir dados", noMenu: "Cobrir dados…" },
  "colocar-senha": { id: "colocar-senha", ordem: 220, grupo: "proteger", nome: "Colocar senha", noMenu: "Colocar senha…", aparece: (l) => !l.pdf.temSenha },
  "tirar-senha": { id: "tirar-senha", ordem: 230, grupo: "proteger", nome: "Tirar a senha", noMenu: "Tirar a senha…", aparece: (l) => l.pdf.temSenha },
  assinar: { id: "assinar", ordem: 250, grupo: "proteger", nome: "Assinar", noMenu: "Assinar…" },
  "marca-dagua": { id: "marca-dagua", ordem: 260, grupo: "proteger", nome: "Marca-d'água", noMenu: "Pôr marca-d'água…" },
  reconhecer: { id: "reconhecer", ordem: 310, grupo: "conferir", nome: "Reconhecer o texto", noMenu: "Reconhecer o texto…", aparece: (l) => l.escaneado || !!textoLidoDe(l.pdf)?.temImagens, quandoMudar: aoAcharImagens },
  comparar: { id: "comparar", ordem: 320, grupo: "conferir", nome: "Comparar dois PDFs", noMenu: "Comparar com outro PDF…" },
  consertar: { id: "consertar", ordem: 330, grupo: "conferir", nome: "Consertar PDF", noMenu: "Consertar…" },
  "pdf-a": { id: "pdf-a", ordem: 340, grupo: "conferir", nome: "Converter em PDF/A", noMenu: "Converter em PDF/A…" },
} satisfies Record<string, Ficha>;

export const GRUPOS = [
  { id: "organizar", nome: "Organizar e diminuir" },
  { id: "converter", nome: "Converter" },
  { id: "proteger", nome: "Proteger e assinar" },
  { id: "conferir", nome: "Conferir e guardar" },
] as const satisfies { id: Ficha["grupo"]; nome: string }[];
