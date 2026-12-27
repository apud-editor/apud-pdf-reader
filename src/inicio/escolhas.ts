// O QUE A PESSOA ESCOLHEU no Início: os favoritos, o que ela tirou da lista e o jeito de ver. Fica guardado neste
// computador (ver `guardado`).
import { chaveDoCaminho } from "../leitura/onde-parou.ts";
import { avisar } from "../pecas/Aviso.tsx";
import { guardado } from "../pecas/guardado.ts";

export interface Favorito {
  caminho: string;
  nome: string;
}

/** Quando cada PDF saiu do Início (ISO 8601), pela chave do caminho. Aberto de novo depois disso, ele volta. */
export type Tirados = Readonly<Record<string, string>>;
export type Modo = "miniaturas" | "lista";

const eFavorito = (f: Partial<Favorito> | null): f is Favorito => typeof f?.caminho === "string" && typeof f.nome === "string";

export const favoritos = guardado<readonly Favorito[]>(
  "leitor:favoritos",
  [],
  (l) => (Array.isArray(l) ? l.filter(eFavorito) : null),
  "O favorito não ficou guardado",
);
export const tirados = guardado<Tirados>("leitor:tirados-do-inicio", {}, (l) => (l && typeof l === "object" && !Array.isArray(l) ? (l as Tirados) : null));
export const modo = guardado<Modo>("leitor:modo-do-inicio", "miniaturas", (l) => (l === "lista" || l === "miniaturas" ? l : null));

export function favoritar({ caminho, nome }: Favorito, sim: boolean) {
  const chave = chaveDoCaminho(caminho);
  favoritos.mudar((lista) => {
    const outros = lista.filter((f) => chaveDoCaminho(f.caminho) !== chave);
    return sim ? [{ caminho, nome }, ...outros] : outros;
  });
}

/** O arquivo, os favoritos e a página em que a pessoa parou ficam como estão. */
export function tirarDoInicio(caminho: string, nome: string) {
  const chave = chaveDoCaminho(caminho);
  const antes = tirados.ler()[chave];
  tirados.mudar((t) => ({ ...t, [chave]: new Date().toISOString() }));
  const desfazer = () =>
    tirados.mudar(({ [chave]: _este, ...outros }) => (antes === undefined ? outros : { ...outros, [chave]: antes }));
  // Só vale onde apareceu: quem vai ler não fica com ele na frente da página.
  avisar({ id: "tirou-do-inicio", texto: `${nome} saiu do Início`, passa: true, acoes: [{ nome: "Desfazer", icone: "desfazer", aoClicar: desfazer }] });
}
