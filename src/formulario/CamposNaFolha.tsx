// OS CAMPOS DO FORMULÁRIO em cima de cada folha. Eles saem da imagem da página (ver `foraDaImagem`, nas anotações), e
// daqui a pessoa preenche direto. O que ela escreve vai para a loja das anotações, que grava tudo numa fila só.
import { memo, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import type { Campo, LugarDoCampo } from "../contratos/formulario.ts";
import type { Pagina } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { SoLer } from "../leitura/ao-lado/so-ler.ts";
import { quadroNaTela } from "../leitura/medidas.ts";
import { mesaDe } from "../leitura/mesa.ts";
import { avisar } from "../pecas/Aviso.tsx";
import { Falado } from "../pecas/Falado.tsx";
import { Casas, Escolha, EscolhaQueEscreve, ListaAberta, Texto, VariasLinhas, type DoControle } from "./Controles.tsx";
import { apresentar, irAoCampo, mostrar, sessaoDoFormulario } from "./ir.ts";
import { entradaDe, naTela, paradasDe, vizinha } from "./ordem.ts";
import css from "./Campos.module.css";

interface Props {
  leitura: Leitura;
  pagina: Pagina;
  escala: number;
}

const NENHUM: readonly Campo[] = [];
const SEGURA = "formulario";

export function CamposNaFolha({ leitura, pagina, escala }: Props) {
  const loja = leitura.anotacoes;
  const campos = useSyncExternalStore(loja.ouvir, () => loja.campos?.() ?? NENHUM);
  const paradas = useMemo(() => paradasDe(campos, pagina.numero), [campos, pagina.numero]);
  const mesa = mesaDe(leitura.pdf);
  const apertando = useRef(false);
  useEffect(() => () => mesa.segurar(SEGURA, []), [mesa]);
  const soLer = useContext(SoLer);
  if (!paradas.length) return null;
  const todos = paradas.map(({ campo, lugares }) => <UmCampo key={lugares[0]!.noPdfJs} leitura={leitura} pagina={pagina} escala={escala} campo={campo} lugares={lugares} />);
  // No lado a lado só se lê: os campos aparecem como estão, e quem ouve a tela ouve o que há neles.
  if (soLer)
    return (
      <>
        <div className={css.campos} inert>
          {todos}
        </div>
        {paradas.map(({ campo, lugares }) => campo.tipo !== "assinatura" && <Dito key={lugares[0]!.noPdfJs} campo={campo} />)}
      </>
    );

  const entrou = (e: FocusEvent<HTMLElement>) => {
    const lugar = lugarDe(e.target);
    if (!lugar) return;
    const sessao = sessaoDoFormulario(leitura);
    sessao.ultimo = lugar;
    sessao.esperado = null;
    sessao.visitas++;
    // A folha do campo em que se escreve não sai da tela, por mais que a pessoa role.
    mesa.segurar(SEGURA, [pagina.numero]);
    // Com o botão do mouse apertado a página não anda: o campo sairia de baixo dele, e o clique se perderia.
    if (!apertando.current) mostrar(e.target);
  };
  const apertou = () => {
    apertando.current = true;
    const soltou = new AbortController();
    for (const fim of ["pointerup", "pointercancel"]) window.addEventListener(fim, () => (soltou.abort(), (apertando.current = false)), { capture: true, signal: soltou.signal });
  };
  const saiu = () => document.hasFocus() && mesa.segurar(SEGURA, []);

  const tecla = (e: KeyboardEvent<HTMLElement>) => {
    // As teclas de um menu aberto de dentro de um campo também passam por aqui.
    if (e.nativeEvent.isComposing || !e.currentTarget.contains(e.target as Node)) return;
    if (e.key === "Escape") {
      e.currentTarget.closest<HTMLElement>("[data-foco]")?.focus({ preventScroll: true });
      e.stopPropagation();
    } else if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const vai = vizinha(campos, lugarDe(e.target) ?? "", e.shiftKey ? -1 : 1);
      if (!vai) return;
      e.preventDefault();
      irAoCampo(leitura, entradaDe(vai), true);
    } else if (/^(Arrow| $|Enter$|Delete$|Backspace$)/.test(e.key)) e.stopPropagation();
  };

  return (
    <div className={css.campos} onPointerDownCapture={apertou} onFocus={entrou} onBlur={saiu} onKeyDown={tecla}>
      {todos}
    </div>
  );
}

const lugarDe = (alvo: EventTarget) => (alvo instanceof Element ? (alvo.closest<HTMLElement>("[data-campo]")?.dataset.campo ?? null) : null);

interface DoCampo extends Props {
  campo: Campo;
  lugares: readonly LugarDoCampo[];
}

