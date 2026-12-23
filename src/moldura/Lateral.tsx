import { useEffect } from "react";
import { encaixesDe, type EncaixeDe } from "../encaixes/index.ts";
import { Abelha } from "../marca/Abelha.tsx";
import { Nome } from "../marca/Nome.tsx";
import { usarDica } from "../pecas/Dica.tsx";
import { Icone, type NomeDoIcone } from "../pecas/icones.tsx";
import { criarLoja, usarLoja } from "../pecas/loja.ts";
import { INICIO, irPara, usarAbas } from "./abas.ts";
import { NOME_E_VERSAO } from "./versao.ts";
import css from "./Lateral.module.css";

const lateralEscondida = criarLoja(0);
export const usarLateralEscondida = () => usarLoja(lateralEscondida) > 0;

/** Para a tela que ocupa a largura toda (a primeira vez no programa): esconde a barra lateral enquanto `sim`. */
export function usarSemLateral(sim = true) {
  useEffect(() => {
    if (!sim) return;
    lateralEscondida.mudar((n) => n + 1);
    return () => lateralEscondida.mudar((n) => n - 1);
  }, [sim]);
}

/** O Início existe mesmo antes de a parte dele entrar. */
const INICIO_VAZIO: EncaixeDe<"tela"> = { onde: "tela", id: INICIO, ordem: 0, nome: "Início", icone: "inicio", Componente: () => null };

export function telas(): EncaixeDe<"tela">[] {
  const todas = encaixesDe("tela");
  return todas.some((t) => t.id === INICIO) ? todas : [INICIO_VAZIO, ...todas];
}

export function Lateral({ fina }: { fina: boolean }) {
  const { inicio } = usarAbas();
  const { dono, dica } = usarDica({ nome: NOME_E_VERSAO });
  const linha = (t: EncaixeDe<"tela">) => (
    <LinhaDaLateral
      key={t.id}
      nome={t.nome!}
      icone={t.icone}
      fina={fina}
      ativa={"tela" in inicio && inicio.tela === t.id && inicio.parametro === undefined}
      aoClicar={() => irPara(t.id)}
    />
  );
  const comNome = telas().filter((t) => t.nome);
  return (
    <nav aria-label="Telas" className={`${css.lateral} ${fina ? css.fina : ""}`}>
      <span className={css.marca} {...dono}>
        {fina ? <Abelha tamanho={40} titulo="Apud PDF Reader" /> : <Nome />}
      </span>
      {dica}
      {comNome.filter((t) => !t.noPe).map(linha)}
      {encaixesDe("lateral").map(({ id, Componente }) => (
        <Componente key={id} fina={fina} />
      ))}
      <span className={css.vao} />
      {comNome.filter((t) => t.noPe).map(linha)}
    </nav>
  );
}

interface DaLinha {
  nome: string;
  icone?: NomeDoIcone;
  fina: boolean;
  ativa?: boolean;
  aoClicar: () => void;
}

/** Uma linha da barra lateral: as telas e, no encaixe "lateral", as pastas. */
export function LinhaDaLateral({ nome, icone, fina, ativa, aoClicar }: DaLinha) {
  const { dono, dica } = usarDica(fina ? { nome, lado: "direita" } : null);
  return (
    <>
      <button type="button" className={css.linha} aria-label={nome} aria-current={ativa ? "page" : undefined} onClick={aoClicar} {...dono}>
        {icone && <Icone nome={icone} />}
        {!fina && <span>{nome}</span>}
      </button>
      {dica}
    </>
  );
}
