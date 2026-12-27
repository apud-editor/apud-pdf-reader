// A JANELA "NOVA ASSINATURA" (ou "Nova rubrica"): desenhar, digitar ou usar uma foto. Os três dão a mesma coisa, uma
// `Imagem`. Trocar de jeito não apaga o que se fez nos outros.
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Ponto } from "../../leitura/medidas.ts";
import { abas, INICIO } from "../../moldura/abas.ts";
import { receberArrastados } from "../../moldura/abrir.ts";
import coresCss from "../../anotacoes/pagina/Cores.module.css";
import { Botao, BotaoDeBarra } from "../../pecas/Botao.tsx";
import { Campo } from "../../pecas/Campo.tsx";
import { CaixaDeMarcar, Escolha } from "../../pecas/Escolher.tsx";
import { Janela } from "../../pecas/Janela.tsx";
import { aoPassarArquivos } from "../../ponte/arrastar.ts";
import { eDoTipo, escolherArquivos, lerArquivoDoTipo } from "../../ponte/escolher.ts";
import type { ArquivoEscolhido } from "../../ponte/index.ts";
import { noCartao, problemaDe } from "../molde/motivos.ts";
import { assinaturaDaFoto } from "./foto.ts";
import { emCss, enderecoDe, TINTAS, type Imagem, type Qual, type Tinta } from "./imagem.ts";
import { abrirLetras, escrever, iniciais, LETRAS, medir, type Letra } from "./letras.ts";
import { caminho, GROSSURA, longe, PAPEL, pintarTracos, type Traco } from "./traco.ts";
import css from "./NovaAssinatura.module.css";

type Jeito = "desenhar" | "digitar" | "foto";
type Foto = { estado: "nenhuma" | "olhando" } | { estado: "pronta"; imagem: Imagem } | { estado: "nao-deu"; frase: string };

/** As palavras que mudam entre as duas. */
const PALAVRAS = {
  assinatura: {
    titulo: "Nova assinatura",
    lugar: "Lugar de desenhar a assinatura",
    aqui: "Assine aqui, com o mouse, o dedo ou uma caneta",
    nome: "Seu nome",
    papel: "Assine num papel branco e tire uma foto.",
    some: "O papel some e fica só a assinatura.",
    naoAchei: "Não encontrei a assinatura nesta foto. Tire outra, num papel branco e com mais luz.",
    naFoto: "A assinatura da foto, sem o papel",
  },
  rubrica: {
    titulo: "Nova rubrica",
    lugar: "Lugar de desenhar a rubrica",
    aqui: "Rubrique aqui, com o mouse, o dedo ou uma caneta",
    nome: "Suas iniciais",
    papel: "Rubrique num papel branco e tire uma foto.",
    some: "O papel some e fica só a rubrica.",
    naoAchei: "Não encontrei a rubrica nesta foto. Tire outra, num papel branco e com mais luz.",
    naFoto: "A rubrica da foto, sem o papel",
  },
} as const satisfies Record<Qual, Record<string, string>>;

/** O último nome digitado, para a rubrica começar pelas iniciais dele. Só na memória. */
let nomeDigitado = "";

interface Props {
  qual: Qual;
  aoFechar: () => void;
  aoUsar: (imagem: Imagem, guardar: boolean) => void;
}

