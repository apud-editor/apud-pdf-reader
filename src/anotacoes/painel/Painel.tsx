import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { comandosDe } from "../../leitura/comandos.ts";
import { Flor } from "../../marca/Flor.tsx";
import { BotaoDeIcone } from "../../pecas/Botao.tsx";
import { usarDica } from "../../pecas/Dica.tsx";
import { Icone } from "../../pecas/icones.tsx";
import { criarLoja, usarLoja } from "../../pecas/loja.ts";
import { Menu, type ItemDeMenu } from "../../pecas/Menu.tsx";
import { conversasDe } from "../conversas.ts";
import { focoDe } from "../foco.ts";
import { abrir } from "../pagina/gestos.ts";
import { rolar, usarAcompanhar } from "./acompanhar.ts";
import { Anotar } from "./Anotar.tsx";
import { Exportar } from "../exportar/Exportar.tsx";
import { Bolinha } from "./cores.tsx";
import { contar, filtroDe, filtroQueVale, NOME_DO_FILTRO, passa, type Filtro } from "./filtro.ts";
import { irAte } from "./lugar.ts";
import { MenuDaNota } from "./MenuDaNota.tsx";
import type { DaListaParaANota, MenuAberto } from "./Nota.tsx";
import { capituloDa, porPagina, usarCapitulos } from "./paginas.ts";
import { Parte } from "./Parte.tsx";
import { rascunhoDe } from "./rascunho.ts";
import { DaLista, Vigia } from "./vigia.ts";
import css from "./Painel.module.css";

export const usarLista = (leitura: Leitura) => useSyncExternalStore(leitura.anotacoes.ouvir, () => leitura.anotacoes.lista());

const eCor = (f: Filtro) => !["todas", "sublinhado", "comentadas", "escrevi"].includes(f);

/** O índice do que a pessoa marcou: bater o olho, achar o ponto e ir até ele. */
export function Painel({ leitura, fechar }: { leitura: Leitura; fechar: () => void }) {
  const todas = usarLista(leitura);
  const filtro = filtroQueVale(todas, usarLoja(filtroDe(leitura)));
  const { aberto: anotando } = usarLoja(rascunhoDe(leitura));
  const botaoAnotar = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const [aoFiltrar, setAoFiltrar] = useState(0);

  const escolher = (qual: Filtro) => {
    filtroDe(leitura).mudar(() => qual);
    setAoFiltrar((n) => n + 1);
  };
  useLayoutEffect(() => {
    if (aoFiltrar) lista.current!.scrollTop = 0;
  }, [aoFiltrar]);

  return (
    <div role="complementary" aria-label="Anotações" className={css.painel}>
      <div className={css.alto}>
        <h2>Anotações</h2>
        {todas.length > 0 && <span className={css.quantas}>{conversasDe(todas).comecam.length}</span>}
        {todas.length > 0 && <Exportar leitura={leitura} todas={todas} filtro={filtro} />}
        <BotaoDeIcone nome="Fechar as anotações" icone="fechar" onClick={fechar} />
      </div>
      <div className={css.faixa}>
        <div className={css.acoes}>
          {todas.length > 0 && <Filtrar leitura={leitura} filtro={filtro} aoEscolher={escolher} />}
          {!anotando && (
            <button ref={botaoAnotar} type="button" className={css.anotar} onClick={() => rascunhoDe(leitura).mudar((r) => ({ ...r, aberto: true }))}>
              <Icone nome="adicionar" tamanho={17} />
              Anotar
            </button>
          )}
        </div>
        {anotando && <Anotar leitura={leitura} botao={botaoAnotar} />}
      </div>
      <Lista leitura={leitura} filtro={filtro} lista={lista} />
    </div>
  );
}

function Filtrar({ leitura, filtro, aoEscolher }: { leitura: Leitura; filtro: Filtro; aoEscolher: (f: Filtro) => void }) {
  const todas = usarLista(leitura);
  const conta = useMemo(() => contar(todas), [todas]);
  const icone = (f: Filtro) => {
    if (f === "todas") return undefined;
    if (f === "sublinhado") return <Icone nome="sublinhar" tamanho={18} />;
    if (f === "comentadas") return <Icone nome="comentario" tamanho={18} />;
    if (f === "escrevi") return <Icone nome="escrever" tamanho={18} />;
    return <Bolinha cor={f} />;
  };
  const linha = ({ filtro: f, quantas }: { filtro: Filtro; quantas: number }): ItemDeMenu => ({
    rotulo: NOME_DO_FILTRO[f],
    icone: icone(f),
    conta: quantas,
    marcado: f === filtro,
    aoClicar: () => aoEscolher(f),
  });
  const grupos = [[{ filtro: "todas" as const, quantas: conta.todas }], conta.cores, conta.jeitos].filter((g) => g.length);
  return (
    <Menu
      nome="Mostrar"
      largura={248}
      itens={grupos.flatMap((g, i) => [...(i ? ["fio" as const] : []), ...g.map(linha)])}
      botao={(l) => (
        <button type="button" {...l} aria-label={`Mostrar: ${NOME_DO_FILTRO[filtro]}`} className={css.filtrar}>
          {eCor(filtro) && icone(filtro)}
          {NOME_DO_FILTRO[filtro]}
          <Icone nome="seta-baixo" tamanho={16} />
        </button>
      )}
    />
  );
}

/** Quantas partes já se montam ao abrir, a partir da página que se lê. */
const AO_ABRIR = 8;

