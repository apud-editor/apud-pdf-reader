// ONDE A PESSOA PAROU em cada PDF, guardado neste computador. A leitura escreve (parte 2a) e o Início lê (parte 2d).
import type { Lugar } from "../contratos/pdf.ts";
import { criarLoja } from "../pecas/loja.ts";

export interface Parada {
  caminho: string;
  nome: string;
  paginas: number;
  pagina: number;
  /** O alto da janela: para voltar, `irPara(lugar, { folga: 0 })`. */
  lugar: Lugar;
  zoom: number;
  ajuste: "livre" | "largura" | "pagina";
  /** A última vez que o PDF esteve aberto, em ISO 8601. */
  quando: string;
}

const CHAVE = "leitor:onde-parou";
const MAXIMO = 500;

function guardadas(): readonly Parada[] {
  try {
    const lidas: unknown = JSON.parse(localStorage.getItem(CHAVE) ?? "[]");
    return Array.isArray(lidas) ? lidas.filter((p: Partial<Parada> | null) => typeof p?.caminho === "string" && !!p.lugar) : [];
  } catch {
    return [];
  }
}

/** A mais recente primeiro. */
export const paradas = criarLoja<readonly Parada[]>(guardadas());
paradas.ouvir(() => {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(paradas.ler()));
  } catch (erro) {
    console.warn(erro);
  }
});

/** No Windows, maiúscula e minúscula são o mesmo arquivo, e as duas barras também. */
export const chaveDoCaminho = (caminho: string) => caminho.replaceAll("/", "\\").toLocaleLowerCase();
const outras = (lista: readonly Parada[], caminho: string) => lista.filter((p) => chaveDoCaminho(p.caminho) !== chaveDoCaminho(caminho));

export const paradaDe = (caminho: string) => paradas.ler().find((p) => chaveDoCaminho(p.caminho) === chaveDoCaminho(caminho));
export const guardarParada = (p: Parada) => paradas.mudar((lista) => [p, ...outras(lista, p.caminho)].slice(0, MAXIMO));
export const esquecerParada = (caminho: string) => paradas.mudar((lista) => outras(lista, caminho));
