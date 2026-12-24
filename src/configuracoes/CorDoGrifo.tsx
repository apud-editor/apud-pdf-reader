import { NOME_DA_MARCA, type Marca } from "../anotacoes/pagina/marca.ts";
import { CORES, type Cor } from "../contratos/anotacoes.ts";
import { usarDica } from "../pecas/Dica.tsx";
import css from "./CorDoGrifo.module.css";

interface Props {
  /** Com o sublinhado escolhido na barra, nenhuma cor aparece marcada. */
  marca: Marca;
  aoMudar: (cor: Cor) => void;
}

/** As seis cores, na mesma escolha da barra de leitura. */
export const CorDoGrifo = ({ marca, aoMudar }: Props) => (
  <div role="radiogroup" aria-label="Cor ao grifar" className={css.cores}>
    {CORES.map((cor) => (
      <Bolinha key={cor} cor={cor} marcada={marca === cor} aoMarcar={() => aoMudar(cor)} />
    ))}
  </div>
);

function Bolinha({ cor, marcada, aoMarcar }: { cor: Cor; marcada: boolean; aoMarcar: () => void }) {
  const { dono, dica } = usarDica({ nome: NOME_DA_MARCA[cor] });
  return (
    <>
      <input
        type="radio"
        name="cor-ao-grifar"
        {...dono}
        aria-label={NOME_DA_MARCA[cor]}
        checked={marcada}
        onChange={aoMarcar}
        className={css.cor}
        // A cor de verdade, e não a que ela toma na página papel ou escura.
        data-pagina="branca"
        style={{ "--fundo": `var(--grifo-${cor})`, "--traco": `var(--traco-${cor})` } as React.CSSProperties}
      />
      {dica}
    </>
  );
}