/** O campo que não mudou continua o mesmo objeto: numa folha com cem, cada letra redesenha só um. */
const UmCampo = memo(
  function UmCampo({ leitura, pagina, escala, campo, lugares }: DoCampo) {
    const poe = (valor: readonly string[]) => {
      const sessao = sessaoDoFormulario(leitura);
      leitura.anotacoes.preencher?.(campo.id, valor, `campo ${campo.id} ${sessao.visitas}`);
      if (!campo.senha || sessao.soubeDaSenha) return;
      sessao.soubeDaSenha = true;
      avisar({ id: "senha-num-campo", texto: "Senhas não ficam gravadas no PDF." });
    };
    const naCaixa = (lugar: LugarDoCampo, dentro: (c: DoControle) => ReactNode, marca = false) => (
      <Lugar key={lugar.noPdfJs} leitura={leitura} pagina={pagina} escala={escala} campo={campo} lugar={lugar} marca={marca}>
        {dentro}
      </Lugar>
    );
    const [lugar] = lugares as [LugarDoCampo];
    // A imagem da página já o mostra. Falta dizer o que está nele a quem ouve a tela.
    if (!naTela(campo)) return <Dito campo={campo} />;
    switch (campo.tipo) {
      case "assinatura":
        return <div role="img" aria-label={campo.nome} className={css.assinatura} style={quadroNaTela(pagina, escala, lugar.quadro)} />;
      case "marcar":
        return naCaixa(lugar, () => <Marca campo={campo} lugar={lugar} poe={poe} />, true);
      case "opcoes":
        return (
          <div role="radiogroup" aria-label={campo.nome}>
            {lugares.map((l) => naCaixa(l, () => <Marca campo={campo} lugar={l} poe={poe} redonda />, true))}
          </div>
        );
    }
    const Controle = { texto: campo.casas ? Casas : Texto, linhas: VariasLinhas, escolha: campo.escreve ? EscolhaQueEscreve : Escolha, lista: ListaAberta }[campo.tipo];
    return naCaixa(lugar, (c) => <Controle {...c} campo={campo} poe={poe} />);
  },
  // `lugares` sai do campo e da página.
  (a, b) => a.campo === b.campo && a.pagina === b.pagina && a.escala === b.escala && a.leitura === b.leitura,
);

const escritoDe = (c: Campo) =>
  c.tipo === "marcar" ? (c.valor.length ? "marcado" : "não marcado")
  : c.tipo === "opcoes" ? (c.lugares.find((l) => l.estado !== null && c.valor.includes(l.estado))?.nome ?? c.valor.join())
  : c.valor.map((v) => c.opcoes.find((o) => o.valor === v)?.nome ?? v).join(", ");

/** O nome do campo e o que está nele, para quem ouve a tela. A senha não se diz. */
const Dito = ({ campo }: { campo: Campo }) => <Falado>{[campo.nome, campo.senha ? "" : escritoDe(campo)].filter(Boolean).join(": ")}</Falado>;

interface DoLugar extends Props {
  campo: Campo;
  lugar: LugarDoCampo;
  /** Uma caixa de marcar ou uma bolinha. */
  marca: boolean;
  children: (c: DoControle) => ReactNode;
}

/** O retângulo do campo na folha, com o texto dele em pé. */
function Lugar({ leitura, pagina, escala, campo, lugar, marca, children }: DoLugar) {
  const peca = useRef<HTMLLabelElement>(null);
  useEffect(() => apresentar(leitura, lugar.noPdfJs, peca.current!.querySelector<HTMLElement>("input, textarea, select")!), [leitura, lugar.noPdfJs]);
  const caixa = quadroNaTela(pagina, escala, lugar.quadro);
  // O PDF deita o texto contra o relógio; a folha e o CSS giram a favor dele.
  const giro = (pagina.giro - lugar.giro + 360) % 360;
  const deitado = giro === 90 || giro === 270;
  const [largo, alto] = deitado ? [caixa.height, caixa.width] : [caixa.width, caixa.height];
  const ponta: Record<number, string> = { 90: `translateX(${caixa.width}px)`, 180: `translate(${caixa.width}px, ${caixa.height}px)`, 270: `translateY(${caixa.height}px)` };
  const estilo: CSSProperties = { left: caixa.left, top: caixa.top, width: largo, height: alto, transform: giro ? `${ponta[giro]} rotate(${giro}deg)` : undefined };
  const porPonto = escala * (pagina.unidade ?? 1);
  return (
    <label ref={peca} className={marca ? css.marca : css.caixa} style={estilo} data-campo={lugar.noPdfJs} data-tipo={campo.tipo}>
      {children({ lugar, porPonto, dentro: { largo: largo / porPonto, alto: alto / porPonto } })}
    </label>
  );
}

interface DaMarca {
  campo: Campo;
  lugar: LugarDoCampo;
  poe: (valor: readonly string[]) => void;
  redonda?: boolean;
}

function Marca({ campo, lugar, poe, redonda = false }: DaMarca) {
  const estado = lugar.estado ?? "";
  const ligada = campo.valor.includes(estado);
  const nome = redonda ? (lugar.nome ?? estado) : campo.nome;
  if (!redonda)
    return (
      <>
        <input type="checkbox" aria-label={nome} checked={ligada} onChange={() => poe(ligada ? [] : [estado])} />
        <svg viewBox="0 0 14 14" aria-hidden="true">
          <path d="M2.8 7.4L5.7 10.2L11.2 4.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </>
    );
  return (
    <input
      type="radio"
      aria-label={nome}
      // As da mesma folha andam juntas com as setas. O campo repetido noutra folha tem as bolinhas dele, com a mesma escolha.
      name={`${campo.id} ${campo.lugares[0]!.noPdfJs} ${lugar.pagina}`}
      checked={ligada}
      onChange={() => poe([estado])}
      onClick={() => ligada && campo.desmarca && poe([])}
    />
  );
}
