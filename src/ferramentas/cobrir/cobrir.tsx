// COBRIR DADOS: uma cópia em que o que está embaixo das tarjas não existe mais. Quem apaga e confere é a oficina
// (src-tauri/caixas/oficina/src/cobrir); aqui a pessoa escolhe o quê.
import { useEffect, useState, type FormEvent } from "react";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { Botao } from "../../pecas/Botao.tsx";
import { Campo } from "../../pecas/Campo.tsx";
import { CaixaDeMarcar, Escolha } from "../../pecas/Escolher.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import type { Coberto } from "../../ponte/cobrir.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { Bloco, ErroDaFerramenta, semFinal, type Conferir, type DasOpcoes, type Molde } from "../index.ts";
import { conferirPdf } from "../molde/conferir.ts";
import { usarSessao } from "../molde/contexto.ts";
import { fraseDe } from "../molde/motivos.ts";
import { dizerPaginas } from "../molde/paginas.ts";
import { aConferir } from "../montagem.ts";
import { procurar, type Tipo } from "./achados.ts";
import { oQueSaiu, paginasComSobra } from "./copia.ts";
import { COMECO, comOutras, type Escolhas } from "./escolhas.ts";
import type { Leituras } from "./leituras.ts";
import { paginasDe } from "./Paginas.tsx";
import { aindaServem, doTexto, estaoCobertas, mudarPalavras, quantos, trechosDe } from "./tarjas.ts";
import css from "./Cobrir.module.css";

const TIPOS: readonly (readonly [Tipo, string])[] = [
  ["nome", "Nomes"],
  ["cpf", "CPF"],
  ["endereco", "Endereços"],
  ["telefone", "Telefones"],
  ["email", "E-mails"],
];

const trechos = (n: number) => (n === 1 ? "1 trecho" : `${n} trechos`);

