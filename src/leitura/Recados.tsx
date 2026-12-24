// OS RECADOS: a caixinha no canto de baixo, à direita, que diz algo deste PDF e oferece o próximo passo ("As páginas são
// imagens · Reconhecer o texto"). Para ter um, crie na sua pasta um arquivo terminado em `.recado.ts` com um
// `export default` de `FonteDeRecado`. Ninguém edita uma lista.
import { useEffect, useReducer } from "react";
import type { Leitura } from "../encaixes/index.ts";
import { usarTelaCheia } from "../moldura/tela-cheia.ts";
import { usarAvisoNaTela } from "../pecas/Aviso.tsx";
import { BotaoDeBarra } from "../pecas/Botao.tsx";
import css from "./Recados.module.css";

export interface Recado {
  texto: string;
  acao?: { nome: string; aoClicar: () => void };
  /** Um trabalho em andamento: mostra o traço que anda. */
  andando?: boolean;
}

export interface FonteDeRecado {
  /** Não se repete. */
  id: string;
  /** Havendo mais de um, o menor fica em cima. Formulário 10 (2e), escaneado 20 (4f), senha 30 (4d). */
  ordem: number;
  /** O que dizer agora, ou nada. Chamada a cada desenho: tem de ser barata. */
  de(leitura: Leitura): Recado | null;
  /** Se a resposta muda sozinha, avisa. Devolve como parar de ouvir. */
  quandoMudar?(leitura: Leitura, aviso: () => void): () => void;
}

const achadas = import.meta.glob<{ default: FonteDeRecado }>("../**/*.recado.ts", { eager: true });
const doPrograma = () => Object.values(achadas).map((m) => m.default);

export function Recados({ leitura, fontes }: { leitura: Leitura; /** Só para os testes. */ fontes?: readonly FonteDeRecado[] }) {
  const cheia = usarTelaCheia();
  const comAviso = usarAvisoNaTela();
  const [, refazer] = useReducer((n: number) => n + 1, 0);
  const todas = fontes ?? doPrograma();
  useEffect(() => {
    const parar = (fontes ?? doPrograma()).map((f) => f.quandoMudar?.(leitura, refazer));
    return () => parar.forEach((p) => p?.());
  }, [leitura, fontes]);

  const recados = [...todas].sort((a, b) => a.ordem - b.ordem).flatMap((f) => {
    const recado = f.de(leitura);
    return recado ? [{ id: f.id, ...recado }] : [];
  });
  return (
    <div role="status" className={css.lugar} hidden={cheia} data-com-aviso={comAviso || undefined}>
      {recados.map(({ id, texto, acao, andando }) => (
        <div key={id} className={css.recado}>
          {andando && <span className={css.anda} aria-hidden="true" />}
          <span className={css.texto}>{texto}</span>
          {acao && <BotaoDeBarra nome={acao.nome} forte onClick={acao.aoClicar} />}
        </div>
      ))}
    </div>
  );
}
