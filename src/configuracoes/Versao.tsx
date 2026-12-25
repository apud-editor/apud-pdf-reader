import { useEffect } from "react";
import { atualizador as doPrograma, recebeTestes, verSeRecebeTestes } from "../atualizacao/index.ts";
import type { Atualizador, Estado } from "../atualizacao/atualizador.ts";
import { VERSAO } from "../moldura/versao.ts";
import { Botao } from "../pecas/Botao.tsx";
import { Falado } from "../pecas/Falado.tsx";
import { usarLoja } from "../pecas/loja.ts";
import css from "./Versao.module.css";

/** O que a linha responde, à vista. */
function resposta(e: Estado): string {
  if (e.tipo === "procurando") return "Procurando…";
  if (e.tipo === "em-dia") return "Você tem a versão mais nova";
  if (e.tipo === "falhou") return "Não consegui procurar: confira a internet";
  if (e.tipo === "baixando") return `Baixando: ${e.porcento}%`;
  return e.tipo === "fechando" ? "Fechando para atualizar…" : "";
}

/** O mesmo, para quem ouve: a conta do que já baixou, dita a cada número, não deixaria ouvir mais nada. */
const dita = (e: Estado) => (e.tipo === "baixando" ? "Baixando a versão nova" : e.tipo === "nova" ? `Há uma versão nova, a ${e.versao}` : resposta(e));

/** A linha da versão, em Sobre. É também onde acha a atualização quem fechou o aviso dela. */
export function Versao({ atualizador = doPrograma }: { atualizador?: Atualizador }) {
  const estado = usarLoja(atualizador.estado);
  const testes = usarLoja(recebeTestes);
  useEffect(() => {
    atualizador.esquecerAResposta();
    verSeRecebeTestes();
  }, [atualizador]);
  const achada = "versao" in estado;
  return (
    <div>
      <span>
        Versão {VERSAO}
        {testes && (
          <>
            {" · "}
            <span className={css.inteiro}>Recebe versões de teste</span>
          </>
        )}
      </span>
      <div className={css.lado}>
        <span aria-hidden="true">{resposta(estado)}</span>
        <Falado role="status">{dita(estado)}</Falado>
        <Botao
          tipo={achada ? "principal" : "neutro"}
          disabled={estado.tipo === "procurando" || estado.tipo === "baixando" || estado.tipo === "fechando"}
          onClick={() => void (achada ? atualizador.atualizar() : atualizador.procurar())}
        >
          {achada ? `Atualizar para a ${estado.versao}` : estado.tipo === "falhou" ? "Procurar de novo" : "Procurar atualização"}
        </Botao>
      </div>
    </div>
  );
}
