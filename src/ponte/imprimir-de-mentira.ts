import type { Papel } from "../imprimir/conta.ts";
import type { PdfAberto } from "../contratos/pdf.ts";
import type { Impressao, Impressora, OQueFaz } from "./imprimir.ts";
import { ponte } from "./index.ts";
import { ErroDaOficina } from "./oficina.ts";

const papel = (largura: number, altura: number, margem: number): Papel => ({
  largura,
  altura,
  util: { x: margem, y: margem, largura: largura - 2 * margem, altura: altura - 2 * margem },
});
const A4 = papel(595.28, 841.89, 12);

/** Uma de cada jeito: que faz tudo, que faz pouco e com outro papel, que grava em arquivo, e que falha. */
export const DE_MENTIRA: Record<string, OQueFaz> = {
  "Impressora da sala": { cor: true, frenteEVerso: true, papel: A4, arquivo: null },
  "Impressora do escritório": { cor: false, frenteEVerso: false, papel: papel(612, 792, 18), arquivo: null },
  "Impressora sem papel": { cor: true, frenteEVerso: true, papel: A4, arquivo: null },
  "Salvar em PDF": { cor: true, frenteEVerso: false, papel: papel(595.28, 841.89, 0), arquivo: "pdf" },
};

const pausa = (ms: number) => new Promise((sim) => setTimeout(sim, ms));

/** No navegador e nos testes. `?impressoras=nenhuma` no endereço mostra a tela de quem não tem impressora. */
export function impressorasDeMentira(quais = DE_MENTIRA, demora = 350): Impressao {
  const abertos = new Map<string, Promise<PdfAberto>>();
  const abrir = async (caminho: string, senha: string) => {
    const { motorDeTela } = await import("../leitura/motor/index.ts");
    return motorDeTela.abrir(await ponte.lerArquivo(caminho), senha);
  };
  const pdf = (caminho: string, senha: string) => {
    const aberto = abertos.get(caminho) ?? abrir(caminho, senha);
    abertos.set(caminho, aberto);
    return aberto;
  };
  return {
    async impressoras() {
      if (new URLSearchParams(location.search).get("impressoras") === "nenhuma") return [];
      return Object.keys(quais).map((nome, i): Impressora => ({ nome, padrao: i === 0 }));
    },
    async oQueFaz(nome) {
      const faz = quais[nome];
      if (!faz) throw new ErroDaOficina("impressora-sumiu");
      return faz;
    },
    async pdf({ caminho, senha }) {
      const aberto = await pdf(caminho, senha);
      const paginas = await Promise.all(
        Array.from({ length: aberto.paginas }, (_, i) =>
          aberto.pagina(i + 1).then(
            ({ largura, altura, giro }) => (giro % 180 ? { largura: altura, altura: largura } : { largura, altura }),
            () => ({ largura: 0, altura: 0 }),
          ),
        ),
      );
      return { deixa: true, paginas };
    },
    async pagina({ caminho, senha }, numero, tamanho, { cor }) {
      const aberto = await pdf(caminho, senha);
      const tela = document.createElement("canvas");
      try {
        const { largura, altura, giro } = await aberto.pagina(numero);
        await aberto.desenhar(numero, tela, tamanho.largura / (giro % 180 ? altura : largura));
      } catch {
        return null;
      }
      const exata = new OffscreenCanvas(tamanho.largura, tamanho.altura).getContext("2d")!;
      if (!cor) exata.filter = "grayscale(1)";
      exata.drawImage(tela, 0, 0, tamanho.largura, tamanho.altura);
      return { ...tamanho, pontos: exata.getImageData(0, 0, tamanho.largura, tamanho.altura).data as Uint8ClampedArray<ArrayBuffer> };
    },
    ondeGravar: async (sugestao) => sugestao,
    async imprimir(_qual, { impressora, lados }, aoAndar, parar) {
      for (let i = 1; i <= lados.length; i++) {
        await pausa(demora);
        if (parar.aborted) throw new ErroDaOficina("cancelou");
        aoAndar(i);
      }
      if (impressora === "Impressora sem papel") throw new ErroDaOficina("impressora-falhou", "A impressora está sem papel.");
      return null;
    },
    async fechar() {
      for (const aberto of abertos.values()) void aberto.then((p) => p.fechar());
      abertos.clear();
    },
  };
}
