import { useContext, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import type { Link, Lugar, Pagina } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { usarPaineis } from "../../moldura/QuadroDaLeitura.tsx";
import { BotaoDeBarra } from "../../pecas/Botao.tsx";
import { ponte } from "../../ponte/index.ts";
import { SoLer } from "../ao-lado/so-ler.ts";
import { comandosDe } from "../comandos.ts";
import { quadroNaTela } from "../medidas.ts";
import { saltar } from "../saltar.ts";
import { regua } from "../texto/regua.ts";
import { selecaoDe } from "../texto/selecao.ts";
import { usarVersaoDoTexto } from "../texto/usar-versao.ts";
import { AO_LADO, presoDe } from "./ao-lado.ts";
import { Balao } from "./Balao.tsx";
import { focarAsFolhas } from "./folhas.ts";
import { enderecoSeguro, prepararLinks, type LinkNaFolha } from "./links.ts";
import { Pedaco } from "./Pedaco.tsx";
import { recorteDe, type Recorte } from "./recorte.ts";
import css from "./Links.module.css";

/** Quanto o mouse precisa parar no link, e quanto o balão espera depois que ele sai. */
const PAROU = 180;
const SAIU = 260;

/**
 * Os links por cima da folha. Não são `<a>`: o endereço de um PDF nunca fica ao alcance do navegador, que o abriria com
 * o botão do meio ou ao arrastar. E, sem um `<a>`, arrastar por cima do link seleciona o texto como em qualquer lugar.
 */
export function CamadaDeLinks({ leitura, pagina, escala }: { leitura: Leitura; pagina: Pagina; escala: number }) {
  const versao = usarVersaoDoTexto(leitura.pdf, pagina.numero);
  const [links, setLinks] = useState<readonly LinkNaFolha[]>([]);
  useEffect(() => {
    let vale = true;
    const texto = selecaoDe(leitura.pdf).texto(pagina.numero).catch(() => null);
    Promise.all([leitura.pdf.links(pagina.numero), texto]).then(
      ([l, t]) => vale && setLinks(prepararLinks(l, t, regua)),
      () => {}, // Uma página que não abriu não tem links; quem avisa é a folha.
    );
    return () => void (vale = false);
  }, [leitura.pdf, pagina.numero, versao]);

  const [aberto, setAberto] = useState<{ link: LinkNaFolha; ancora: HTMLElement; comFoco: boolean } | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** O Esc devolve o foco ao link sem abrir de novo o que ela acabou de fechar. */
  const calado = useRef(false);
  const daqui = (faz: () => void, espera: number) => {
    clearTimeout(relogio.current);
    relogio.current = setTimeout(faz, espera);
  };
  const fecha = () => {
    clearTimeout(relogio.current);
    setAberto(null);
  };
  useEffect(() => () => clearTimeout(relogio.current), []);
  // Rolou ou mudou o tamanho: o link saiu de baixo do balão.
  useEffect(() => {
    if (!aberto) return;
    return comandosDe(leitura).ouvir(() => {
      if (noBalao()) focarAsFolhas(aberto.ancora);
      setAberto(null);
    });
  }, [aberto, leitura]);

  if (!links.length) return null;

  /** O que se abriu com um clique, ou onde o foco entrou, só sai com o foco. */
  const saiDaqui = () => daqui(() => setAberto((a) => (a?.comFoco || noBalao() ? a : null)), SAIU);

  const mostra = (i: number, el: HTMLElement, comFoco = false) => {
    // O nome e o destino são os do link inteiro, mesmo que o mouse esteja na segunda linha dele.
    let primeiro = i;
    while (links[primeiro]!.continua) primeiro--;
    setAberto({ link: links[primeiro]!, ancora: el, comFoco });
  };

  const vai = (link: Link, el: HTMLElement) => {
    if (link.tipo !== "dentro") return;
    fecha();
    focarAsFolhas(el);
    saltar(leitura, link.lugar, { manso: true });
  };

  const eventos = (link: LinkNaFolha, i: number) => ({
    onPointerEnter: (e: PointerEvent<HTMLElement>) => {
      const el = e.currentTarget;
      if (e.pointerType !== "touch" && !e.buttons) daqui(() => mostra(i, el), PAROU);
    },
    onPointerLeave: saiDaqui,
    onFocus: (e: { currentTarget: HTMLElement }) => {
      const el = e.currentTarget;
      if (!calado.current && el.matches(":focus-visible")) daqui(() => mostra(i, el), PAROU);
      calado.current = false;
    },
    onBlur: saiDaqui,
    onClick: (e: MouseEvent<HTMLElement>) => {
      // Arrastar por cima do link seleciona o texto; soltar o botão nele não é clicar.
      if (getSelection()?.isCollapsed === false) return;
      const el = e.currentTarget;
      if (link.tipo === "dentro") return vai(link, el);
      clearTimeout(relogio.current);
      mostra(i, el, true);
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const el = e.currentTarget;
      if (e.key === "Enter") {
        e.preventDefault();
        if (link.tipo === "dentro") vai(link, el);
        else mostra(i, el, true);
      } else if (e.key === "Escape" && aberto) {
        e.preventDefault();
        e.stopPropagation();
        fecha();
      } else if (e.key === "Tab" && !e.shiftKey && aberto?.ancora === el) {
        // O balão mora em outro canto do documento: é aqui que o Tab entra nele.
        e.preventDefault();
        setAberto({ ...aberto, comFoco: true });
      } else if (e.key === "Tab") fecha();
    },
  });

  return (
    <>
      {links.map((link, i) => (
        <span
          key={i}
          role="link"
          className={css.link}
          style={quadroNaTela(pagina, escala, link.quadro)}
          {...(link.continua ? { "aria-hidden": true } : { tabIndex: 0, "aria-label": nomeDo(link) })}
          {...eventos(link, i)}
        />
      ))}
      {aberto && (
        <Balao
          key={`${aberto.link.quadro.x1} ${aberto.link.quadro.y1}`}
          nome={nomeDo(aberto.link)}
          ancora={aberto.ancora}
          comFoco={aberto.comFoco}
          aoEntrar={() => clearTimeout(relogio.current)}
          aoSair={saiDaqui}
          aoFechar={() => {
            calado.current = true;
            fecha();
            // Se o foco não passou pelo link (ele já o tinha), o próximo volta a valer.
            queueMicrotask(() => (calado.current = false));
          }}
        >
          {aberto.link.tipo === "fora" ? (
            <DeFora endereco={aberto.link.endereco} aoAbrir={() => (aberto.ancora.focus({ preventScroll: true }), fecha())} />
          ) : (
            <DeDentro leitura={leitura} lugar={aberto.link.lugar} texto={aberto.link.texto} aoIr={() => vai(aberto.link, aberto.ancora)} aoPrender={() => (focarAsFolhas(aberto.ancora), fecha())} />
          )}
        </Balao>
      )}
    </>
  );
}

const noBalao = () => !!document.activeElement?.closest("[data-balao]");

const nomeDo = (l: LinkNaFolha) =>
  l.tipo === "dentro" ? `${l.texto || "Link"}, página ${l.lugar.pagina}` : l.texto && l.texto !== l.endereco ? `${l.texto}, ${l.endereco}` : l.endereco;

/** O endereço inteiro, com o nome do site em destaque: é ele que diz para onde se vai de verdade. */
function DeFora({ endereco, aoAbrir }: { endereco: string; aoAbrir: () => void }) {
  const url = enderecoSeguro(endereco);
  if (!url) return <p className={css.endereco}>{endereco}</p>;
  const inteiro = url.href;
  const onde = url.host ? inteiro.indexOf(url.host, url.protocol.length + 2 + (url.username || url.password ? inteiro.indexOf("@") - url.protocol.length - 1 : 0)) : -1;
  return (
    <>
      <p className={css.endereco}>
        {onde < 0 ? (
          inteiro
        ) : (
          <>
            {inteiro.slice(0, onde)}
            <strong>{url.host}</strong>
            {inteiro.slice(onde + url.host.length)}
          </>
        )}
      </p>
      <div className={css.botoes}>
        <BotaoDeBarra
          nome={url.protocol === "mailto:" ? "Escrever o e-mail" : "Abrir no navegador"}
          onClick={() => {
            ponte.abrirEndereco(inteiro).catch((erro: unknown) => console.error(erro));
            aoAbrir();
          }}
        />
      </div>
    </>
  );
}

/** A largura do balão (Links.module.css) sem as beiradas nem a barra de rolagem, que só aparece no que é comprido. */
const LARGURA = 344;
const guardados = new WeakMap<Lugar, Promise<Recorte>>();

function DeDentro({ leitura, lugar, texto, aoIr, aoPrender }: { leitura: Leitura; lugar: Lugar; texto: string; aoIr: () => void; aoPrender: () => void }) {
  const [recorte, setRecorte] = useState<Recorte | null | "nao-abriu">(null);
  // No lado a lado não há o painel da figura.
  const soLer = useContext(SoLer);
  useEffect(() => {
    let vale = true;
    let pedido = guardados.get(lugar);
    if (!pedido) guardados.set(lugar, (pedido = recorteDe(leitura.pdf, lugar, texto)));
    pedido.then(
      (r) => vale && setRecorte(r),
      (erro: unknown) => {
        console.warn(erro);
        if (vale) setRecorte("nao-abriu");
      },
    );
    return () => void (vale = false);
  }, [leitura.pdf, lugar, texto]);
  const pronto = recorte !== "nao-abriu" ? recorte : null;
  const nome = pronto?.nome ?? (texto || `Página ${lugar.pagina}`);

  return (
    <>
      <div className={css.folhaDoBalao}>
        {pronto && <Pedaco leitura={leitura} recorte={pronto} largura={LARGURA} nome={`${nome}, da página ${lugar.pagina}`} />}
        {recorte === "nao-abriu" && <p className={css.naoAbriu}>Esta página não abriu</p>}
      </div>
      <div className={css.botoes}>
        <BotaoDeBarra nome={`Ir até a p. ${lugar.pagina}`} onClick={aoIr} />
        {pronto && !soLer && <DeixarAoLado leitura={leitura} preso={{ recorte: pronto, lugar, nome }} aoPrender={aoPrender} />}
      </div>
    </>
  );
}

function DeixarAoLado({ leitura, preso, aoPrender }: { leitura: Leitura; preso: { recorte: Recorte; lugar: Lugar; nome: string }; aoPrender: () => void }) {
  const paineis = usarPaineis();
  return (
    <BotaoDeBarra
      nome="Deixar ao lado"
      onClick={() => {
        presoDe(leitura.pdf).mudar(() => preso);
        aoPrender();
        paineis.abrir(AO_LADO);
      }}
    />
  );
}