function Lista({ leitura, filtro, lista }: { leitura: Leitura; filtro: Filtro; lista: React.RefObject<HTMLDivElement | null> }) {
  const todas = usarLista(leitura);
  const loja = focoDe(leitura);
  const foco = usarLoja(loja);
  const capitulos = usarCapitulos(leitura.pdf);
  const [vigia] = useState(() => (typeof IntersectionObserver === "undefined" ? null : new Vigia()));
  const [menu] = useState(() => criarLoja<MenuAberto>(null));
  const { dono, dica } = usarDica({ nome: "Mais opções" });
  const { pagina, parar } = usarAcompanhar(leitura, lista);

  // A que está sendo escrita não some no meio da frase, mesmo que deixe de passar no filtro.
  const escrevendo = foco.escrevendo?.id;
  const conversas = conversasDe(todas);
  const grupos = useMemo(() => porPagina(conversas.comecam.filter((a) => passa(a, filtro, conversas) || a.id === escrevendo)), [conversas, filtro, escrevendo]);

  const [abertura] = useState(() => Math.max(0, grupos.findIndex((g) => (g.pagina ?? 0) >= pagina)));
  useEffect(() => (vigia ? vigia.ligar(lista.current!) : undefined), [vigia, lista]);

  // Quem foi escolhida na página vem para a vista na lista. A que se clicou aqui já está à vista.
  const daqui = useRef<string | null>(null);
  const mostrar = (foco.escrevendo?.onde === "painel" ? foco.escrevendo.id : null) ?? foco.escolhida;
  useLayoutEffect(() => {
    if (mostrar === null) return;
    parar();
    if (daqui.current === mostrar) return void (daqui.current = null);
    const l = lista.current!;
    const el = () => l.querySelector<HTMLElement>(`[data-nota="${CSS.escape(mostrar)}"]`);
    if (!el()) return;
    const daLista = l.getBoundingClientRect();
    const dela = el()!.getBoundingClientRect();
    if (dela.top >= daLista.top + 40 && dela.bottom <= daLista.bottom) return;
    rolar(l, () => l.scrollTop + (el()?.getBoundingClientRect().top ?? 0) - l.getBoundingClientRect().top - 80, true);
    // eslint-disable-next-line
  }, [mostrar]);

  const [paraANota] = useState<DaListaParaANota>(() => ({
    menu,
    dica: dono,
    ir: (a) => {
      daqui.current = a.id;
      parar();
      loja.mudar((f) => ({ ...f, escolhida: a.id }));
      void irAte(leitura, a, lista.current!.closest("[role=tabpanel]") ?? document);
    },
  }));

  const principais = () => [...lista.current!.querySelectorAll<HTMLElement>("[data-principal]")];
  const tecla = (e: KeyboardEvent) => {
    if (e.key === "Escape" && foco.escolhida !== null) loja.mudar((f) => ({ ...f, escolhida: null }));
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const aqui = (e.target as HTMLElement).closest("[data-nota]")?.querySelector<HTMLElement>("[data-principal]");
      const outra = aqui && principais()[principais().indexOf(aqui) + (e.key === "ArrowDown" ? 1 : -1)];
      if (!aqui) return;
      outra?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <DaLista.Provider value={vigia}>
      <div ref={lista} className={css.lista} onKeyDown={tecla}>
        {grupos.map((g, i) => (
          <Parte
            key={g.pagina ?? 0}
            leitura={leitura}
            pagina={g.pagina}
            capitulo={g.pagina === null ? null : capituloDa(capitulos, g.pagina)}
            anotacoes={g.anotacoes}
            respostas={conversas.respostas}
            aqui={g.pagina === pagina}
            comeca={i >= abertura - 1 && i < abertura + AO_ABRIR}
            alvo={g.anotacoes.some((a) => a.id === mostrar) ? mostrar : null}
            lista={paraANota}
          />
        ))}
        {!todas.length && (
          <div className={css.vazio}>
            <Flor estado="sem-arquivo" altura={99} />
            <p>Grife um trecho da página ou clique em Anotar</p>
          </div>
        )}
      </div>
      {dica}
      <OMenu
        leitura={leitura}
        menu={menu}
        aoEscreverNaPagina={async (a) => {
          await comandosDe(leitura).voltarAPagina();
          paraANota.ir(a);
          abrir(leitura, a.id);
        }}
        aoApagar={(id) => {
          const p = principais();
          const i = p.findIndex((x) => x.closest<HTMLElement>("[data-nota]")!.dataset.nota === id);
          (p[i + 1] ?? p[i - 1])?.focus({ preventScroll: true });
        }}
      />
    </DaLista.Provider>
  );
}

interface DoMenu {
  leitura: Leitura;
  menu: DaListaParaANota["menu"];
  aoEscreverNaPagina: (a: Anotacao) => void;
  aoApagar: (id: string) => void;
}

function OMenu({ leitura, menu, aoEscreverNaPagina, aoApagar }: DoMenu) {
  const aberto = usarLoja(menu);
  const a = usarLista(leitura).find((x) => x.id === aberto?.id);
  if (!aberto || !a) return null;
  return <MenuDaNota leitura={leitura} a={a} trecho={aberto.trecho} ancora={aberto.ancora} aoFechar={() => menu.mudar(() => null)} aoEscreverNaPagina={() => aoEscreverNaPagina(a)} aoApagar={() => aoApagar(a.id)} />;
}