export function cobrir(leituras: Leituras, motor: MotorDeTela): Molde<Escolhas> {
  function OQueCobrir({ arquivos: [arquivo], opcoes, mudar, desligada }: DasOpcoes<Escolhas>) {
    const sessao = usarSessao();
    const leitura = usarLoja(leituras.loja);
    const { caminho, senha, paginas, imagens } = arquivo ?? {};
    useEffect(() => (caminho && paginas ? leituras.querer({ caminho, senha }, (a) => sessao.ler(a)) : undefined), [sessao, caminho, senha, paginas]);

    const esta = leitura?.arquivo.caminho === caminho ? leitura : null;
    const { tarjas } = opcoes;
    return (
      <>
        <Bloco nome="Cobrir">
          <Escolha
            nome="Cobrir"
            opcoes={[
              { valor: "palavras", nome: "Palavras" },
              { valor: "area", nome: "Uma área" },
            ]}
            valor={opcoes.modo}
            aoMudar={(modo) => mudar({ modo })}
            desligada={desligada}
          />
        </Bloco>
        {arquivo && (
          <Bloco nome="Achados neste PDF">
            {esta?.erro ? (
              <p role="status" className={css.frase}>
                {fraseDe(esta.erro, "")}
              </p>
            ) : (
              <>
                <ul className={css.achados}>
                  {TIPOS.map(([tipo, nome]) => {
                    const quais = esta?.achados?.[tipo];
                    return (
                      <li key={tipo}>
                        <CaixaDeMarcar
                          nome={
                            <>
                              {nome} <span>{quais?.length ?? "…"}</span>
                            </>
                          }
                          marcada={!!quais?.length && estaoCobertas(tarjas, quais)}
                          aoMudar={(marcada) => mudar(comOutras(opcoes, mudarPalavras(tarjas, esta!.folhas, quais!, marcada)))}
                          desligada={desligada || !quais?.length}
                        />
                      </li>
                    );
                  })}
                </ul>
                {esta?.achados && <p className={css.frase}>Confira as páginas: pode haver outros.</p>}
                {!!imagens?.length && <p className={css.frase}>{soPorArea(imagens)}</p>}
              </>
            )}
          </Bloco>
        )}
        <TodaVez leitura={esta} opcoes={opcoes} mudar={mudar} desligada={desligada} />
      </>
    );
  }

  function TodaVez({ leitura, opcoes, mudar, desligada }: Pick<DasOpcoes<Escolhas>, "opcoes" | "mudar" | "desligada"> & { leitura: ReturnType<Leituras["loja"]["ler"]> }) {
    const [dado, setDado] = useState("");
    const [dito, setDito] = useState("");
    const pronta = !desligada && !!leitura?.achados;
    const cobre = (e: FormEvent) => {
      e.preventDefault();
      if (!pronta || !dado.trim()) return;
      const { folhas } = leitura!;
      const quais = folhas.flatMap((f, pagina) => procurar(f, dado).map((p) => doTexto(f, pagina, p)));
      setDito(quais.length > 1 ? `Coberta ${quais.length} vezes` : quais.length ? "Coberta 1 vez" : "Não aparece neste PDF");
      if (!quais.length) return;
      setDado("");
      mudar(comOutras(opcoes, mudarPalavras(opcoes.tarjas, folhas, quais, true)));
    };
    return (
      <form className={css.toda} onSubmit={cobre}>
        <Campo
          rotulo="Cobrir toda vez que aparecer"
          placeholder="Uma palavra ou número"
          valor={dado}
          aoMudar={(v) => {
            setDado(v);
            setDito("");
          }}
          disabled={desligada}
        />
        <Botao type="submit" tamanho="medio" disabled={!pronta}>
          Cobrir
        </Botao>
        <p role="status" className={css.dito}>
          {dito}
        </p>
      </form>
    );
  }

  return {
    aceita: { tipo: "pdf" },
    inteiro: true,
    acharImagens: true,
    opcoes: COMECO,
    esquecer: COMECO,
    Opcoes: OQueCobrir,
    Centro: paginasDe(leituras),
    Depois: () => <p className={css.frase}>Na cópia, o que está embaixo das tarjas é apagado de vez. O original não muda.</p>,
    podeIr: ({ opcoes }) => quantos(opcoes.tarjas) > 0,
    frases: {
      botao: ({ opcoes }) => `Cobrir ${trechos(quantos(opcoes.tarjas))}`,
      espera: "Apagando o que está coberto…",
      falha: "Não deu para cobrir",
      abrir: "Abrir o PDF",
      outro: "Cobrir outro PDF…",
    },
    selo: "certo",
    saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)} (coberto).pdf`) }),

    async trabalho({ arquivos: [arquivo], opcoes: { tarjas }, andar, parar }) {
      const { caminho, senha, total, perdidas } = arquivo!;
      const largar = leituras.querer({ caminho, senha }, () => arquivo!.ler());
      const n = quantos(tarjas);
      try {
        let saiu = new Map<number, Set<string>>();
        const pedir = (folhas: Parameters<typeof aindaServem>[1]) => {
          if (!aindaServem(tarjas, folhas)) throw new ErroDaFerramenta("O PDF mudou depois que você escolheu o que cobrir. Abra-o de novo e escolha outra vez.");
          saiu = oQueSaiu(tarjas, folhas);
          return trechosDe(tarjas);
        };
        const { resumo, pdf, comAnotacoes } = await leituras.cobrir(pedir, parar, (foi) => foi > 0 && andar(Math.floor(foi * total))).catch(porQue);
        const sobra = await conferirPdf(motor, pdf, total, { senha, parar, usar: (aberto) => paginasComSobra(aberto, new Map([...saiu].filter(([p]) => !resumo.imagens.includes(p + 1)))) });
        if (sobra?.length) throw semCerteza(sobra[0]!);
        const jaEstavam = aConferir([...perdidas.map((pagina) => ({ aviso: "pagina-em-branco" as const, fonte: 0, pagina })), ...(comAnotacoes ? [] : [{ aviso: "sem-anotacoes" as const, fonte: 0 }])]);
        return { arquivos: [pdf], conferir: [...oQueMudou(resumo), ...jaEstavam], legenda: () => `${n === 1 ? "1 trecho apagado" : `${n} trechos apagados`}. O original não mudou.` };
      } finally {
        largar();
      }
    },
  };
}

function soPorArea(imagens: readonly number[]): string {
  const uma = imagens.length === 1;
  return uma ? `A página ${imagens[0]} é uma imagem. Nela, cubra por área.` : `Algumas páginas são imagens (${dizerPaginas(imagens)}). Nelas, cubra por área.`;
}

const semCerteza = (pagina: number | string) => new ErroDaFerramenta(`Não consegui apagar com certeza o que você cobriu na página ${pagina}. Por isso, não fiz a cópia.`, true);

/** Não deu para ter certeza: a pessoa sabe onde, para cobrir de outro jeito. */
function porQue(erro: unknown): never {
  if (!(erro instanceof ErroDaOficina) || erro.motivo !== "estrutura") throw erro;
  const pagina = /^página (\d+):/.exec(erro.detalhe)?.[1];
  throw pagina ? semCerteza(pagina) : new ErroDaFerramenta("Não consegui apagar com certeza tudo o que você cobriu. Por isso, não fiz a cópia.", true);
}

/** O que a cópia não tem, além do que se cobriu, e o que continua à vista. */
function oQueMudou({ imagens, continuam, ficou }: Coberto): Conferir[] {
  return [
    ...continuam.map(({ texto, paginas }) => ({ texto: `“${texto}” continua à vista`, paginas })),
    ...(imagens.length ? [{ texto: imagens.length > 1 ? "As páginas viraram imagem" : "A página virou imagem", paginas: imagens }] : []),
    ...(ficou.comentarios ? [{ texto: "Os comentários não foram para a cópia" }] : []),
    ...(ficou.anexos ? [{ texto: "Os anexos não foram para a cópia" }] : []),
    ...(ficou.campos ? [{ texto: "Os campos do formulário não se preenchem mais" }] : []),
    ...(ficou.assinatura ? aConferir([{ aviso: "sem-assinatura", fonte: 0 }]) : []),
  ];
}
