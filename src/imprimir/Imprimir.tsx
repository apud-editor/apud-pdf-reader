// A TELA IMPRIMIR: por cima da leitura, que fica embaixo como estava. À esquerda, a folha como ela sai; à direita, o cartão.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import { impedeDeAtualizar } from "../atualizacao/impede.ts";
import { perguntaAntesDeSalvar } from "../configuracoes/escolhas.ts";
import type { Leitura } from "../encaixes/index.ts";
import { comandosDe } from "../leitura/comandos.ts";
import { semPdf } from "../moldura/abas.ts";
import { Botao, BotaoDeIcone } from "../pecas/Botao.tsx";
import { Camada, usarCamada } from "../pecas/Camada.tsx";
import { Campo, Lista } from "../pecas/Campo.tsx";
import { Cartao } from "../pecas/Cartao.tsx";
import { CaixaDeMarcar, Escolha } from "../pecas/Escolher.tsx";
import { DeVezEmQuando } from "../pecas/Falado.tsx";
import { usarAtalhos } from "../pecas/teclado.ts";
import { impressao as doPrograma, type Impressao, type Impressora, type OQueFaz, type ParaImprimir } from "../ponte/imprimir.ts";
import { noDiscoComoNaTela, type NaTela } from "../ponte/como-na-tela.ts";
import type { OQueFalta } from "../ponte/loja-no-pdf.ts";
import { fecharImprimir, usarImprimindo } from "./abertas.ts";
import { lerPaginas, paraAImpressora, quantasFolhas, repartir, type Lado, type Papel, type PorFolha } from "./conta.ts";
import { porque } from "./dizer.ts";
import { Folha } from "./Folha.tsx";
import { Previas } from "./previas.ts";
import { esquecerFalha, mandarImprimir, usarNaFila } from "./trabalhos.ts";
import css from "./Imprimir.module.css";

/** O papel que se mostra enquanto a impressora não disse o dela, ou quando não há nenhuma. */
const A4: Papel = { largura: 595.28, altura: 841.89, util: { x: 12, y: 12, largura: 571.28, altura: 817.89 } };
const MAIS_COPIAS = 99;

interface Props {
  leitura: Leitura;
  senha?: string;
  impressao?: Impressao;
  noDisco?: typeof noDiscoComoNaTela;
}

/** Fica sempre na aba do PDF, e só aparece quando a pessoa pede. */
export function TelaDeImprimir(props: Props) {
  const { leitura } = props;
  useEffect(() => () => fecharImprimir(leitura), [leitura]);
  return usarImprimindo(leitura) && <Tela {...props} />;
}

const NADA: OQueFalta = { anotou: false, preencheu: false };

interface ParaOPapel extends NaTela {
  /** O que a pessoa fez e não vai para o papel. */
  falta: OQueFalta;
}

/**
 * Imprime-se de um arquivo, e ele tem de ser o que está na tela: a cópia de passagem ou, para quem salva sempre, o original
 * já gravado.
 */
async function oQueEstaNaTela({ anotacoes, caminho }: Leitura, parar: AbortSignal, noDisco: typeof noDiscoComoNaTela): Promise<ParaOPapel> {
  const loja = anotacoes as typeof anotacoes & Partial<Pick<LojaDaAba, "gravarJa" | "assentar" | "semLer" | "oQueFalta">>;
  if (!loja.gravarJa) return { ...(await noDisco(caminho, parar)), falta: { ...NADA, anotou: anotacoes.lista().length > 0 } };
  const pergunta = perguntaAntesDeSalvar();
  const gravou = await (pergunta ? loja.assentar!() : loja.gravarJa()).catch(() => false);
  const naTela = await noDisco(caminho, parar);
  const tudo = gravou || (pergunta && naTela.completo && !loja.semLer!());
  return { ...naTela, falta: tudo ? NADA : (loja.oQueFalta?.() ?? { ...NADA, anotou: true }) };
}

type DaImpressora = { nome: string; faz: OQueFaz | null; erro: string | null };

