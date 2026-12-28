import { createContext, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from "react";
import { encaixesDe, type EncaixeDe, type Leitura } from "../encaixes/index.ts";
import { usarBarra } from "../pecas/barra.ts";
import { BotaoDeIcone } from "../pecas/Botao.tsx";
import { Falado } from "../pecas/Falado.tsx";
import { FioDeMel } from "../pecas/FioDeMel.tsx";
import { Menu, type ItemDeMenu } from "../pecas/Menu.tsx";
import { usarAtalhos } from "../pecas/teclado.ts";
import { abrirFerramenta, semPdf } from "./abas.ts";
import { usarTelaCheia } from "./tela-cheia.ts";
import css from "./QuadroDaLeitura.module.css";

type Lado = "esquerda" | "direita";
const NENHUM: Record<Lado, string | null> = { esquerda: null, direita: null };

export interface Paineis {
  aberto(id: string): boolean;
  abrir(id: string): void;
  fechar(id: string): void;
  alternar(id: string): void;
}

const DosPaineis = createContext<Paineis | null>(null);

/** Para o botão da barra que abre um painel. Só um de cada lado fica aberto. */
export function usarPaineis(): Paineis {
  const p = useContext(DosPaineis);
  if (!p) throw new Error("usarPaineis só vale dentro da tela de leitura");
  return p;
}

interface Props {
  /** Enquanto o PDF não abriu, `null`: a barra fica vazia, e a tela não pula quando ele chega. */
  leitura: Leitura | null;
  /** Em que ponto do PDF a pessoa está, de 0 a 1. */
  onde?: number;
  /** As folhas. */
  children?: ReactNode;
}

/** A tela de leitura sem as folhas: a barra nas três zonas, os painéis dos lados e o menu "Mais", tudo dos encaixes. */
export function QuadroDaLeitura({ leitura, onde, children }: Props) {
  const [abertos, setAbertos] = useState<Record<Lado, string | null>>(NENHUM);
  const barra = usarBarra<HTMLDivElement>();

  // Em tela cheia, só a folha: os painéis se fecham, e voltam na saída se a pessoa não abriu outro lá dentro.
  const cheia = usarTelaCheia();
  const [antes, setAntes] = useState<Record<Lado, string | null> | null>(null);
  if (cheia !== (antes !== null)) {
    setAntes(cheia ? abertos : null);
    if (cheia) setAbertos(NENHUM);
    else if (!abertos.esquerda && !abertos.direita) setAbertos(antes!);
  }

  const paineis = useMemo<Paineis>(() => {
    const troca = (id: string, faz: (aberto: string | null) => string | null) => {
      const lado = encaixesDe("painel").find((p) => p.id === id)?.lado;
      if (lado) setAbertos((a) => ({ ...a, [lado]: faz(a[lado]) }));
    };
    return {
      aberto: (id) => abertos.esquerda === id || abertos.direita === id,
      abrir: (id) => troca(id, () => id),
      fechar: (id) => troca(id, (a) => (a === id ? null : a)),
      alternar: (id) => troca(id, (a) => (a === id ? null : id)),
    };
  }, [abertos]);

  const zona = (qual: EncaixeDe<"barra">["zona"]) =>
    leitura &&
    encaixesDe("barra")
      .filter((b) => b.zona === qual)
      .map(({ id, Componente }) => <Componente key={id} leitura={leitura} />);

  const painel = (lado: Lado) => {
    const p = leitura && encaixesDe("painel").find((x) => x.id === abertos[lado]);
    return (
      p && (
        <div className={css[lado]}>
          <p.Componente leitura={leitura} fechar={() => paineis.fechar(p.id)} />
        </div>
      )
    );
  };

  return (
    <DosPaineis.Provider value={paineis}>
      <div className={css.quadro} data-cheia={cheia || undefined}>
        <div className={css.alto}>
          <div {...barra} aria-label="Leitura" className={css.barra}>
            <div className={css.fazer}>{zona("fazer")}</div>
            <div className={css.pagina}>{zona("pagina")}</div>
            <div className={css.ver}>
              {zona("ver")}
              {leitura && <Mais leitura={leitura} />}
            </div>
          </div>
          <div className={css.fio}>
            <FioDeMel onde={onde} />
          </div>
        </div>
        <div className={css.corpo}>
          {painel("esquerda")}
          <main className={css.folhas}>
            {leitura && <Falado como="h1">{semPdf(leitura.nome)}</Falado>}
            {children}
          </main>
          {painel("direita")}
        </div>
      </div>
    </DosPaineis.Provider>
  );
}

/** "Mais › Ferramentas" fica entre os itens de ordem menor e maior que esta. */
const ORDEM_DAS_FERRAMENTAS = 300;

/** Os itens do "Mais", com as ferramentas que servem para este PDF. Um traço separa cada centena da `ordem`. */
export function itensDoMais(leitura: Leitura): ItemDeMenu[] {
  const serve = (e: { aparece?: (l: Leitura) => boolean }) => e.aparece?.(leitura) ?? true;
  const linhas: { ordem: number; item: ItemDeMenu }[] = encaixesDe("mais")
    .filter(serve)
    .map((m) => ({ ordem: m.ordem, item: { rotulo: m.rotulo, atalho: m.atalho, desligado: m.desligado?.(leitura), aoClicar: () => m.aoClicar(leitura) } }));

  const ferramentas = encaixesDe("ferramenta").filter(serve);
  if (ferramentas.length) {
    const itens = ferramentas.map((f) => ({ rotulo: f.noMenu, aoClicar: () => (f.naLeitura ? f.naLeitura(leitura) : abrirFerramenta(f.id, leitura.caminho)) }));
    linhas.push({ ordem: ORDEM_DAS_FERRAMENTAS, item: { rotulo: "Ferramentas", itens } });
  }

  linhas.sort((a, b) => a.ordem - b.ordem);
  const assunto = (i: number) => Math.floor(linhas[i]!.ordem / 100);
  return linhas.flatMap(({ item }, i) => (i > 0 && assunto(i) !== assunto(i - 1) ? ["fio" as const, item] : [item]));
}

function Mais({ leitura }: { leitura: Leitura }) {
  const [, refaz] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const deixam = [...encaixesDe("mais"), ...encaixesDe("ferramenta")].flatMap((m) => m.quandoMudar?.(refaz, leitura) ?? []);
    return () => deixam.forEach((deixa) => deixa());
  }, [leitura]);
  const itens = itensDoMais(leitura);
  // O atalho escrito ao lado do item funciona também com o menu fechado. O do item apagado é ouvido, e não faz nada.
  usarAtalhos(
    Object.fromEntries(itens.flatMap((i) => (i !== "fio" && i.atalho && i.aoClicar ? [[i.atalho, i.desligado ? () => {} : i.aoClicar]] : []))),
  );
  if (!itens.length) return null;
  return <Menu nome="Mais" alinhar="fim" itens={itens} botao={(l) => <BotaoDeIcone nome="Mais" icone="mais" {...l} />} />;
}