export function NovaAssinatura({ qual, aoFechar, aoUsar }: Props) {
  const palavras = PALAVRAS[qual];
  const [jeito, setJeito] = useState<Jeito>("desenhar");
  const [tracos, setTracos] = useState<readonly Traco[]>([]);
  const [tinta, setTinta] = useState<Tinta>("azul");
  const [nome, setNome] = useState(() => (qual === "rubrica" ? iniciais(nomeDigitado) : nomeDigitado));
  const [letra, setLetra] = useState(LETRAS[0]!);
  const [foto, setFoto] = useState<Foto>({ estado: "nenhuma" });
  const [guardar, setGuardar] = useState(true);

  const vez = useRef(0);
  const olhar = async ({ caminho, nome }: ArquivoEscolhido) => {
    const esta = ++vez.current;
    setJeito("foto");
    setFoto({ estado: "olhando" });
    const frase = (problema: Parameters<typeof noCartao>[0]): Foto => ({ estado: "nao-deu", frase: noCartao(problema, "imagem") });
    const lida = await (eDoTipo("imagem", nome) ? lerArquivoDoTipo("imagem", caminho).then(assinaturaDaFoto) : Promise.reject(new Error(nome))).then(
      (r): Foto => ("imagem" in r ? { estado: "pronta", imagem: r.imagem } : r.problema === "sem-assinatura" ? { estado: "nao-deu", frase: palavras.naoAchei } : frase(r.problema)),
      (erro: unknown) => frase(problemaDe(erro)),
    );
    // A pessoa já escolheu outra, ou fechou a janela.
    if (esta === vez.current) setFoto(lida);
  };
  useEffect(() => () => void vez.current++, []);

  // Também com a janela em "Desenhar": a foto solta aqui só pode ser a da assinatura.
  const receber = useRef(olhar);
  receber.current = olhar;
  useEffect(
    () =>
      receberArrastados((soltos) => {
        const imagem = soltos.find((a) => eDoTipo("imagem", a.nome));
        if (!imagem || abas().ativa !== INICIO) return false;
        void receber.current(imagem);
        return true;
      }),
    [],
  );

  const digitado = nome.trim();
  const escrito = usarLetras(jeito === "digitar" ? digitado : "");
  const pronta = jeito === "desenhar" ? tracos.length > 0 : jeito === "digitar" ? !!digitado && !!escrito : foto.estado === "pronta";
  const usar = () => {
    if (!pronta || (jeito === "digitar" && escrito !== digitado)) return;
    const imagem = jeito === "desenhar" ? pintarTracos(tracos, TINTAS[tinta]) : jeito === "digitar" ? escrever(escrito, letra) : foto.estado === "pronta" ? foto.imagem : null;
    if (imagem) aoUsar(imagem, guardar);
  };

  return (
    <Janela
      titulo={palavras.titulo}
      larga
      aoFechar={aoFechar}
      aoConfirmar={usar}
      pe={
        <>
          <Botao tamanho="medio" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao tipo="principal" tamanho="medio" type="submit" disabled={!pronta}>
            Pôr na página
          </Botao>
        </>
      }
    >
      <Escolha
        nome="Como fazer"
        opcoes={[
          { valor: "desenhar", nome: "Desenhar" },
          { valor: "digitar", nome: "Digitar" },
          { valor: "foto", nome: "Usar uma foto" },
        ]}
        valor={jeito}
        aoMudar={setJeito}
      />
      <div className={css.miolo}>
        {jeito === "desenhar" && <Desenhar palavras={palavras} tracos={tracos} aoMudar={setTracos} tinta={tinta} aoTrocarTinta={setTinta} />}
        {jeito === "digitar" && (
          <Digitar
            rotulo={palavras.nome}
            nome={nome}
            escrito={escrito}
            aoMudar={(novo) => {
              setNome(novo);
              if (qual === "assinatura") nomeDigitado = novo.trim();
            }}
            letra={letra}
            aoTrocarLetra={setLetra}
          />
        )}
        {jeito === "foto" && <UsarFoto palavras={palavras} foto={foto} aoEscolher={(a) => void olhar(a)} />}
      </div>
      <CaixaDeMarcar nome="Guardar neste computador para usar de novo" marcada={guardar} aoMudar={setGuardar} />
    </Janela>
  );
}

interface DeDesenhar {
  palavras: (typeof PALAVRAS)[Qual];
  tracos: readonly Traco[];
  aoMudar: (muda: (tracos: readonly Traco[]) => readonly Traco[]) => void;
  tinta: Tinta;
  aoTrocarTinta: (tinta: Tinta) => void;
}

