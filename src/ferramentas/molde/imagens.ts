// QUAIS PÁGINAS SÃO IMAGEM: as escaneadas de um PDF, ainda que as outras tenham texto.
import type { Quadro } from "../../contratos/pdf.ts";
import { tamanhoNaTela } from "../../leitura/medidas.ts";
import type { Aberto } from "./prateleira.ts";

/** Um carimbo ou um número por cima não fazem da página escaneada uma página de texto. */
const POUCAS_LETRAS = 30;
/** Quanto da folha as fotos cobrem. */
const QUASE_TODA = 0.7;
/** Ver as fotos pede desenhar a página. Depois de tantas confirmadas, basta ela não ter texto. */
const CONFIRMADAS = 8;
const LARGURA = 60;

export async function acharImagens(aberto: Aberto, parar: AbortSignal): Promise<number[]> {
  const achadas: number[] = [];
  for (let numero = 1; numero <= aberto.paginas; numero++) {
    try {
      const letras = (await aberto.texto(numero)).reduce((soma, t) => soma + t.texto.replace(/\s/g, "").length, 0);
      parar.throwIfAborted();
      if (letras < POUCAS_LETRAS && (achadas.length >= CONFIRMADAS || (await cobertaDeFotos(aberto, numero, parar)))) achadas.push(numero);
    } catch {
      parar.throwIfAborted();
      // Uma página que não abre não é imagem nem texto.
    }
  }
  return achadas;
}

async function cobertaDeFotos(aberto: Aberto, numero: number, parar: AbortSignal): Promise<boolean> {
  const pagina = await aberto.pagina(numero);
  const tela = document.createElement("canvas");
  await aberto.desenhar(numero, tela, LARGURA / tamanhoNaTela(pagina, 1).largura, parar);
  tela.width = tela.height = 0;
  parar.throwIfAborted();
  // Quem escaneia às vezes corta a página em faixas: valem todas juntas.
  const area = (q: Quadro) => (q.x2 - q.x1) * (q.y2 - q.y1);
  const fotos = (aberto.fotos?.(numero) ?? []).reduce((soma, q) => soma + area(q), 0);
  return fotos > pagina.largura * pagina.altura * QUASE_TODA;
}
