import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { Nota, TextoNaPagina } from "../../contratos/anotacoes.ts";
import type { Pagina } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { SoLer } from "../../leitura/ao-lado/so-ler.ts";
import type { Caixa } from "../../leitura/medidas.ts";
import { usarLoja } from "../../pecas/loja.ts";
import { arrastar, pontoNaFolha } from "../area/arrastar.ts";
import { mover, passoDaSeta } from "../area/quadro-novo.ts";
import { emFrases, emVoz } from "../conversas.ts";
import { focoDe } from "../foco.ts";
import { alargar, caixaDoQuadro, caixaNova, comOTexto, deitadoEm, folhaEmPontos, giroNoCss, paginaDoTexto, passoDoTexto, quadroDaCaixa } from "./caixa-do-texto.ts";
import { abrir, apagar, escrever, escreverNaPagina, eTextoNosso, fecharCartao, porNoLugar } from "./gestos.ts";
import { arrumar, ENTRELINHA, MARGEM, PE_DA_LETRA } from "./linhas-do-texto.ts";
import { usarAcesas, usarDaPagina, usarRespostas } from "./na-pagina.ts";
import { ligar, sessaoDe } from "./sessao.ts";
import css from "./EscritaNaFolha.module.css";

interface Props {
  leitura: Leitura;
  pagina: Pagina;
  escala: number;
}

/** O que a pessoa escreveu em cima da página, e, com "Escrever" ligado, o lugar em que ela clica para escrever mais. */
export function EscritaNaFolha({ leitura, pagina, escala }: Props) {
  const escrevendoNovo = usarLoja(sessaoDe(leitura)).ferramenta === "escrever";
  const textos = usarDaPagina(leitura, pagina.numero).filter(eTextoNosso);
  const respostas = usarRespostas(leitura, pagina.numero);
  const acesas = usarAcesas(leitura, pagina.numero);
  const aberto = usarLoja(focoDe(leitura)).escrevendo;
  const porPonto = escala * (pagina.unidade ?? 1);

  return (
    <>
      {escrevendoNovo && (
        <div
          className={css.papel}
          // Sem isto, começaria uma seleção de texto.
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            const p = pontoNaFolha(e.currentTarget, e);
            escreverNaPagina(leitura, { pagina: pagina.numero, quadro: quadroDaCaixa(pagina, caixaNova({ x: p.x / porPonto, y: p.y / porPonto }, folhaEmPontos(pagina))) });
            ligar(leitura, null);
          }}
        />
      )}
      {textos.map((a) => {
        const escrito = <Texto key={a.id} leitura={leitura} pagina={pagina} porPonto={porPonto} a={a} respostas={respostas.get(a.id)} acesa={acesas.has(a.id)} aberto={aberto?.id === a.id && aberto.onde === "pagina"} />;
        const deitado = deitadoEm(pagina, a);
        if (!deitado) return escrito;
        const { largura, altura } = folhaEmPontos(paginaDoTexto(pagina, a));
        return (
          <div key={a.id} className={css.deitado} style={{ transform: giroNoCss(deitado, { largura: largura * porPonto, altura: altura * porPonto }) }} data-deitado={deitado}>
            {escrito}
          </div>
        );
      })}
    </>
  );
}

interface DoTexto {
  leitura: Leitura;
  pagina: Pagina;
  /** Pixels por ponto. */
  porPonto: number;
  a: TextoNaPagina;
  respostas: readonly Nota[] | undefined;
  acesa: boolean;
  /** A pessoa está escrevendo nele. */
  aberto: boolean;
}

/** Menos que isto, em pixels, a mão só tremeu: foi um clique. */
const TREMEU = 4;
const MEIA_ALCA = 4;