function Desenhar({ palavras, tracos, aoMudar, tinta, aoTrocarTinta }: DeDesenhar) {
  /** O que se risca agora: só vira traço quando a pessoa levanta a mão. */
  const [atual, setAtual] = useState<Traco | null>(null);
  const riscando = useRef<{ dedo: number; pontos: Ponto[]; ultimo: Ponto } | null>(null);
  const cor = emCss(TINTAS[tinta]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
      e.preventDefault();
      if (!riscando.current) aoMudar((t) => t.slice(0, -1));
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [aoMudar]);

  const comeca = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || riscando.current) return;
    // Sem isto, começaria uma seleção de texto, e o foco sairia de onde está.
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = noPapel(e.currentTarget, e.nativeEvent);
    riscando.current = { dedo: e.pointerId, pontos: [p], ultimo: p };
    setAtual([p]);
  };
  const risca = (e: PointerEvent<SVGSVGElement>) => {
    const r = riscando.current;
    if (r?.dedo !== e.pointerId) return;
    // Entre um quadro e outro da tela, a mão passou por mais pontos: sem eles, a curva rápida viraria um polígono.
    const passou = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const evento of passou.length ? passou : [e.nativeEvent]) {
      r.ultimo = noPapel(e.currentTarget, evento);
      if (longe(r.pontos.at(-1)!, r.ultimo)) r.pontos.push(r.ultimo);
    }
    setAtual([...r.pontos]);
  };
  const acaba = (e: PointerEvent<SVGSVGElement>) => {
    const r = riscando.current;
    if (r?.dedo !== e.pointerId) return;
    riscando.current = null;
    setAtual(null);
    aoMudar((t) => [...t, r.pontos.at(-1) === r.ultimo ? r.pontos : [...r.pontos, r.ultimo]]);
  };

  return (
    <>
      <div className={`${css.papel} ${css.lugar}`}>
        <span className={css.linha} />
        <svg
          viewBox={`0 0 ${PAPEL.largura} ${PAPEL.altura}`}
          role="img"
          aria-label={palavras.lugar}
          fill="none"
          stroke={cor}
          strokeWidth={GROSSURA}
          strokeLinecap="round"
          strokeLinejoin="round"
          onPointerDown={comeca}
          onPointerMove={risca}
          onPointerUp={acaba}
          onPointerCancel={acaba}
        >
          {[...tracos, ...(atual ? [atual] : [])].map((t, i) => (
            <path key={i} d={caminho(t)} />
          ))}
        </svg>
        {!tracos.length && !atual && <span className={css.dica}>{palavras.aqui}</span>}
      </div>
      <div className={css.tintas}>
        <div role="group" aria-label="Tinta">
          {(["azul", "preta"] as const).map((t) => (
            <button key={t} type="button" aria-label={`Tinta ${t}`} title={`Tinta ${t}`} aria-pressed={t === tinta} className={`${coresCss.cor} ${coresCss.grande}`} onClick={() => aoTrocarTinta(t)}>
              <span className={css.tinta} style={{ background: emCss(TINTAS[t]) }} />
            </button>
          ))}
        </div>
        <BotaoDeBarra nome="Limpar" disabled={!tracos.length} onClick={() => aoMudar(() => [])} />
      </div>
    </>
  );
}

function noPapel(papel: Element, e: { clientX: number; clientY: number }): Ponto {
  const r = papel.getBoundingClientRect();
  return { x: ((e.clientX - r.left) * PAPEL.largura) / r.width, y: ((e.clientY - r.top) * PAPEL.altura) / r.height };
}

/** O nome que já se pode medir: enquanto a letra não chega, a medida sairia da letra errada, e o nome, cortado. */
function usarLetras(nome: string): string {
  const [pronto, setPronto] = useState("");
  useEffect(() => {
    if (!nome) return setPronto("");
    let vale = true;
    const chegou = () => vale && setPronto(nome);
    void abrirLetras(nome).then(chegou, chegou);
    return () => void (vale = false);
  }, [nome]);
  return pronto;
}

interface DeDigitar {
  rotulo: string;
  nome: string;
  /** O que já se mostra nas três letras. */
  escrito: string;
  aoMudar: (nome: string) => void;
  letra: Letra;
  aoTrocarLetra: (letra: Letra) => void;
}

