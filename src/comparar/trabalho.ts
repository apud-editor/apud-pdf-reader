// O QUE SE FAZ DEPOIS DE LER AS PÁGINAS: num trabalhador, para a tela não parar.
import { documentoDe, type Documento, type Folha } from "./documento.ts";
import { compararFiguras, type AbrirImagem, type Figura } from "./figuras.ts";
import { compararDocumentos } from "./mudancas.ts";
import type { Qual, Resultado } from "./tipos.ts";

export type ParaComparar = { qual: Qual; folha: Folha } | "acabou";
export type Comparado = { pronto: Resultado } | { erro: string };

export async function compararFolhas(folhas: Record<Qual, readonly Folha[]>, abrir: AbrirImagem): Promise<Resultado> {
  // Uma página de fora não tem figuras a comparar; uma que foi reconhecida é toda ela uma imagem.
  const figuras = (fs: readonly Folha[]): Figura[] | null => (fs.some((f) => !f.fora && !f.figuras) ? null : fs.flatMap((f, pagina) => (f.figuras ?? []).map((o) => ({ ...o, pagina }))));
  const [a, b] = [figuras(folhas.antigo), figuras(folhas.novo)];
  const [antigo, novo]: Documento[] = [documentoDe(folhas.antigo), documentoDe(folhas.novo)];
  return compararDocumentos(antigo!, novo!, a && b && (await compararFiguras(a, b, abrir)));
}
