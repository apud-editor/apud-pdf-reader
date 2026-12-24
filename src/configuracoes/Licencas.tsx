// AS LICENÇAS das peças que vão dentro do programa. A lista sai de scripts/licencas.mjs (`npm run licencas`) e vem junto no
// programa, num arquivo à parte: só se lê quando a pessoa pede.
import { useEffect, useId, useState } from "react";
import { Icone } from "../pecas/icones.tsx";
import { Janela } from "../pecas/Janela.tsx";
import css from "./Licencas.module.css";

interface Peca {
  nome: string;
  versao: string;
  licenca: string;
  /** As posições em `textos`: a mesma licença serve a muitas peças. */
  textos: number[];
}
interface Lista {
  pecas: Peca[];
  textos: string[];
}

/** O código da licença vem em inglês: "MIT OR Apache-2.0". */
export const emPortugues = (licenca: string) => licenca.replaceAll(" OR ", " ou ").replaceAll(" AND ", " e ").replaceAll(" WITH ", " com ");

export function Licencas({ aoFechar }: { aoFechar: () => void }) {
  const [lista, setLista] = useState<Lista | null>(null);
  useEffect(() => {
    let vale = true;
    void import("./licencas.json").then((m) => vale && setLista(m.default));
    return () => {
      vale = false;
    };
  }, []);
  return (
    <Janela titulo="Licenças" aoFechar={aoFechar}>
      <ul className={css.lista}>
        {lista?.pecas.map((p) => (
          <LinhaDaPeca key={`${p.nome} ${p.versao}`} peca={p} textos={lista.textos} />
        ))}
      </ul>
    </Janela>
  );
}

function LinhaDaPeca({ peca, textos }: { peca: Peca; textos: string[] }) {
  const [aberta, setAberta] = useState(false);
  const id = useId();
  return (
    <li>
      <button type="button" className={css.peca} aria-expanded={aberta} aria-controls={aberta ? id : undefined} onClick={() => setAberta(!aberta)}>
        <Icone nome={aberta ? "seta-baixo" : "seta-direita"} tamanho={18} />
        <span className={css.nome}>
          {peca.nome} <span className={css.versao}>{peca.versao}</span>
        </span>{" "}
        <span className={css.licenca}>{emPortugues(peca.licenca)}</span>
      </button>
      {aberta && (
        <div id={id} className={css.texto} lang="en">
          {peca.textos.map((t) => textos[t]).join("\n\n")}
        </div>
      )}
    </li>
  );
}
