import { CORES, type Cor } from "../../contratos/anotacoes.ts";
import { BotaoDeIcone } from "../../pecas/Botao.tsx";
import { usarDica } from "../../pecas/Dica.tsx";
import { Icone } from "../../pecas/icones.tsx";
import { NOME_DA_MARCA, type Marca } from "./marca.ts";
import css from "./Cores.module.css";

interface Props {
  /** A que está valendo. Sem isto, os botões só fazem (não ficam ligados). */
  atual?: Marca | null;
  /** Uma área não se sublinha. */
  semSublinhar?: boolean;
  /** 34 px na janelinha da barra; os menores, na barrinha e no cartão. */
  grandes?: boolean;
  aoEscolher: (marca: Marca) => void;
}

/** As seis cores e o sublinhado. */
export function Cores({ atual, semSublinhar, grandes, aoEscolher }: Props) {
  const ligada = (m: Marca) => (atual === undefined ? undefined : atual === m);
  const tamanho = grandes ? css.grande : css.pequeno;
  return (
    <>
      {CORES.map((cor) => (
        <Bolinha key={cor} cor={cor} ligada={ligada(cor)} tamanho={tamanho!} aoClicar={() => aoEscolher(cor)} />
      ))}
      {!semSublinhar && (
        <BotaoDeIcone
          nome="Sublinhar"
          icone={<Icone nome="sublinhar" tamanho={grandes ? 20 : 18} />}
          ligado={ligada("sublinhado")}
          className={grandes ? css.grande : css.sublinhar}
          onClick={() => aoEscolher("sublinhado")}
        />
      )}
    </>
  );
}

function Bolinha({ cor, ligada, tamanho, aoClicar }: { cor: Cor; ligada?: boolean; tamanho: string; aoClicar: () => void }) {
  const { dono, dica } = usarDica({ nome: NOME_DA_MARCA[cor] });
  return (
    <>
      <button type="button" {...dono} aria-label={NOME_DA_MARCA[cor]} aria-pressed={ligada} className={`${css.cor} ${tamanho}`} onClick={aoClicar}>
        {/* A bolinha mostra a cor de verdade, e não a que ela toma na página papel ou escura. */}
        <span data-pagina="branca" style={{ background: `var(--grifo-${cor})`, borderColor: `var(--traco-${cor})` }} />
      </button>
      {dica}
    </>
  );
}
