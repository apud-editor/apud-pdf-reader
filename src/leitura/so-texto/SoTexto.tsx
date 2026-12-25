// "SÓ O TEXTO": o PDF escrito de novo, na largura e na letra que cansam menos, sem linha quebrada no meio.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { temEstilo, type Celula, type Figura, type FormulaNaLinha, type Paragrafo, type Tabela, type Trecho } from "../../conversor/entender/documento.ts";
import type { Imagem } from "../../conversor/ler/index.ts";
import type { MotorDoPdf } from "../../conversor/ler/pdfjs.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { usarTelaCheia } from "../../moldura/tela-cheia.ts";
import { usarAparencia } from "../../tema/tema.ts";
import { textoLidoDe } from "../escaneado/texto-lido.ts";
import { contornoSoPeloTab } from "../foco.ts";
import { ligarARoda, usarZoomPeloTeclado } from "../teclas.ts";
import { usarIdioma } from "../texto/idioma.ts";
import { LeitorDeTexto, type PaginaEmTexto, type Peca } from "./ler-texto.ts";
import { mesaDoTexto } from "./mesa-do-texto.ts";
import css from "./SoTexto.module.css";

export interface DoSoTexto {
  leitura: Leitura;
  /** Os bytes do PDF: lê-se uma cópia dele, para a página continuar pronta para a volta. */
  ler: () => Promise<ArrayBuffer>;
  senha?: string;
}

type Comum = Pick<LeitorDeTexto, "ehDesenho">;

export function SoTexto({ leitura, ler, senha, motor }: DoSoTexto & { motor: MotorDoPdf }) {
  const { pdf } = leitura;
  const mesa = mesaDoTexto(pdf);
  const janela = useRef<HTMLDivElement>(null);
  const coluna = useRef<HTMLDivElement>(null);
  const [lidas, setLidas] = useState<ReadonlyMap<number, PaginaEmTexto>>(new Map());
  const [leitor, setLeitor] = useState<Comum | null>(null);
  const { letra } = usarAparencia();
  const cheia = usarTelaCheia();
  const idioma = usarIdioma(pdf, lidas.size > 0);
  const agora = useRef({ ler, senha });
  useEffect(() => void (agora.current = { ler, senha }));

  useLayoutEffect(() => {
    const el = janela.current!;
    const novo = new LeitorDeTexto(
      motor,
      () => agora.current.ler(),
      agora.current.senha,
      pdf.paginas,
      (paginas) => setLidas((antes) => new Map([...antes, ...paginas.map((p) => [p.numero, p] as const)])),
      (erro) => {
        // O arquivo sumiu ou não se lê mais: a página, que já está aberta, continua valendo.
        console.error(erro);
        void mesa.sair();
      },
      async (numero) => {
        const linhas = textoLidoDe(pdf)?.linhas(numero);
        return linhas ? { pagina: await pdf.pagina(numero), linhas } : null;
      },
    );
    setLeitor(novo);
    const desliga = [mesa.ligar(el, (paginas) => novo.pedir(paginas)), ligarARoda(mesa, el), contornoSoPeloTab(el), pdf.aoMudarTexto?.((n) => novo.refazer(n)), () => novo.fechar()];
    return () => desliga.forEach((f) => f?.());
  }, [mesa, motor, pdf]);
  usarZoomPeloTeclado(mesa);
  useEffect(() => {
    if (document.activeElement?.contains(janela.current)) janela.current!.focus({ preventScroll: true });
  }, [mesa]);

  // Antes de a tela aparecer: a letra nova e a rolagem nova entram juntas, e nada salta.
  useLayoutEffect(() => mesa.recolocar(), [mesa, letra]);
  useLayoutEffect(() => mesa.chegaram(), [mesa, lidas]);
  useEffect(() => void document.fonts?.ready.then(() => mesa.recolocar()), [mesa]);

  const tecla = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "a") return;
    e.preventDefault();
    getSelection()?.selectAllChildren(coluna.current!);
  };

  return (
    <div ref={janela} className={css.mesa} tabIndex={0} data-foco="" data-cheia={cheia || undefined} role="region" aria-label={`Texto de ${leitura.nome}`} onKeyDown={tecla} style={{ "--letra-do-texto": `${letra}px` } as CSSProperties}>
      <div ref={coluna} lang={idioma}>
        {Array.from({ length: pdf.paginas }, (_, i) => (
          <Pagina key={i} numero={i + 1} lida={lidas.get(i + 1) ?? null} leitor={leitor} />
        ))}
      </div>
    </div>
  );
}