function Digitar({ rotulo, nome, escrito, aoMudar, letra, aoTrocarLetra }: DeDigitar) {
  // Quem veio pelo mouse já escreve. Quem vem pelas setas continua na faixa, para poder ir ao jeito seguinte.
  const lugar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!document.activeElement?.matches(":focus-visible")) lugar.current?.querySelector("input")?.focus();
  }, []);
  return (
    <div ref={lugar}>
      <Campo rotulo={rotulo} valor={nome} aoMudar={aoMudar} maxLength={80} />
      <div role="radiogroup" aria-label="Letra" className={css.letras}>
        {LETRAS.map((l, i) => (
          <label key={l.familia}>
            <input type="radio" name="letra-da-assinatura" aria-label={`Letra ${i + 1}`} checked={l === letra} onChange={() => aoTrocarLetra(l)} />
            {escrito && <NomeEscrito nome={escrito} letra={l} />}
          </label>
        ))}
      </div>
    </div>
  );
}

/** O nome no tamanho da letra ou, se não couber, menor: nunca cortado. */
function NomeEscrito({ nome, letra }: { nome: string; letra: Letra }) {
  const m = medir(nome, letra);
  if (!m) return null;
  return (
    <svg viewBox={`${-m.esquerda} ${-m.acima} ${m.largura} ${m.altura}`} width={(m.largura * letra.corpo) / 100} height={(m.altura * letra.corpo) / 100} fill={emCss(TINTAS.azul)} aria-hidden="true">
      <text fontFamily={`"${letra.familia}"`} fontWeight={letra.peso} fontSize="100">
        {nome}
      </text>
    </svg>
  );
}

function UsarFoto({ palavras, foto, aoEscolher }: { palavras: (typeof PALAVRAS)[Qual]; foto: Foto; aoEscolher: (arquivo: ArquivoEscolhido) => void }) {
  const [porCima, setPorCima] = useState(false);
  useEffect(() => aoPassarArquivos(setPorCima), []);
  // Uma janela do Windows de cada vez.
  const escolhendo = useRef(false);
  const escolher = async () => {
    if (escolhendo.current) return;
    escolhendo.current = true;
    try {
      const [arquivo] = await escolherArquivos("imagem", false);
      if (arquivo) aoEscolher(arquivo);
    } catch (erro) {
      console.error("escolher a foto:", erro);
    } finally {
      escolhendo.current = false;
    }
  };
  const { estado } = foto;
  return (
    <div className={`${css.papel} ${css.foto} ${estado === "pronta" ? "" : css.convite} ${porCima ? css.porCima : ""}`}>
      {estado === "nenhuma" && <Exemplo />}
      {estado === "pronta" && <img src={enderecoDe(foto.imagem)} alt={palavras.naFoto} />}
      <p role="status">
        {estado === "nenhuma" && (
          <>
            {palavras.papel}
            <br />
            {palavras.some}
          </>
        )}
        {estado === "olhando" && "Tirando o papel…"}
        {estado === "nao-deu" && foto.frase}
      </p>
      {estado !== "olhando" && (
        <Botao tipo="mesa" onClick={() => void escolher()}>
          {estado === "nenhuma" ? "Escolher foto…" : "Escolher outra…"}
        </Botao>
      )}
    </div>
  );
}

/** Um papelzinho assinado por alguém inventado, como no protótipo. */
const Exemplo = () => (
  <span className={css.exemplo} aria-hidden="true">
    <svg viewBox="0 0 296 94" width="140" fill="none" stroke={emCss(TINTAS.azul)} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M52 12C48 40 44 76 26 84C12 89 8 74 24 65C38 57 56 54 64 50C72 46 76 43 74 51C72 62 60 62 62 52C64 44 76 45 82 50C88 52 98 40 100 46C92 42 84 61 92 61C99 61 102 49 103 45C101 54 100 61 106 60C112 57 114 46 116 46C118 47 113 61 113 61C116 53 124 44 128 46C132 49 124 61 130 61C138 61 142 46 150 46C142 43 136 61 144 61C152 61 154 49 155 45C153 54 152 61 158 60C172 56 180 22 188 14C194 12 184 60 178 78M180 24C204 2 232 16 210 36C202 44 188 45 184 42M214 60C216 50 220 46 222 48C220 54 228 48 232 48C228 58 230 62 238 56C246 50 252 60 262 55C270 51 278 52 288 49" />
    </svg>
  </span>
);