function usarImpressoras(impressao: Impressao) {
  const [lista, setLista] = useState<Impressora[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [escolhida, escolher] = useState<string | null>(null);
  const [dela, setDela] = useState<DaImpressora | null>(null);
  const [vez, setVez] = useState(0);
  const olharDeNovo = () => setVez((v) => v + 1);

  // Quem sai para ligar a impressora, ou para trocar o papel dela no Windows, volta e encontra a tela certa.
  useEffect(() => {
    window.addEventListener("focus", olharDeNovo);
    return () => window.removeEventListener("focus", olharDeNovo);
  }, []);

  useEffect(() => {
    let vale = true;
    impressao.impressoras().then(
      (l) => {
        if (!vale) return;
        setErro(null);
        setLista(l);
        escolher((e) => (l.some((i) => i.nome === e) ? e : ((l.find((i) => i.padrao) ?? l[0])?.nome ?? null)));
      },
      (e: unknown) => {
        if (vale) setErro(porque(e));
      },
    );
    return () => void (vale = false);
  }, [impressao, vez]);

  useEffect(() => {
    if (!escolhida) return;
    let vale = true;
    impressao.oQueFaz(escolhida).then(
      (faz) => vale && setDela({ nome: escolhida, faz, erro: null }),
      (e: unknown) => vale && setDela({ nome: escolhida, faz: null, erro: porque(e) }),
    );
    return () => void (vale = false);
  }, [impressao, escolhida, vez]);

  const agora = dela?.nome === escolhida ? dela : null;
  return {
    lista,
    escolhida,
    escolher,
    /** Nulo enquanto ela não respondeu. */
    faz: agora?.faz ?? null,
    /** Enquanto a nova não responde, a folha continua a da anterior: trocar de impressora não pisca. */
    papel: (agora ?? dela)?.faz?.papel ?? A4,
    erro: erro ?? agora?.erro ?? null,
    olharDeNovo,
  };
}

const folhasDePapel = (n: number) => (n === 1 ? "1 folha" : `${n} folhas`);

function Tela({ leitura, senha = "", impressao = doPrograma, noDisco = noDiscoComoNaTela }: Props) {
  const camada = usarCamada();
  const tela = useRef<HTMLElement>(null);
  useEffect(() => impedeDeAtualizar(() => "Falta imprimir, ou sair da impressão."), []);
  const [aberta] = useState(() => comandosDe(leitura).vista().pagina);
  const { lista, escolhida, escolher, faz, papel, erro: erroDaImpressora, olharDeNovo } = usarImpressoras(impressao);

  /** O PDF que vai para o papel, e as imagens dele. */
  const [pronto, setPronto] = useState<{ caminho: string; pdf: ParaImprimir; previas: Previas; falta: OQueFalta } | null>(null);
  const pdf = pronto?.pdf ?? null;
  const falta = pronto?.falta ?? NADA;
  /** A pessoa pode voltar a ler enquanto ele vai para a impressora: a cópia espera por ele. */
  const trabalho = useRef<Promise<void>>(Promise.resolve());
  const [erroDoPdf, setErroDoPdf] = useState<string | null>(null);
  useEffect(() => {
    const parar = new AbortController();
    const naTela = oQueEstaNaTela(leitura, parar.signal, noDisco);
    void (async () => {
      const { caminho, falta } = await naTela;
      const pdf = await impressao.pdf({ caminho, senha });
      if (!parar.signal.aborted) setPronto({ caminho, pdf, falta, previas: new Previas(impressao, { caminho, senha }) });
    })().catch((e: unknown) => parar.signal.aborted || setErroDoPdf(porque(e)));
    return () => {
      parar.abort();
      const fechou = impressao.fechar().catch(console.error);
      void Promise.all([naTela, fechou, trabalho.current]).then(([copia]) => copia.largar(), () => {});
      esquecerFalha(leitura);
    };
  }, [leitura, senha, impressao, noDisco]);

  const [quais, setQuais] = useState<"todas" | "esta" | "algumas">("todas");
  const [escritas, setEscritas] = useState("");
  const [copias, setCopias] = useState(1);
  const [porFolha, setPorFolha] = useState<PorFolha>(1);
  const [querCor, setQuerCor] = useState(true);
  const [querVerso, setQuerVerso] = useState(true);
  const [grifos, setGrifos] = useState(true);
  /** A página que não sai da vista quando as folhas se refazem. */
  const [vendo, setVendo] = useState(aberta);

  const cor = querCor && faz?.cor !== false;
  const frenteEVerso = querVerso && faz?.frenteEVerso !== false;
  const total = leitura.pdf.paginas;
  const lidas = useMemo(() => lerPaginas(escritas, total), [escritas, total]);

  const lados = useMemo<Lado[]>(() => {
    if (!pdf) return [];
    const todas = Array.from({ length: pdf.paginas.length }, (_, i) => i + 1);
    const vao = quais === "todas" ? todas : quais === "esta" ? [aberta] : "erro" in lidas ? [] : lidas.paginas;
    return repartir({ tamanhos: pdf.paginas, quais: vao, papel, porFolha, frenteEVerso });
  }, [pdf, quais, aberta, lidas, papel, porFolha, frenteEVerso]);

  // O lado em que está a página que se via ou, se ela não vai, o primeiro depois dela.
  const achado = lados.findIndex((l) => l.paginas.some((p) => p.numero >= vendo));
  const vez = achado < 0 ? Math.max(0, lados.length - 1) : achado;
  const lado = lados[vez];
  const irAoLado = (para: number) => lados[para] && setVendo(lados[para].paginas[0]!.numero);
  const vizinhos = useMemo(() => [lados[vez + 1], lados[vez - 1]].filter((l) => l !== undefined), [lados, vez]);
  const folhas = quantasFolhas(lados);

  const naFila = usarNaFila(leitura);
  const indo = naFila?.fase === "indo" ? naFila : null;
  const falha = naFila?.fase === "falhou" ? naFila : null;
  const papelMudou = falha?.papelMudou ?? false;
  useEffect(() => {
    if (papelMudou) olharDeNovo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [papelMudou]);

  const pode = !!faz && !!escolhida && !erroDaImpressora && !!pdf?.deixa && lados.length > 0 && !indo;
  const nome = semPdf(leitura.nome);
  const imprimir = async () => {
    if (!pode || !pronto) return;
    esquecerFalha(leitura);
    let arquivo: string | null = null;
    if (faz.arquivo) {
      const pasta = leitura.caminho.slice(0, leitura.caminho.length - leitura.nome.length);
      arquivo = await impressao.ondeGravar(`${pasta}${nome} (impresso).${faz.arquivo}`, faz.arquivo);
      if (!arquivo) return;
    }
    const prontos = paraAImpressora(papel, lados, copias, frenteEVerso);
    await (trabalho.current = mandarImprimir(leitura, { caminho: pronto.caminho, senha }, { impressora: escolhida, nome, papel, cor, frenteEVerso, grifos, arquivo, lados: prontos }, impressao));
  };

  const voltar = () => fecharImprimir(leitura);

  // O que ficou embaixo não recebe foco nem clique, e continua no lugar exato.
  useLayoutEffect(() => {
    const peca = tela.current!;
    const veu = peca.closest("[data-veu]")!;
    const antes = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const atras = [...camada.children].filter((x) => x !== veu && !x.hasAttribute("inert"));
    for (const x of atras) x.setAttribute("inert", "");
    peca.focus({ preventScroll: true });
    return () => {
      for (const x of atras) x.removeAttribute("inert");
      // A busca, se era ela que tinha o foco, já se fechou: ele volta para as folhas.
      (antes?.isConnected ? antes : camada.querySelector<HTMLElement>("[data-foco]"))?.focus({ preventScroll: true });
    };
  }, [camada]);

  const naoVai = pdf && !pdf.deixa ? "Quem fez este PDF não deixa imprimir." : (erroDoPdf ?? falha?.porque);
  const rotulo = lado ? `Folha ${lado.folha} de ${folhas}${lado.verso ? ", verso" : ""}` : "";

  return createPortal(
    <Camada data-veu="" className={css.tela}>
      <Teclas aoVoltar={voltar} aoAnterior={() => irAoLado(vez - 1)} aoProximo={() => irAoLado(vez + 1)} />
      <main ref={tela} aria-label="Imprimir" tabIndex={-1} className={css.dentro}>
        <Botao tipo="mesa" icone="seta-esquerda" className={css.voltar} onClick={voltar}>
          Voltar à leitura
        </Botao>
        <div className={css.previa}>
          {lado && pronto?.pdf.deixa ? (
            <Folha
              lado={lado}
              papel={papel}
              nome={`${rotulo}: ${lado.paginas.length === 1 ? "página" : "páginas"} ${lado.paginas.map((p) => p.numero).join(", ")}`}
              previas={pronto.previas}
              jeito={{ grifos, cor }}
              vizinhos={vizinhos}
              aoFalhar={(e) => setErroDoPdf(porque(e))}
            />
          ) : (
            <div className={css.lugar} />
          )}
          <div className={css.pe}>
            {lado && (
              <>
                <BotaoDeIcone nome="Lado anterior" atalho="PageUp" icone="seta-esquerda" disabled={vez === 0} onClick={() => irAoLado(vez - 1)} />
                <span role="status" className={css.rotulo}>
                  {rotulo}
                </span>
                <BotaoDeIcone nome="Próximo lado" atalho="PageDown" icone="seta-direita" disabled={vez === lados.length - 1} onClick={() => irAoLado(vez + 1)} />
              </>
            )}
          </div>
        </div>
        <Cartao className={css.cartao}>
          <h1>Imprimir</h1>
          <div className={css.escolhas}>
            <div>
              {lista?.length === 0 ? (
                <Lista rotulo="Impressora" disabled valor="" aoMudar={() => {}} opcoes={[{ valor: "", nome: "Nenhuma impressora no Windows" }]} />
              ) : (
                <Lista
                  rotulo="Impressora"
                  disabled={!lista}
                  valor={escolhida ?? ""}
                  aoMudar={escolher}
                  opcoes={(lista ?? []).map((i) => ({ valor: i.nome, nome: i.nome }))}
                />
              )}
              {erroDaImpressora && (
                <p role="alert" className={css.erro}>
                  {erroDaImpressora}
                </p>
              )}
            </div>
            <div>
              <h2>Páginas</h2>
              <Escolha
                nome="Páginas"
                valor={quais}
                aoMudar={setQuais}
                opcoes={[
                  { valor: "todas", nome: "Todas" },
                  { valor: "esta", nome: `Só a p. ${aberta}` },
                  { valor: "algumas", nome: "Algumas" },
                ]}
              />
              {quais === "algumas" && (
                <Campo
                  rotulo="Quais páginas"
                  autoFocus
                  placeholder="2-4, 9"
                  className={css.quais}
                  valor={escritas}
                  aoMudar={setEscritas}
                  erro={escritas.trim() && "erro" in lidas ? lidas.erro : undefined}
                  onKeyDown={(e) => e.key === "Enter" && void imprimir()}
                />
              )}
            </div>
            <div role="group" aria-label="Cópias" className={css.copias}>
              <span>Cópias</span>
              <span className={css.conta}>
                <BotaoDeIcone nome="Diminuir" icone="menos" disabled={copias === 1} onClick={() => setCopias(copias - 1)} />
                <strong role="status">{copias}</strong>
                <BotaoDeIcone nome="Aumentar" icone="adicionar" disabled={copias === MAIS_COPIAS} onClick={() => setCopias(copias + 1)} />
              </span>
            </div>
            <div>
              <h2>Páginas em cada folha</h2>
              <Escolha
                nome="Páginas em cada folha"
                valor={String(porFolha)}
                aoMudar={(v) => setPorFolha(Number(v) as PorFolha)}
                opcoes={["1", "2", "4"].map((valor) => ({ valor, nome: valor }))}
              />
            </div>
            <div>
              <h2>Cor</h2>
              <Escolha
                nome="Cor"
                valor={cor ? "cor" : "cinza"}
                aoMudar={(v) => setQuerCor(v === "cor")}
                desligada={faz?.cor === false}
                opcoes={[
                  { valor: "cor", nome: "Colorida" },
                  { valor: "cinza", nome: "Preto e branco" },
                ]}
              />
            </div>
            <div className={css.caixas}>
              <CaixaDeMarcar nome="Frente e verso" marcada={frenteEVerso} aoMudar={setQuerVerso} desligada={faz?.frenteEVerso === false} />
              <CaixaDeMarcar nome="Imprimir também os grifos" marcada={grifos} aoMudar={setGrifos} />
              {falta.preencheu && <p className={css.nota}>O que você preencheu e ainda não foi gravado no PDF não sai no papel.</p>}
              {grifos && falta.anotou && <p className={css.nota}>As anotações que ainda não foram gravadas no PDF não saem no papel.</p>}
            </div>
          </div>
          {naoVai && (
            <p role="alert" className={css.erro}>
              {naoVai}
            </p>
          )}
          <div className={css.papel}>
            <span>{indo ? "Enviando" : "Papel"}</span>
            <strong>{indo ? `Folha ${indo.folha} de ${indo.folhas}` : folhasDePapel(folhas * copias)}</strong>
          </div>
          <DeVezEmQuando texto={indo ? `Enviando. Folha ${indo.folha} de ${indo.folhas}` : ""} />
          {indo ? (
            <Botao tamanho="grande" disabled={indo.parando} onClick={indo.parar}>
              Cancelar
            </Botao>
          ) : (
            <Botao tipo="principal" tamanho="grande" disabled={!pode} onClick={() => void imprimir()}>
              Imprimir
            </Botao>
          )}
        </Cartao>
      </main>
    </Camada>,
    camada,
  );
}

/** Dentro da camada desta tela: as teclas da leitura, embaixo, estão paradas. */
function Teclas({ aoVoltar, aoAnterior, aoProximo }: { aoVoltar: () => void; aoAnterior: () => void; aoProximo: () => void }) {
  usarAtalhos({ Esc: aoVoltar, PageUp: aoAnterior, PageDown: aoProximo, "Ctrl+P": () => {} });
  return null;
}
