// COM QUE A PESSOA MARCA um trecho: uma das seis cores ou o sublinhado. A última escolhida na barra fica guardada.
import { CORES, type Anotacao, type Cor } from "../../contratos/anotacoes.ts";
import { criarLoja, usarLoja } from "../../pecas/loja.ts";

export type Marca = Cor | "sublinhado";
export const MARCAS: readonly Marca[] = [...CORES, "sublinhado"];
export const NOME_DA_MARCA: Record<Marca, string> = {
  amarelo: "Amarelo",
  laranja: "Laranja",
  rosa: "Rosa",
  lilas: "Lilás",
  azul: "Azul",
  verde: "Verde",
  sublinhado: "Sublinhado",
};

/** Com que está marcada. Nulo: só comentada, ou não é coisa que se marque. */
export function marcaDe(a: Anotacao): Marca | null {
  if (a.tipo === "sublinhado") return "sublinhado";
  return a.tipo === "grifo" || a.tipo === "area" ? a.cor : null;
}

const CHAVE = "leitor:grifo";
const guardada = localStorage.getItem(CHAVE) as Marca;
const loja = criarLoja<Marca>(MARCAS.includes(guardada) ? guardada : "amarelo");

export const marcaAtual = loja.ler;
export const usarMarcaAtual = () => usarLoja(loja);
export function guardarMarca(marca: Marca) {
  loja.mudar(() => marca);
  localStorage.setItem(CHAVE, marca);
}
