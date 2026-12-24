import type { CSSProperties } from "react";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Pagina, Quadro } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { pontoNaTela, quadroNaTela } from "../../leitura/medidas.ts";
import { LojaDaAba } from "./loja-da-aba.ts";
import { marcaDe } from "./marca.ts";
import { usarAcesas, usarDaPagina } from "./na-pagina.ts";
import { OTexto } from "./OTexto.tsx";
import { tocam } from "./quadros.ts";
import type { TextoDaPagina } from "../../leitura/texto/linhas.ts";
import { caixaDaLinha } from "./trecho.ts";
import { usarTexto } from "./usar-texto.ts";
import css from "./Pintura.module.css";

interface Props {
  leitura: Leitura;
  pagina: Pagina;
  escala: number;
}

/** A tinta das anotações, por baixo do texto. Quem recebe o mouse são as Marcas, por cima dele. */
export function Pintura({ leitura, pagina, escala }: Props) {
  const anotacoes = usarDaPagina(leitura, pagina.numero);
  const acesas = usarAcesas(leitura, pagina.numero);
  const texto = usarTexto(leitura, anotacoes.some((a) => a.tipo === "sublinhado") ? pagina.numero : null);
  if (!anotacoes.length) return null;
  const naTela = (q: Quadro) => quadroNaTela(pagina, escala, q);
  const loja = leitura.anotacoes;
  const originais = loja instanceof LojaDaAba ? loja.lidas() : [];

  return (
    <div aria-hidden="true">
      <div className={css.tinta}>
        {anotacoes.map((a) => {
          const acesa = acesas.has(a.id);
          if (a.tipo === "grifo") {
            if (!a.cor && !acesa) return null;
            return a.quadros.map((q, i) => <i key={`${a.id} ${i}`} className={a.cor ? css.grifo : css.cinza} data-acesa={acesa || undefined} style={{ ...naTela(q), ...corDe(a) }} />);
          }
          if (a.tipo === "sublinhado") return acesa && a.quadros.map((q, i) => <i key={`${a.id} ${i}`} className={css.cinza} style={naTela(q)} />);
          // A de outro programa já está na imagem, com a forma dela.
          if (a.tipo === "area" && a.cor && !a.deFora) return <i key={a.id} className={css.grifo} style={{ ...naTela(a.quadro), ...corDe(a) }} />;
          return null;
        })}
      </div>
      {anotacoes.map((a) => {
        if (a.tipo === "sublinhado" && !a.deFora) return a.quadros.map((q, i) => <i key={`${a.id} ${i}`} className={css.traco} style={traco(naTela(q), embaixo(texto, a.quadros, pagina))} />);
        if (a.tipo === "area" && acesas.has(a.id)) return <i key={a.id} className={css.contorno} style={{ ...naTela(a.quadro), ...corDe(a) }} />;
        if (a.tipo === "texto" && !a.deFora && !originais.includes(a)) return <OTexto key={a.id} texto={a.texto} caixa={naTela(a.quadro)} escala={escala * (pagina.unidade ?? 1)} />;
        return null;
      })}
    </div>
  );
}

const corDe = (a: Anotacao) => {
  const marca = marcaDe(a);
  return (marca ? { "--cor": `var(--grifo-${marca})`, "--traco": `var(--traco-${marca})` } : {}) as CSSProperties;
};

type Lado = "baixo" | "cima" | "esquerda" | "direita";

/** Para que lado da tela fica o pé das letras: o texto pode estar deitado na página, e a página, girada. */
export function embaixo(texto: TextoDaPagina | null, quadros: readonly Quadro[], pagina: Pagina): Lado {
  const linha = texto?.linhas.find((l) => tocam(quadros, [caixaDaLinha(l)]));
  if (!linha) return "baixo";
  const [de, ate] = [pontoNaTela(pagina, 1, { x: 0, y: 0 }), pontoNaTela(pagina, 1, { x: Math.sin(linha.angulo), y: -Math.cos(linha.angulo) })];
  const [dx, dy] = [ate.x - de.x, ate.y - de.y];
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "direita" : "esquerda") : dy > 0 ? "baixo" : "cima";
}

/** O traço, um pouco acima do pé da linha, como no desenho que vai para o arquivo. */
function traco(c: ReturnType<typeof quadroNaTela>, lado: Lado) {
  const deitado = lado === "esquerda" || lado === "direita";
  const altura = deitado ? c.width : c.height;
  const grossura = Math.max(1, Math.round(altura * 0.08));
  const vao = altura * 0.08;
  if (deitado) return { left: lado === "direita" ? c.left + c.width - vao - grossura : c.left + vao, top: c.top, width: grossura, height: c.height };
  return { left: c.left, top: lado === "baixo" ? c.top + c.height - vao - grossura : c.top + vao, width: c.width, height: grossura };
}
