// A FERRAMENTA DE EXEMPLO: passa por tudo o que o molde faz, sem converter nada. Só existe no `npm run dev` e nos testes.
// É também o exemplo de como preencher o molde.
import { CaixaDeMarcar, Escolha } from "../../pecas/Escolher.tsx";
import type { Ficha } from "../fichas.ts";
import { Bloco, ErroDaFerramenta, semFinal, type Conferir, type DasOpcoes, type Molde } from "../index.ts";

interface Opcoes {
  sai: "pdf" | "imagens";
  conferir: boolean;
  falhar: boolean;
}

export const FICHA_DO_EXEMPLO: Ficha = { id: "exemplo", ordem: 5, grupo: "organizar", nome: "Exemplo", noMenu: "Exemplo…" };

/** Quanto finge que uma página demora, em milésimos. */
export const exemplo = (demora: number): Molde<Opcoes> => ({
  aceita: { tipo: "pdf", varios: true, ordem: true },
  paginas: true,
  opcoes: { sai: "pdf", conferir: true, falhar: false },
  Opcoes: OpcoesDoExemplo,
  frases: { botao: "Fazer o exemplo", espera: "Fazendo o exemplo…", falha: "Não deu para fazer o exemplo", abrir: "Abrir o PDF" },
  selo: "certo",

  saida({ arquivos, paginas, opcoes }) {
    if (opcoes.sai === "pdf") return { nomes: arquivos.map((a) => a.nome), resumo: `${arquivos.length} PDFs` };
    const nomes = arquivos.flatMap((a) => (paginas ?? Array.from({ length: a.paginas }, (_, i) => i + 1)).map((n) => `${semFinal(a.nome)} - página ${n}.png`));
    return { nomes, resumo: `${nomes.length} imagens` };
  },

  async trabalho({ arquivos, opcoes, andar, parar }) {
    const feitos: Blob[] = [];
    const conferir: Conferir[] = [];
    let prontas = 0;
    andar(0);
    for (const arquivo of arquivos) {
      if (opcoes.sai === "pdf") feitos.push(new Blob([await arquivo.ler()]));
      for (const numero of arquivo.paginas) {
        await new Promise((r) => setTimeout(r, demora));
        parar.throwIfAborted();
        if (opcoes.falhar && prontas === 1) throw new ErroDaFerramenta(`A página ${numero} pediu para dar errado.`);
        if (opcoes.sai === "imagens") feitos.push(await imagemDaPagina(numero));
        if (opcoes.conferir && numero < 4) conferir.push({ texto: "Esta página é só um exemplo", pagina: numero });
        andar(++prontas);
      }
    }
    return { arquivos: feitos, conferir };
  },
});

function OpcoesDoExemplo({ opcoes, mudar, desligada }: DasOpcoes<Opcoes>) {
  return (
    <>
      <Bloco nome="Sai como">
        <Escolha
          nome="Sai como"
          opcoes={[
            { valor: "pdf", nome: "PDF" },
            { valor: "imagens", nome: "Imagens" },
          ]}
          valor={opcoes.sai}
          aoMudar={(sai) => mudar({ sai })}
          desligada={desligada}
        />
      </Bloco>
      <Bloco nome="Para provar">
        <CaixaDeMarcar nome="Ter o que conferir" marcada={opcoes.conferir} aoMudar={(conferir) => mudar({ conferir })} desligada={desligada} />
        <CaixaDeMarcar nome="Dar errado na página 2" marcada={opcoes.falhar} aoMudar={(falhar) => mudar({ falhar })} desligada={desligada} />
      </Bloco>
    </>
  );
}

async function imagemDaPagina(numero: number): Promise<Blob> {
  const tela = new OffscreenCanvas(420, 594);
  const pincel = tela.getContext("2d")!;
  const cor = (nome: string) => getComputedStyle(document.documentElement).getPropertyValue(nome);
  pincel.fillStyle = cor("--cera");
  pincel.fillRect(0, 0, 420, 594);
  pincel.fillStyle = cor("--tinta");
  pincel.font = "600 200px Outfit, sans-serif";
  pincel.textAlign = "center";
  pincel.fillText(String(numero), 210, 360);
  return tela.convertToBlob({ type: "image/png" });
}
