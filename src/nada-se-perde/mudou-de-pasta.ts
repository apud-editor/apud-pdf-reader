// O PDF NÃO ESTÁ MAIS ONDE ESTAVA: achar o mesmo em outra pasta, e levar para lá o que a pessoa tinha nele.
import { favoritos, tirados } from "../inicio/escolhas.ts";
import { chaveDoCaminho, mudarParada, paradaDe } from "../leitura/onde-parou.ts";
import { ponte, type ArquivoEscolhido } from "../ponte/index.ts";
import { procurarPdf, type Achados } from "../ponte/mudou-de-pasta.ts";
import { rascunhos } from "../ponte/rascunho.ts";

/** A pessoa espera. Um disco da rede que não responde não pode prender a tela. */
const ESPERA = 10_000;
const NADA: Achados = { certeza: false, pdfs: [] };

export async function acharDeNovo(caminho: string, procurar = procurarPdf): Promise<Achados> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const demorou = new Promise<Achados>((r) => (relogio = setTimeout(() => r(NADA), ESPERA)));
  try {
    return await Promise.race([procurar(caminho, paradaDe(caminho)?.marca), demorou]);
  } catch (erro) {
    console.error("procurar o PDF:", erro);
    return NADA;
  } finally {
    clearTimeout(relogio);
  }
}

/** Onde a pessoa parou, o que ela não salvou, o favorito e o lugar na lista do Início passam para o arquivo novo. */
export function mudarDeLugar(de: string, { caminho, nome }: ArquivoEscolhido) {
  const [velha, nova] = [chaveDoCaminho(de), chaveDoCaminho(caminho)];
  if (velha === nova) return;
  mudarParada(de, { caminho, nome });
  void rascunhos.levar(de, caminho).catch((erro) => console.error("levar o rascunho:", erro));
  favoritos.mudar((lista) => {
    if (!lista.some((f) => chaveDoCaminho(f.caminho) === velha)) return lista;
    const resto = lista.filter((f) => chaveDoCaminho(f.caminho) !== nova);
    return resto.map((f) => (chaveDoCaminho(f.caminho) === velha ? { caminho, nome } : f));
  });
  tirados.mudar(({ [velha]: quando, ...outros }) => (quando === undefined ? { ...outros } : { ...outros, [nova]: quando }));
}

/** O arquivo que a pessoa apontou é o que sumiu? O nome basta: ela foi buscá-lo. Com outro nome, só o mesmo conteúdo. */
export async function eOMesmo(sumido: ArquivoEscolhido, { caminho, nome }: ArquivoEscolhido): Promise<boolean> {
  if (nome.toLocaleLowerCase() === sumido.nome.toLocaleLowerCase()) return true;
  const marca = paradaDe(sumido.caminho)?.marca;
  if (!marca) return false;
  try {
    const bytes = await ponte.lerArquivo(caminho);
    if (!marca.startsWith(`${bytes.byteLength}-`)) return false;
    const resumo = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return marca === `${bytes.byteLength}-${[...resumo].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  } catch {
    // Não se lê: quem vai dizer isso é a aba, ao abrir.
    return false;
  }
}
