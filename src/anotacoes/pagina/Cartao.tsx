import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type KeyboardEvent } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { BotaoDeIcone } from "../../pecas/Botao.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { Resposta } from "../Respostas.tsx";
import { Cores } from "./Cores.tsx";
import { Flutuante } from "./Flutuante.tsx";
import { apagar, comentarioDe, copiarTrecho, escrever, fecharCartao, partesDe, pintar, respostasDe, seAjusta } from "./gestos.ts";
import { marcaDe } from "./marca.ts";
import { quadrosDe, usarPuxada } from "./na-pagina.ts";
import { sessaoDe } from "./sessao.ts";
import css from "./Cartao.module.css";

interface Props {
  leitura: Leitura;
  id: string;
  /** Devolve o foco às folhas. */
  aoSair: () => void;
}

/** O cartão não cobre a bolinha da alça do fim (Alcas.module.css). */
const ABAIXO_DA_ALCA = 16;

/** O cartão de uma anotação: o comentário, a cor, copiar e apagar. O que se escreveu na página não tem cartão. */
export function Cartao({ leitura, id, aoSair }: Props) {
  useSyncExternalStore(leitura.anotacoes.ouvir, leitura.anotacoes.lista);
  usarLoja(sessaoDe(leitura));
  const puxando = usarPuxada(leitura) !== null;
  const partes = partesDe(leitura, id);
  const a = partes[0];
  const cartao = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  // Escrever não muda o lugar do trecho: o cartão só se põe de novo quando muda o trecho.
  const onde = JSON.stringify(partes.map((p) => ({ pagina: p.pagina ?? 1, quadros: quadrosDe(p), ...(p.tipo === "nota" && { nota: p.id }) })));
  const lugares = useMemo(() => JSON.parse(onde), [onde]);

  // Apagada por outro caminho (o desfazer, o painel).
  const sumiu = !a;
  useEffect(() => {
    if (sumiu) fecharCartao(leitura);
  }, [sumiu, leitura]);

  useLayoutEffect(() => {
    const c = campo.current;
    if (!c) return void cartao.current?.querySelector("button")?.focus({ preventScroll: true });
    c.focus({ preventScroll: true });
    c.setSelectionRange(c.value.length, c.value.length);
  }, []);

  // Um clique nas folhas, fora daqui, confirma. O texto já está guardado.
  useEffect(() => {
    const clique = (e: PointerEvent) => {
      const c = cartao.current;
      if (c && e.target instanceof Element && !c.contains(e.target) && e.target.closest("[data-folha], [data-foco]") && !e.target.closest("[data-alca-do-trecho]")) fecharCartao(leitura);
    };
    document.addEventListener("pointerdown", clique, true);
    return () => document.removeEventListener("pointerdown", clique, true);
  }, [leitura]);

  if (!a) return null;
  const escrito = comentarioDe(a);
  const muda = !a.deFora;
  const respostas = respostasDe(leitura, id);

  const sair = () => {
    if (cartao.current?.contains(document.activeElement)) aoSair();
    fecharCartao(leitura);
  };
  const tecla = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const confirma = e.key === "Enter" && !e.shiftKey && e.target === campo.current;
    if (!confirma && e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    sair();
  };

  return (
    <Flutuante leitura={leitura} partes={lugares} passa={150} vao={seAjusta(a) ? ABAIXO_DA_ALCA : undefined} semLugar="segue" className={`${css.cartao} ${puxando ? css.longe : ""}`} role="dialog" aria-label={a.tipo === "nota" ? "Nota" : "Anotação"} onKeyDown={tecla}>
      <div ref={cartao}>
        {muda ? (
          <textarea
            ref={campo}
            className={css.campo}
            rows={1}
            aria-label={a.tipo === "nota" ? "Nota" : "Comentário"}
            placeholder={a.tipo === "nota" ? undefined : "Escreva um comentário"}
            value={escrito}
            onChange={(e) => escrever(leitura, id, e.target.value)}
          />
        ) : (
          escrito.trim() && <p className={css.lido}>{escrito}</p>
        )}
        {respostas.length > 0 && (
          // Com o foco nela, as setas rolam.
          <ul className={css.respostas} aria-label="Respostas" tabIndex={0}>
            {respostas.map((r) => (
              <li key={r.id}>
                <Resposta r={r} />
              </li>
            ))}
          </ul>
        )}
        {/* O clique numa cor não tira o foco do comentário: o Enter que vem depois confirma. */}
        <div className={css.pe} onMouseDown={(e) => e.preventDefault()}>
          {muda && a.tipo !== "nota" && <Cores atual={marcaDe(a)} semSublinhar={a.tipo === "area"} aoEscolher={(m) => pintar(leitura, id, m)} />}
          <span className={css.vao} />
          {(a.tipo === "grifo" || a.tipo === "sublinhado" || a.tipo === "texto") && (
            <BotaoDeIcone nome={a.tipo === "texto" ? "Copiar o texto" : "Copiar o trecho"} icone="copiar" tamanho={28} onClick={() => void copiarTrecho(leitura, id)} />
          )}
          <BotaoDeIcone
            nome="Apagar"
            icone="apagar"
            tamanho={28}
            onClick={() => {
              aoSair();
              apagar(leitura, id);
            }}
          />
        </div>
      </div>
    </Flutuante>
  );
}