const Pagina = memo(function Pagina({ numero, lida, leitor }: { numero: number; lida: PaginaEmTexto | null; leitor: Comum | null }) {
  const vazia = lida && !lida.pecas.length && !lida.falhou;
  return (
    <section className={css.pagina} aria-label={`Página ${numero}`} data-pagina-do-texto={numero} data-pronta={lida ? "" : undefined} data-vazia={vazia || undefined}>
      {lida && (
        <div className={css.coluna} data-corpo="">
          {!vazia && (
            <span className={css.numero} data-fora="" aria-hidden="true">
              p. {numero}
            </span>
          )}
          {lida.falhou ? (
            <p className={css.legenda} data-fora="">
              Esta página não abriu
            </p>
          ) : (
            emListas(lida.pecas).map((g, i) => <Grupo key={i} pecas={g} corpo={lida.corpo} leitor={leitor!} />)
          )}
        </div>
      )}
    </section>
  );
});

/** Os itens seguidos de uma lista ficam juntos, para o leitor de tela dizer quantos são. */
function emListas(pecas: readonly Peca[]): Peca[][] {
  const ehItem = (p: Peca | undefined) => p?.tipo === "bloco" && p.bloco.tipo === "paragrafo" && p.bloco.papel === "lista";
  const grupos: Peca[][] = [];
  for (const [i, p] of pecas.entries()) {
    if (ehItem(p) && ehItem(pecas[i - 1])) grupos.at(-1)!.push(p);
    else grupos.push([p]);
  }
  return grupos;
}

function Grupo({ pecas, corpo, leitor }: { pecas: Peca[]; corpo: number; leitor: Comum }) {
  const p = pecas[0]!;
  if (p.tipo === "nota")
    return (
      <div className={css.nota}>
        <sup data-fora="">{p.numero}</sup>
        <span>
          {p.blocos.map((b, i) => (
            <Trechos key={i} trechos={i ? [{ tipo: "quebra" }, ...b.trechos] : b.trechos} leitor={leitor} />
          ))}
        </span>
      </div>
    );
  const { bloco } = p;
  if (bloco.tipo === "figura") return <Desenho figura={bloco} corpo={corpo} leitor={leitor} />;
  if (bloco.tipo === "tabela") return <DaTabela tabela={bloco} corpo={corpo} leitor={leitor} />;
  if (bloco.papel === "lista")
    return (
      <ul className={css.lista}>
        {pecas.map((x, i) =>
          x.tipo === "bloco" && x.bloco.tipo === "paragrafo" ? (
            <li key={i} style={{ marginLeft: `${x.bloco.nivel * 1.6}em` }}>
              <span className={css.marcador} data-fora="">
                {x.marcador}
              </span>
              <span>
                <Trechos trechos={x.bloco.trechos} leitor={leitor} />
              </span>
            </li>
          ) : null,
        )}
      </ul>
    );
  return <Texto p={bloco} corpo={corpo} leitor={leitor} />;
}

const NIVEIS = ["h2", "h3", "h4", "h5", "h6", "h6"] as const;

function Texto({ p, corpo, leitor }: { p: Paragrafo; corpo: number; leitor: Comum }) {
  const centro = p.alinhamento === "centro" || undefined;
  if (p.papel === "titulo") {
    const maior = Math.max(...p.trechos.map((t) => (temEstilo(t) ? t.estilo.tamanho : 0))) / corpo;
    const Titulo = NIVEIS[Math.min(5, Math.max(0, p.nivel - 1))]!;
    return (
      <Titulo className={css.titulo} data-tamanho={maior >= 1.5 ? "grande" : maior >= 1.2 ? "medio" : "pequeno"} data-centro={centro}>
        <Trechos trechos={p.trechos} leitor={leitor} semNegrito />
      </Titulo>
    );
  }
  if (p.papel === "sumario") {
    // O número da página, que os pontinhos levavam até a margem.
    const i = p.trechos.findLastIndex((t) => t.tipo === "tab");
    return (
      <p className={css.doSumario}>
        <span>
          <Trechos trechos={i < 0 ? p.trechos : p.trechos.slice(0, i)} leitor={leitor} />
        </span>
        {i >= 0 && (
          <span>
            <Trechos trechos={p.trechos.slice(i + 1)} leitor={leitor} />
          </span>
        )}
      </p>
    );
  }
  return (
    <p className={p.papel === "legenda" ? css.legenda : undefined} data-centro={centro}>
      <Trechos trechos={p.trechos} leitor={leitor} />
    </p>
  );
}

