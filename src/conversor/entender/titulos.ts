// Os títulos: quando a estrutura não diz, aparecem pelo tamanho e pelo negrito, com o sumário do PDF de testemunha.
import type { ItemDoSumarioLido } from "../ler/tipos.ts";
import type { PaginaEmBlocos, TextoColocado } from "./blocos.ts";
import { maisComum, meio } from "./linhas.ts";
import { textoDaLinha } from "./paragrafos.ts";

const chaveDoTexto = (t: string) => t.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");
const textoInteiro = (t: TextoColocado) => t.cru.linhas.map(textoDaLinha).join(" ");

const ehNegrito = (t: TextoColocado) => {
  const ps = t.cru.linhas.flatMap((l) => l.pedacos);
  const total = ps.reduce((s, p) => s + p.texto.length, 0);
  return ps.reduce((s, p) => s + (p.letra.negrito ? p.texto.length : 0), 0) > total * 0.85;
};

export function acharTitulos(paginas: PaginaEmBlocos[], corpo: number, sumario: ItemDoSumarioLido[]): void {
  const textos = paginas.flatMap((p) => p.colocados.filter((c): c is TextoColocado => c.tipo === "texto"));
  const jaDitos = textos.filter((t) => t.papel === "titulo" && t.nivel > 0).length;
  // A estrutura já diz quais são os títulos: só falta o nível dos que vieram sem.
  const podeAdivinhar = (t: TextoColocado) => !t.dito || jaDitos === 0;
  const noSumario = new Map<string, number>();
  for (const s of sumario) if (s.pagina !== null) {
    const k = chaveDoTexto(s.titulo);
    if (k.length >= 2) noSumario.set(`${s.pagina} ${k}`, s.nivel);
  }
  const totalDeLetras = textos.reduce((s, t) => s + textoInteiro(t).length, 0);

  interface Candidato {
    t: TextoColocado;
    chave: string;
    tamanho: number;
    negrito: boolean;
    dito: number | null;
    letras: number;
  }
  const candidatos: Candidato[] = [];
  textos.forEach((t, i) => {
    if (t.papel !== "texto" && !(t.papel === "titulo" && t.nivel === 0)) return;
    const semNivel = t.papel === "titulo";
    if (!semNivel && (!podeAdivinhar(t) || t.quadro || t.assina)) return;
    const texto = textoInteiro(t);
    const tamanho = meio(t.cru.linhas[0]!.tamanho);
    const negrito = ehNegrito(t);
    const k = chaveDoTexto(texto);
    const dito = noSumario.get(`${t.pagina} ${k}`) ?? null;
    const maior = tamanho >= corpo * 1.14;
    const seguinte = textos[i + 1];
    const seguidoDeTexto = !!seguinte && !(ehNegrito(seguinte) && seguinte.cru.linhas[0]!.tamanho <= tamanho && textoInteiro(seguinte).length < 60 && !maior);
    const curto = texto.length <= (maior ? 200 : 120) && t.cru.linhas.length <= (maior ? 4 : 2);
    const temLetra = /\p{L}{2}/u.test(texto);
    const sinal = t.cru.marcador?.tipo === "sinal";
    const forte = negrito && tamanho >= corpo * 0.98 && !/[.;,]$/.test(texto) && !(t.cru.marcador && t.cru.linhas.length > 1) && seguidoDeTexto && t.lugar.x2 - t.cru.linhas[0]!.x2 > 5;
    if (semNivel || (dito !== null && curto) || (curto && temLetra && !sinal && (maior ? !/[,;]$/.test(texto) : forte))) candidatos.push({ t, chave: `${tamanho}${negrito ? "n" : ""}`, tamanho, negrito, dito, letras: texto.length });
  });
  if (!candidatos.length) return;
  const chaves = [...new Set(candidatos.map((c) => c.chave))]
    .map((chave) => {
      const cs = candidatos.filter((c) => c.chave === chave);
      return { chave, tamanho: cs[0]!.tamanho, negrito: cs[0]!.negrito, letras: cs.reduce((s, c) => s + c.letras, 0), ditos: maisComum(cs.filter((c) => c.dito !== null).map((c) => [c.dito!, 1] as [number, number])) };
    })
    // Se um quarto do PDF está nessa letra, ela é a do texto, e não a dos títulos.
    .filter((c) => c.letras < Math.max(120, totalDeLetras * 0.3) || c.ditos !== undefined || c.tamanho > corpo * 1.5)
    .sort((a, b) => b.tamanho - a.tamanho || Number(b.negrito) - Number(a.negrito));
  const nivelDa = new Map<string, number>();
  let ultimo = 0;
  for (const c of chaves) {
    const n = Math.min(6, Math.max(1, c.ditos ?? ultimo + 1));
    nivelDa.set(c.chave, n);
    ultimo = Math.max(ultimo, n);
  }
  for (const c of candidatos) {
    const n = c.dito !== null ? Math.min(6, c.dito) : nivelDa.get(c.chave);
    if (n === undefined) {
      if (c.t.papel === "titulo") c.t.papel = "texto";
      continue;
    }
    c.t.papel = "titulo";
    c.t.nivel = n;
  }
}