function Texto({ leitura, pagina: comoAparece, porPonto, a, respostas = [], acesa, aberto }: DoTexto) {
  // Daqui para baixo, tudo na folha em que o texto está em pé. Quem o deita com a página é o `transform` de fora.
  const deitado = deitadoEm(comoAparece, a);
  const pagina = paginaDoTexto(comoAparece, a);
  const folha = folhaEmPontos(pagina);
  /** Enquanto o mouse arrasta. A loja só fica sabendo no fim: é um passo só do desfazer. */
  const [puxada, setPuxada] = useState<Caixa | null>(null);
  const caixa = puxada ?? caixaDoQuadro(pagina, a.quadro);
  const { linhas, letra } = arrumar(a.texto, caixa.width, caixa.height);

  /** No lado a lado só se lê. */
  const soLer = useContext(SoLer);
  const botao = useRef<HTMLButtonElement>(null);
  const dentro = useRef<HTMLDivElement>(null);
  const arrastou = useRef(false);
  /** Terminou de escrever pelo teclado: o foco fica no texto, e as setas já o movem. */
  const volta = useRef(false);
  const vez = useRef(0);
  useEffect(() => {
    if (aberto || !volta.current) return;
    volta.current = false;
    botao.current?.focus({ preventScroll: true });
  }, [aberto]);

  const poe = (c: Caixa, chave?: string) => porNoLugar(leitura, a.id, quadroDaCaixa(pagina, c), chave);

  /** `lado` zero: o texto todo anda. */
  const puxa = (lado: -1 | 0 | 1) => (e: PointerEvent<HTMLElement>) => {
    arrastou.current = false;
    if (e.button !== 0) return;
    // O campo não perde o foco, e nenhuma seleção começa.
    e.preventDefault();
    if (!aberto) e.currentTarget.focus({ preventScroll: true });
    const de = pontoNaFolha(e.currentTarget.closest("[data-folha]")!, e);
    const inicio = caixa;
    let nova: Caixa | null = null;
    arrastar(e.nativeEvent, e.currentTarget, {
      move: (p) => {
        const { x: dx, y: dy } = passoDoTexto(deitado, { x: p.x - de.x, y: p.y - de.y });
        if (!nova && Math.hypot(dx, dy) < TREMEU) return;
        arrastou.current = true;
        setPuxada((nova = lado ? alargar(inicio, lado, dx / porPonto, a.texto, folha) : mover(inicio, dx / porPonto, dy / porPonto, folha)));
      },
      fim: (desistiu) => {
        if (nova && !desistiu) poe(nova);
        setPuxada(null);
      },
    });
  };

  const tecla = (e: KeyboardEvent<HTMLButtonElement>) => {
    const seta = passoDaSeta(e);
    if (seta && !e.altKey) {
      const passo = passoDoTexto(deitado, seta);
      const [dx, dy] = [passo.x / porPonto, passo.y / porPonto];
      if (!e.shiftKey) poe(mover(caixa, dx, dy, folha), `mover ${a.id} ${vez.current}`);
      else if (dx) poe(alargar(caixa, 1, dx, a.texto, folha), `esticar ${a.id} ${vez.current}`);
      requestAnimationFrame(() => botao.current?.scrollIntoView({ block: "nearest", inline: "nearest" }));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.currentTarget.closest<HTMLElement>("[data-foco]")?.focus({ preventScroll: true });
      apagar(leitura, a.id);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const naTela: CSSProperties = { left: caixa.left * porPonto, top: caixa.top * porPonto, width: caixa.width * porPonto, height: caixa.height * porPonto };
  // Como no arquivo: o pé da primeira linha fica a uma letra e uma margem do alto da caixa.
  const daLetra: CSSProperties = {
    fontSize: letra * porPonto,
    lineHeight: `${letra * ENTRELINHA * porPonto}px`,
    paddingTop: (MARGEM + letra - (ENTRELINHA / 2 + PE_DA_LETRA) * letra) * porPonto,
    paddingLeft: MARGEM * porPonto,
  };

  /** Quanto falta, em pixels, para a alça caber inteira entre a caixa e a beirada da folha. */
  const falta = (sobra: number) => Math.max(0, MEIA_ALCA - sobra * porPonto);

  const nome = emFrases([`Texto na página: ${a.texto}`, ...respostas.map(emVoz)]);

  if (soLer)
    return (
      <div role="note" className={`${css.escrito} ${css.soLido}`} style={{ ...naTela, ...daLetra }} aria-label={nome}>
        {linhas.map((l, i) => (
          <span key={i}>{l}</span>
        ))}
      </div>
    );
  if (aberto)
    return (
      <div ref={dentro} className={css.aberto} style={naTela} data-escrita="">
        <i className={css.beirada} onPointerDown={puxa(0)} />
        <Campo
          a={a}
          estilo={{ ...daLetra, paddingRight: Math.max(0, MARGEM * porPonto - 2) }}
          aoEscrever={(texto) => escrever(leitura, a.id, texto, quadroDaCaixa(pagina, comOTexto(caixaDoQuadro(pagina, a.quadro), a.texto, texto, folha)))}
          aoSair={(teclado) => {
            // Vazia, ela some, e o foco volta às folhas.
            if (teclado && !a.texto.trim()) dentro.current?.closest<HTMLElement>("[data-foco]")?.focus({ preventScroll: true });
            else volta.current = teclado;
            fecharCartao(leitura);
          }}
        />
        <i className={css.alca} data-lado="esquerda" style={{ marginRight: -falta(caixa.left) }} onPointerDown={puxa(-1)} />
        <i className={css.alca} data-lado="direita" style={{ marginLeft: -falta(folha.largura - caixa.left - caixa.width) }} onPointerDown={puxa(1)} />
      </div>
    );
  return (
    <button
      ref={botao}
      type="button"
      className={css.escrito}
      style={{ ...naTela, ...daLetra }}
      data-escrita=""
      data-acesa={acesa || puxada ? "" : undefined}
      aria-label={nome}
      aria-description="Enter muda o texto, as setas movem, Shift com as setas estica, Delete apaga."
      onPointerDown={puxa(0)}
      onPointerEnter={() => focoDe(leitura).mudar((f) => ({ ...f, olhada: a.id }))}
      onPointerLeave={() => focoDe(leitura).mudar((f) => (f.olhada === a.id ? { ...f, olhada: null } : f))}
      onFocus={() => void vez.current++}
      onKeyDown={tecla}
      onClick={() => {
        if (!arrastou.current) abrir(leitura, a.id);
        arrastou.current = false;
      }}
    >
      {linhas.map((l, i) => (
        <span key={i}>{l}</span>
      ))}
    </button>
  );
}

interface DoCampo {
  a: TextoNaPagina;
  estilo: CSSProperties;
  aoEscrever: (texto: string) => void;
  /** `teclado`: terminou com Esc. */
  aoSair: (teclado: boolean) => void;
}

function Campo({ a, estilo, aoEscrever, aoSair }: DoCampo) {
  const campo = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const c = campo.current!;
    c.focus({ preventScroll: true });
    c.setSelectionRange(c.value.length, c.value.length);
    c.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);
  return (
    <textarea
      ref={campo}
      className={css.campo}
      style={estilo}
      aria-label="Texto na página"
      rows={1}
      value={a.texto}
      // A letra acentuada de um Mac vem em duas partes, que os leitores de PDF não juntam.
      onChange={(e) => aoEscrever(e.target.value.normalize("NFC"))}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        aoSair(true);
      }}
      // Trocar de programa no Windows tira o foco, mas a pessoa volta para continuar.
      onBlur={() => document.hasFocus() && aoSair(false)}
    />
  );
}