function Trechos({ trechos, leitor, semNegrito }: { trechos: readonly Trecho[]; leitor: Comum; semNegrito?: boolean }) {
  return trechos.map((t, i): ReactNode => {
    if (t.tipo === "quebra") return <br key={i} />;
    if (t.tipo === "tab") return " ";
    if (t.tipo === "nota")
      return (
        <sup key={i} data-fora="">
          {t.nota}
        </sup>
      );
    if (t.tipo === "formula") return <Formula key={i} formula={t} leitor={leitor} />;
    const { letra, posicao, sublinhado, riscado } = t.estilo;
    let no: ReactNode = t.texto;
    if (letra.italico) no = <em>{no}</em>;
    if (letra.negrito && !semNegrito) no = <strong>{no}</strong>;
    if (sublinhado && !t.estilo.link) no = <u>{no}</u>;
    if (riscado) no = <s>{no}</s>;
    if (posicao) no = posicao === "sobre" ? <sup>{no}</sup> : <sub>{no}</sub>;
    return <span key={i}>{no}</span>;
  });
}

function usarEndereco(imagem: Imagem): string | undefined {
  const [endereco, setEndereco] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([imagem.dados as BlobPart], { type: imagem.tipo === "jpg" ? "image/jpeg" : "image/png" }));
    setEndereco(url);
    return () => URL.revokeObjectURL(url);
  }, [imagem]);
  return endereco;
}

/** No meio da frase: do tamanho da letra em volta, apoiada na mesma linha que ela. */
function Formula({ formula, leitor }: { formula: FormulaNaLinha; leitor: Comum }) {
  const endereco = usarEndereco(formula.imagem);
  const em = (pontos: number) => `${pontos / formula.estilo.tamanho}em`;
  const style = { width: em(formula.largura), height: em(formula.altura), verticalAlign: em(-formula.desce) };
  return (
    <span className={css.formula} data-desenho={leitor.ehDesenho(formula.imagem) || undefined} style={style}>
      {endereco && <img src={endereco} alt={formula.alt} draggable={false} />}
    </span>
  );
}

/** A figura guarda a proporção que tinha com a letra, até a largura da coluna. */
function Desenho({ figura, corpo, leitor }: { figura: Figura; corpo: number; leitor: Comum }) {
  const endereco = usarEndereco(figura.imagem);
  const style = { width: `${figura.largura / corpo}em`, aspectRatio: `${figura.largura} / ${figura.altura}` };
  const desenho = (
    <div className={css.figura} data-desenho={leitor.ehDesenho(figura.imagem) || undefined} style={style}>
      {endereco && <img src={endereco} alt={figura.alt} draggable={false} />}
    </div>
  );
  if (!figura.numero) return desenho;
  const numero = (
    <span>
      <Trechos trechos={figura.numero.trechos} leitor={leitor} />
    </span>
  );
  return (
    <div className={css.numerada}>
      {figura.numero.aEsquerda && numero}
      {desenho}
      {!figura.numero.aEsquerda && numero}
    </div>
  );
}

function DaTabela({ tabela, corpo, leitor }: { tabela: Tabela; corpo: number; leitor: Comum }) {
  const total = useMemo(() => tabela.larguras.reduce((a, b) => a + b, 0), [tabela]);
  const celula = (c: Celula, i: number, cabeca: boolean) => {
    const Peca = cabeca ? "th" : "td";
    return (
      <Peca key={i} colSpan={c.colunas > 1 ? c.colunas : undefined} rowSpan={c.linhas > 1 ? c.linhas : undefined} scope={cabeca ? "col" : undefined}>
        {c.blocos.map((b, k) => (b.tipo === "paragrafo" ? <p key={k}><Trechos trechos={b.trechos} leitor={leitor} semNegrito={cabeca} /></p> : <Grupo key={k} pecas={[{ tipo: "bloco", bloco: b }]} corpo={corpo} leitor={leitor} />))}
      </Peca>
    );
  };
  return (
    <div className={css.rolaTabela}>
      <table className={css.tabela}>
        <colgroup>
          {tabela.larguras.map((l, i) => (
            <col key={i} style={{ width: `${(l / total) * 100}%` }} />
          ))}
        </colgroup>
        <tbody>
          {tabela.linhas.map((l, i) => (
            <tr key={i}>{l.celulas.map((c, k) => celula(c, k, l.cabecalho))}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
