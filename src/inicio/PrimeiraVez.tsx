import { escolherEAbrir } from "../moldura/abrir.ts";
import { Botao } from "../pecas/Botao.tsx";
import { Cena } from "./Cena.tsx";
import { usarChegada } from "./chegada.ts";
import css from "./PrimeiraVez.module.css";

/** Sem PDF nem pasta: o convite, ao lado da barra lateral. Soltar um PDF na janela já o abre, em qualquer tela. */
export function PrimeiraVez({ aoEscolherPasta }: { aoEscolherPasta: () => void }) {
  return (
    <main ref={usarChegada()} className={css.primeira} data-foco tabIndex={-1}>
      <div className={css.lado}>
        <div className={css.convite}>
          <h1>Arraste um PDF para cá</h1>
          <p>Ou escolha uma pasta, e os PDFs dela aparecem no Início. Os arquivos continuam onde estão.</p>
          <div className={css.botoes}>
            <Botao tipo="principal" className={css.abrir} onClick={() => void escolherEAbrir()}>
              Abrir PDF…
            </Botao>
            <Botao className={css.pasta} onClick={aoEscolherPasta}>
              Escolher pasta…
            </Botao>
          </div>
        </div>
      </div>
      <div className={css.cena}>
        <Cena />
      </div>
    </main>
  );
}
