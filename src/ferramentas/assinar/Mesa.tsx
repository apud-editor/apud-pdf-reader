// AS PÁGINAS: as miniaturas à esquerda, com o que foi posto em cada uma, e uma página no meio.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Pagina } from "../../contratos/pdf.ts";
import { paradaDe } from "../../leitura/onde-parou.ts";
import { abas, chave } from "../../moldura/abas.ts";
import type { ArquivoDaLista, DasOpcoes } from "../index.ts";
import { usarSessao } from "../molde/contexto.ts";
import { desfazer, refazer, type Escolhas } from "./escolhas.ts";
import { FolhaAberta } from "./FolhaAberta.tsx";
import { Miniaturas } from "./Miniaturas.tsx";
import css from "./Mesa.module.css";

/** Num PDF que está aberto, a página que a pessoa lê. Noutro, a última: é onde se assina. */
export function comecoDe(caminho: string, paginas: number): number {
  const lendo = abas().pdfs.some((p) => chave(p.caminho) === chave(caminho)) ? paradaDe(caminho)?.pagina : undefined;
  return lendo && lendo <= paginas ? lendo : paginas;
}

export function Mesa({ arquivos, opcoes, mudar, desligada }: DasOpcoes<Escolhas>) {
  const arquivo = arquivos[0]!;
  const { caminho, paginas } = arquivo;
  const comeco = useMemo(() => comecoDe(caminho, paginas), [caminho, paginas]);
  const aberta = opcoes.aberta ?? comeco;
  const medida = usarMedida(arquivo, aberta);
  const lugar = useRef<HTMLDivElement>(null);

  const agora = useRef({ opcoes, mudar, desligada });
  agora.current = { opcoes, mudar, desligada };
  // Também com o foco no painel: a pessoa marca a rubrica lá e desfaz sem sair de onde está.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const letra = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (letra !== "z" && letra !== "y")) return;
      // Com a janela "Nova assinatura" na frente, desfazer é o que se faz nela.
      if (agora.current.desligada || lugar.current!.closest("[inert]")) return;
      e.preventDefault();
      const { opcoes, mudar } = agora.current;
      mudar(letra === "z" && !e.shiftKey ? desfazer(opcoes) : refazer(opcoes));
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  return (
    <div ref={lugar} className={css.mesa}>
      <Miniaturas arquivo={arquivo} aberta={aberta} nasPaginas={opcoes.nasPaginas} aoAbrir={(n) => mudar({ aberta: n, escolhida: null })} />
      <FolhaAberta key={aberta} arquivo={arquivo} numero={aberta} medida={medida} opcoes={opcoes} mudar={mudar} desligada={desligada} />
    </div>
  );
}

/** Nula enquanto não se sabe. */
export type Medida = Pagina | "estragada" | null;

function usarMedida({ caminho, senha }: ArquivoDaLista, numero: number): Medida {
  const sessao = usarSessao();
  const [lida, setLida] = useState<{ numero: number; medida: Medida } | null>(null);
  useEffect(() => {
    let vale = true;
    void sessao.medidas({ caminho, senha }, numero).then(
      (medida) => vale && setLida({ numero, medida }),
      () => vale && setLida({ numero, medida: "estragada" }),
    );
    return () => void (vale = false);
  }, [sessao, caminho, senha, numero]);
  return lida?.numero === numero ? lida.medida : null;
}
