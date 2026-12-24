import { useEffect, useState } from "react";
import { abrirPdf } from "../moldura/abas.ts";
import { FioDeMel } from "../pecas/FioDeMel.tsx";
import { usarCapa, type Capas } from "./capas.ts";
import { Capa } from "./Capa.tsx";
import { Estrela } from "./Estrela.tsx";
import type { PdfNoInicio } from "./estante.ts";
import type { AoPedirMenu } from "./MenuDoPdf.tsx";
import { andou, ondeParou } from "./palavras.ts";
import css from "./Destaque.module.css";

interface Props {
  pdf: PdfNoInicio;
  capas: Capas;
  favorito: boolean;
  aoFavoritar: (pdf: PdfNoInicio) => void;
  aoPedirMenu: AoPedirMenu;
}

/** O último PDF aberto: um clique em qualquer lugar continua a leitura. */
export function Destaque({ pdf, capas, favorito, aoFavoritar, aoPedirMenu }: Props) {
  const capa = usarCapa(capas, pdf);
  const parou = usarParada(capas, pdf);
  return (
    <div className={css.lugar}>
      <div
        className={css.destaque}
        data-tema="claro"
        style={capa.cor ? { background: capa.cor } : undefined}
        onContextMenu={(e) => aoPedirMenu(e, pdf)}
      >
        <button
          type="button"
          className={css.tudo}
          aria-label={`Continuar a ler ${pdf.nome}. ${ondeParou(pdf, undefined, true)}`}
          onClick={() => abrirPdf(pdf.caminho, pdf.arquivo)}
        />
        <Capa capa={capa} nome={pdf.nome} className={css.capa}>
          <Estrela pdf={pdf.nome} cheia={favorito} aoClicar={() => aoFavoritar(pdf)} className={css.estrela} />
        </Capa>
        <span className={css.texto} aria-hidden="true">
          <strong>{pdf.nome}</strong>
          {pdf.parada && (
            <>
              <span className={css.onde}>
                Parou na página {pdf.parada.pagina} de {pdf.parada.paginas}
              </span>
              <FioDeMel solto onde={andou(pdf.parada)} />
            </>
          )}
          <span className={css.botao}>Continuar a ler</span>
        </span>
        {parou && (
          <span className={css.parou} aria-hidden="true">
            <img src={parou} alt="" draggable={false} />
          </span>
        )}
      </div>
    </div>
  );
}

function usarParada(capas: Capas, pdf: PdfNoInicio): string | null {
  const [imagem, setImagem] = useState<{ de: string; onde: string | null } | null>(null);
  const pagina = pdf.parada?.pagina;
  useEffect(() => {
    if (!pagina) return;
    const sair = new AbortController();
    void capas.parada(pdf, pagina, sair.signal).then((onde) => sair.signal.aborted || setImagem({ de: pdf.chave, onde }));
    return () => sair.abort();
  }, [capas, pdf, pagina]);
  return imagem?.de === pdf.chave ? imagem.onde : null;
}
