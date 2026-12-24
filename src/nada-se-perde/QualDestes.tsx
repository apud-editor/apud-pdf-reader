// "Qual destes é o…?" (tela Ler 19 do protótipo): o PDF não está mais onde estava, e há mais de um parecido.
import { useEffect, useRef } from "react";
import { Capa } from "../inicio/Capa.tsx";
import { usarCapa } from "../inicio/capas.ts";
import { usarServico } from "../inicio/servico.ts";
import { ondeEsta } from "../informacoes/dizer.ts";
import { chaveDoCaminho } from "../leitura/onde-parou.ts";
import { semPdf, type AbaDePdf } from "../moldura/abas.ts";
import { Botao } from "../pecas/Botao.tsx";
import { Icone } from "../pecas/icones.tsx";
import type { FichaDoPdf } from "../ponte/pastas.ts";
import { mudado } from "./mudado.ts";
import css from "./QualDestes.module.css";

interface Props {
  aba: AbaDePdf;
  pdfs: readonly FichaDoPdf[];
  aoEscolher: (pdf: FichaDoPdf) => void;
  aoNenhum: () => void;
}

export function QualDestes({ aba, pdfs, aoEscolher, aoNenhum }: Props) {
  const cartao = useRef<HTMLDivElement>(null);
  const um = pdfs.length === 1;
  useEffect(() => {
    if (document.activeElement?.contains(cartao.current)) cartao.current!.querySelector("button")!.focus({ preventScroll: true });
  }, []);
  return (
    <main className={css.mesa}>
      <div ref={cartao} className={css.cartao}>
        <div role="status">
          <h1>{um ? `Este é o ${semPdf(aba.nome)}?` : `Qual destes é o ${semPdf(aba.nome)}?`}</h1>
          <p>Ele não está mais em {ondeEsta(aba.caminho)}</p>
        </div>
        <ul>
          {pdfs.map((p, i) => (
            <li key={p.caminho}>
              <Achado pdf={p} primeiro={i === 0} aoEscolher={() => aoEscolher(p)} />
            </li>
          ))}
        </ul>
        <Botao tipo="quieto" onClick={aoNenhum}>
          {um ? "Não é este" : "Nenhum destes"}
        </Botao>
      </div>
    </main>
  );
}

function Achado({ pdf, primeiro, aoEscolher }: { pdf: FichaDoPdf; primeiro: boolean; aoEscolher: () => void }) {
  const { capas } = usarServico();
  const capa = usarCapa(capas, { chave: chaveDoCaminho(pdf.caminho), caminho: pdf.caminho, marca: `${pdf.tamanho}-${pdf.mudou}`, naNuvem: pdf.naNuvem });
  const paginas = capa.paginas ? `${capa.paginas} ${capa.paginas === 1 ? "página" : "páginas"}, ` : "";
  return (
    <button type="button" className={css.achado} data-foco={primeiro ? "" : undefined} onClick={aoEscolher}>
      <Capa capa={capa} nome={semPdf(pdf.nome)} className={css.capa} />
      <span>
        <b>{pdf.nome}</b>
        <small>{ondeEsta(pdf.caminho)}</small>
        <small>
          {paginas}
          {mudado(new Date(pdf.mudou))}
        </small>
      </span>
      <Icone nome="seta-direita" />
    </button>
  );
}
