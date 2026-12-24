// "Abrir outro PDF ao lado": a janela em que se escolhe o segundo, entre os que já estão abertos ou um arquivo.
import { useEffect, useRef } from "react";
import { ondeEsta } from "../../informacoes/dizer.ts";
import { semPdf, usarAbas, type AbaDePdf } from "../../moldura/abas.ts";
import { Botao } from "../../pecas/Botao.tsx";
import { Icone } from "../../pecas/icones.tsx";
import { Janela } from "../../pecas/Janela.tsx";
import { comparar, escolherArquivo, escolhendo } from "./comparando.ts";
import css from "./AoLado.module.css";

const fechar = () => escolhendo.mudar(() => null);

export function EscolherOutro({ aba }: { aba: AbaDePdf }) {
  const { pdfs } = usarAbas();
  const outros = pdfs.filter((p) => p.id !== aba.id);
  const lista = useRef<HTMLUListElement>(null);
  // O foco começa no primeiro da lista. Depois do efeito da janela, que guarda para onde ele volta.
  useEffect(() => lista.current?.querySelector("button")?.focus({ preventScroll: true }), []);
  return (
    <Janela
      titulo="Abrir outro PDF ao lado"
      aoFechar={fechar}
      pe={
        <>
          <Botao tamanho="medio" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao tamanho="medio" tipo="principal" onClick={() => void escolherArquivo(aba)}>
            Escolher PDF…
          </Botao>
        </>
      }
    >
      <ul ref={lista} className={css.abertos} aria-label="PDFs abertos">
        {outros.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => comparar(aba.id, p.id)}>
              <span>
                <b>{semPdf(p.nome)}</b>
                <small>{ondeEsta(p.caminho)}</small>
              </span>
              <Icone nome="seta-direita" />
            </button>
          </li>
        ))}
      </ul>
    </Janela>
  );
}
