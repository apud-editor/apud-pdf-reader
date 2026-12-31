// O PAINEL "MUDANÇAS": a lista do que mudou, na ordem do texto, e o que ficou fora da comparação. O que não se leu vem
// antes de tudo: a pessoa não pode achar que os dois são iguais sem saber disso.
import { useEffect, useRef, type ReactNode } from "react";
import { saoIguais, type Mudanca } from "../../comparar/tipos.ts";
import { BotaoDeBarra } from "../../pecas/Botao.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { comeco, deFora, encurtar, fim, NAO_COMPARADOS, onde, porque, virou, type Mudancas } from "./mudancas.ts";
import css from "./Mudancas.module.css";

/** Quanto do trecho se mostra na mudança em que a pessoa está. */
const INTEIRO = 1200;

export function PainelDasMudancas({ mudancas }: { mudancas: Mudancas }) {
  const { resultado, lista } = mudancas;
  const atual = usarLoja(mudancas.atual);
  const certas = resultado.mudancas.length;
  const fora = [...deFora(resultado.fora, mudancas.paginas), ...(resultado.nadaEmComum ? [] : resultado.naoComparados.map((o) => NAO_COMPARADOS[o]))];
  const andar = (passo: 1 | -1) => () => mudancas.andar(passo);
  usarAtalhos({ F8: andar(1), "Shift+F8": andar(-1) }, lista.length > 0);

  const itens = (de: number, ate: number) => (
    <ol className={css.lista}>
      {lista.slice(de, ate).map((m, k) => (
        <Item key={de + k} mudanca={m} atual={de + k === atual} primeira={de + k === 0} aoIr={() => void mudancas.ir(de + k)} />
      ))}
    </ol>
  );

  return (
    <section aria-label="Mudanças" className={css.painel}>
      <div className={css.alto}>
        <h2>Mudanças</h2>
        {certas > 0 && <span className={css.quantas}>{certas}</span>}
      </div>
      {lista.length > 0 && (
        <div className={css.andar}>
          <BotaoDeBarra nome="Anterior" atalho="Shift+F8" icone="seta-cima" disabled={atual <= 0} onClick={andar(-1)} />
          <span className={css.conta}>
            {atual + 1} de {lista.length}
          </span>
          <BotaoDeBarra nome="Próxima" atalho="F8" icone="seta-baixo" disabled={atual >= lista.length - 1} onClick={andar(1)} />
        </div>
      )}
      <div className={css.rola}>
        {fora.length > 0 && (
          <section aria-labelledby="fora-da-comparacao" className={css.fora}>
            <h3 id="fora-da-comparacao">Ficou fora da comparação</h3>
            <ul>
              {fora.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </section>
        )}
        {!certas && <p className={css.frase}>{semMudancas(mudancas)}</p>}
        {certas > 0 && itens(0, certas)}
        {lista.length > certas && (
          <>
            <h3 className={css.titulo}>Vale conferir</h3>
            {itens(certas, lista.length)}
          </>
        )}
        {!resultado.nadaEmComum && <p className={css.limite}>{LIMITE}</p>}
      </div>
    </section>
  );
}

/** O que a comparação não garante, mude o que mudar. */
const LIMITE = "Uma mudança só na cor, no tamanho ou no tipo da letra, ou num desenho muito pequeno, pode não aparecer.";

/** Só diz que é igual quando tudo se leu, tudo se comparou, e nada ficou em dúvida. */
function semMudancas({ resultado }: Mudancas): string {
  if (resultado.nadaEmComum) return "Os dois não têm quase nada em comum.";
  if (saoIguais(resultado)) return "O texto dos dois é igual.";
  if (resultado.conferir.length) return "Nenhuma mudança confirmada.";
  const soPalavras = !resultado.naoComparados.length && resultado.fora.every((f) => f.motivo === "so-palavras");
  return soPalavras ? "As palavras dos dois são as mesmas." : "Nenhuma mudança no que foi comparado.";
}

function Item({ mudanca: m, atual, primeira, aoIr }: { mudanca: Mudanca; atual: boolean; primeira: boolean; aoIr: () => void }) {
  const peca = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!atual) return;
    // A primeira mostra o painel do começo: o que ficou fora está em cima dela, e não pode abrir escondido.
    if (primeira) peca.current!.closest(`.${css.rola}`)!.scrollTop = 0;
    else peca.current!.scrollIntoView?.({ block: "nearest" });
  }, [atual, primeira]);
  const escrito = (texto: string) => encurtar(texto, atual ? INTEIRO : undefined);
  const [saiu, entrou] = [escrito(m.antigo.texto), escrito(m.novo.texto)];
  // "Entrou" e "Saiu" já dizem. Os traços da página servem para separar os dois pedaços de "isto virou aquilo".
  const trecho: ReactNode =
    virou(m) ? (
      <>
        <del>{saiu}</del> virou <ins>{entrou}</ins>
        {fim(m)}
      </>
    ) : (
      entrou || saiu
    );
  return (
    <li ref={peca}>
      <button type="button" className={css.item} aria-current={atual || undefined} onClick={aoIr}>
        <span className={css.onde}>{onde(m)}</span>
        <span className={css.oque}>
          <b>{comeco(m)}</b>
          {trecho}
        </span>
        {porque(m) && <span className={css.onde}>{porque(m)}</span>}
      </button>
    </li>
  );
}
