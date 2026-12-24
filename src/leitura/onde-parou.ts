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
  /** O que identifica o arquivo, para achá-lo se ele mudar de pasta: o tamanho, em bytes, e a marca da oficina. */
  tamanho?: number;
  marca?: string;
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
/** Sem `marca`, vale a que já se sabia: quem guarda o lugar não sabe do arquivo. */
export const guardarParada = (p: Parada) =>
  paradas.mudar((lista) => {
    const antes = lista.find((x) => chaveDoCaminho(x.caminho) === chaveDoCaminho(p.caminho));
    const marca = p.marca ?? marcas.get(chaveDoCaminho(p.caminho)) ?? antes?.marca;
    return [{ ...p, ...daMarca(marca) }, ...outras(lista, p.caminho)].slice(0, MAXIMO);
  });
export const esquecerParada = (caminho: string) => paradas.mudar((lista) => outras(lista, caminho));

/** As dos PDFs que se abriram agora. A parada pode ainda não existir quando a marca chega. */
const marcas = new Map<string, string>();
/** A marca começa pelo tamanho: "36913-9f86d0…" (caixa `guarda`). */
const daMarca = (marca: string | undefined) => {
  const tamanho = Number(marca?.split("-")[0]);
  return marca && tamanho > 0 ? { tamanho, marca } : {};
};

/** O arquivo abriu, ou acabou de ser gravado: é por aqui que se acha o mesmo em outra pasta. */
export function identificar(caminho: string, marca: string) {
  if (!daMarca(marca).marca) return;
  marcas.set(chaveDoCaminho(caminho), marca);
  const antes = paradaDe(caminho);
  // Sem passá-la para a frente das outras.
  if (antes && antes.marca !== marca) paradas.mudar((lista) => lista.map((p) => (p === antes ? { ...p, ...daMarca(marca) } : p)));
}

/** A pessoa passa a ler outro arquivo, igual a este: começa no mesmo lugar e com o mesmo tamanho. */
export function copiarParada(de: string, para: { caminho: string; nome: string }) {
  const { tamanho: _t, marca: _m, ...lugar } = paradaDe(de) ?? {};
  if ("caminho" in lugar) guardarParada({ ...(lugar as Parada), ...para, quando: new Date().toISOString() });
}

/** O arquivo mudou de pasta. Se ele já tinha sido aberto na nova, fica a parada mais recente das duas. */
export function mudarParada(de: string, para: { caminho: string; nome: string }) {
  const velha = paradaDe(de);
  if (!velha || chaveDoCaminho(de) === chaveDoCaminho(para.caminho)) return;
  const nova = paradaDe(para.caminho);
  paradas.mudar((lista) => {
    const resto = outras(outras(lista, de), para.caminho);
    return nova && nova.quando > velha.quando ? [nova, ...resto] : [{ ...velha, ...para }, ...resto];
  });
}
