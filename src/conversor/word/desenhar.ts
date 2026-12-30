// UMA FOLHA NUMA TELA, sem imprimir: a capa do cartão. O navegador a desenha como uma figura, que não roda nada nem busca
// coisa alguma: o que ela usa vai junto, escrito dentro.
import { ESCALA, type Folhas } from "./index.ts";

const TELA = 96 / 72;

export interface Desenho {
  largura: number;
  altura: number;
  desenhar(tela: HTMLCanvasElement, escala: number): void;
}

/** `qual`: a partir de 0. As medidas são em pontos. */
export async function desenharFolha({ html, recursos, tamanhos }: Folhas, qual = 0): Promise<Desenho> {
  const { largura, altura } = tamanhos[qual]!;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const folha = new XMLSerializer().serializeToString(doc.querySelectorAll(".folha")[qual]!);
  const estilo = new XMLSerializer().serializeToString(doc.querySelector("style")!);
  const usados = recursos.filter((r) => folha.includes(`"${r.nome}"`) || folha.includes(`(${r.nome})`) || folha.includes(`&quot;${r.nome}&quot;`) || estilo.includes(r.nome));
  const dentro = new Map(await Promise.all(usados.map(async (r) => [r.nome, await emTexto(r.bytes, r.tipo)] as const)));
  const trocar = (t: string) => t.replace(/figuras\/\d+/g, (n) => dentro.get(n) ?? "data:,");
  const [w, h] = [largura * TELA, altura * TELA];
  const corpo = `<body xmlns="http://www.w3.org/1999/xhtml" lang="${doc.documentElement.lang}">${trocar(estilo)}${trocar(folha)}</body>`;
  const imagem = new Image();
  imagem.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w / ESCALA}" height="${h / ESCALA}" transform="scale(${ESCALA})">${corpo}</foreignObject></svg>`)}`;
  await imagem.decode();
  return {
    largura,
    altura,
    desenhar(tela, escala) {
      tela.width = Math.max(1, Math.round(largura * escala));
      tela.height = Math.max(1, Math.round(altura * escala));
      const pincel = tela.getContext("2d")!;
      pincel.fillStyle = "white";
      pincel.fillRect(0, 0, tela.width, tela.height);
      pincel.drawImage(imagem, 0, 0, tela.width, tela.height);
    },
  };
}

function emTexto(bytes: Uint8Array<ArrayBuffer>, tipo: string): Promise<string> {
  return new Promise((pronto, erro) => {
    const leitor = new FileReader();
    leitor.onload = () => pronto(leitor.result as string);
    leitor.onerror = () => erro(leitor.error as DOMException);
    leitor.readAsDataURL(new Blob([bytes], { type: tipo }));
  });
}
