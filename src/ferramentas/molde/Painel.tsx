// O MIOLO E O PÉ DO PAINEL: as opções e os botões de cada fase.
import { Fragment, useEffect, type ReactNode } from "react";
import { avisar } from "../../pecas/Aviso.tsx";
import { Botao } from "../../pecas/Botao.tsx";
import { CaixaDeMarcar } from "../../pecas/Escolher.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { ErroAoSalvar } from "../../ponte/salvar.ts";
import { Bloco } from "./Bloco.tsx";
import { usarSessao } from "./contexto.ts";
import { BlocoDasPaginas } from "./EscolherPaginas.tsx";
import { dizerPaginas } from "./paginas.ts";
import { dizer, type Conferir, type DasOpcoes } from "./tipos.ts";
import css from "./Painel.module.css";

export function Opcoes({ passar }: { passar: DasOpcoes<object> }) {
  const sessao = usarSessao();
  const { arquivos, destino, falha, abrirNoFim, fase } = usarLoja(sessao.loja);
  const { molde } = sessao;
  const { desligada } = passar;
  const [um] = arquivos;
  /** Parado, o que se escolhe se apaga; o que só se lê (o que vai sair, e onde) continua como estava. */
  const apagado = desligada ? { className: css.apagado, "data-desligado": "" } : {};
  const espera = molde.espera?.(passar);
  const DasOpcoes = fase === "esperar" && espera ? espera.Opcoes : molde.Opcoes;
  const paginas = molde.paginas && arquivos.length === 1 && um!.paginas !== 1 && (um!.estado === "pronto" || um!.estado === "lendo");
  return (
    <>
      <div {...(DasOpcoes === molde.Opcoes && apagado)}>
        {paginas && molde.paginas !== "depois" && <BlocoDasPaginas desligada={desligada || um!.estado === "lendo"} />}
        {DasOpcoes && <DasOpcoes {...passar} />}
        {paginas && molde.paginas === "depois" && <BlocoDasPaginas desligada={desligada || um!.estado === "lendo"} />}
      </div>
      {/* Quando o que não deu certo foi a pasta ou o nome, é aqui que se resolve. */}
      {destino && molde.Saem && <molde.Saem {...passar} nomes={destino.nomes} />}
      {/* Se dali não sai arquivo nenhum, não há nome a dizer. */}
      {destino && falha?.escolhaResolve !== "outro-arquivo" && !(espera && fase === "escolher") && (!molde.Saem || (fase === "erro" && falha?.mudarResolve)) && (
        <Bloco nome={destino.titulo ?? "Vai se chamar"}>
          <div className={css.destino}>
            <span>
              <strong>{destino.nomes.length === 1 ? destino.nomes[0] : (destino.resumo ?? `${destino.nomes.length} arquivos`)}</strong>
              <span>{destino.escrita}</span>
            </span>
            <Botao
              tipo="quieto"
              aria-label={destino.nomes.length === 1 ? "Mudar o nome ou a pasta…" : "Mudar a pasta…"}
              disabled={desligada && !falha?.mudarResolve && !(espera && fase === "esperar")}
              onClick={() => void sessao.mudarDestino().catch(console.error)}
            >
              Mudar…
            </Botao>
          </div>
        </Bloco>
      )}
      {molde.Depois && passar.arquivos.length > 0 && <molde.Depois {...passar} />}
      {destino?.nomes.length === 1 && molde.abrirAoTerminar && (
        <div {...apagado}>
          <CaixaDeMarcar nome={molde.abrirAoTerminar} marcada={abrirNoFim} aoMudar={(v) => sessao.mudarAbrirNoFim(v)} desligada={desligada} />
        </div>
      )}
    </>
  );
}

export function ValeConferir({ conferir }: { conferir: readonly Conferir[] }) {
  const sessao = usarSessao();
  if (!conferir.length) return null;
  const arquivos = [...new Set(conferir.map((c) => c.arquivo))];
  return (
    <section aria-label="Vale conferir" className={css.conferir}>
      <h2>Vale conferir</h2>
      {arquivos.map((arquivo) => (
        <Fragment key={arquivo ?? ""}>
          {arquivo && <h3>{arquivo}</h3>}
          <ul>
            {conferir
              .filter((c) => c.arquivo === arquivo)
              .map(({ texto, pagina, paginas = pagina === undefined ? [] : [pagina], seguir }, i) => (
                <Fragment key={i}>
                  <li>
                    <span>{texto}</span>
                    {paginas.length > 0 && <span>{dizerPaginas(paginas)}</span>}
                  </li>
                  {seguir && (
                    <li>
                      <Botao className={css.seguir} onClick={() => sessao.seguir(seguir.opcoes)}>
                        {seguir.nome}
                      </Botao>
                    </li>
                  )}
                </Fragment>
              ))}
          </ul>
        </Fragment>
      ))}
    </section>
  );
}

interface DoRodape {
  escolher: () => Promise<void>;
  palavras: { escolher: string; outro: string };
}

export function Rodape({ escolher, palavras }: DoRodape) {
  const sessao = usarSessao();
  const { fase, feito, falha, arquivos, naoAbriu } = usarLoja(sessao.loja);
  const { frases } = sessao.molde;

  const botao = (nome: string, tipo: "principal" | "neutro" | "quieto", aoClicar: () => void, mais: { disabled?: boolean } = {}): ReactNode => (
    <Botao key={nome} tipo={tipo} tamanho="grande" data-foco={tipo === "principal" || fase === "esperar" ? "" : undefined} onClick={aoClicar} {...mais}>
      {nome}
    </Botao>
  );
  /** O arquivo novo pode ter sido apagado ou levado para outro lugar depois de pronto. */
  const naoFoi = (oque: "arquivo" | "pasta") => (erro: unknown) => {
    console.error("abrir:", erro);
    const { nome } = feito!.salvos[0] ?? arquivos[0]!;
    const motivo = erro instanceof ErroAoSalvar ? erro.motivo : erro;
    if (motivo === "sumiu") avisar({ texto: `Não encontrei ${nome}` });
    else if (motivo === "sem-programa") avisar({ texto: `Nenhum programa deste computador abre ${nome}` });
    else avisar({ texto: `Não deu para abrir ${oque === "pasta" ? "a pasta" : nome}` });
  };
  useEffect(() => {
    if (!naoAbriu) return;
    naoFoi("arquivo")(naoAbriu.erro);
    sessao.jaSabe();
  }, [naoAbriu]);

  const dentro = () => {
    switch (fase) {
      case "escolher":
        return arquivos.length > 0 && botao(dizer(frases.botao, sessao.preparo()), "principal", () => void sessao.comecar(), { disabled: !sessao.podeIr() });
      case "esperar": {
        const espera = sessao.molde.espera?.(sessao.preparo());
        if (!espera) return botao("Cancelar", "neutro", () => sessao.cancelar());
        return [<espera.Botoes key="da-espera" />, botao("Cancelar", "quieto", () => sessao.cancelar())];
      }
      case "pronto": {
        if (feito!.mostrarAqui) return null;
        const mostrar = () => void sessao.mostrarNaPasta().catch(naoFoi("pasta"));
        const outro = botao(frases.outro ?? palavras.outro, "quieto", () => void escolher());
        if (!feito!.salvos.length) return [botao(dizer(frases.abrir ?? "", sessao.preparo()), "principal", () => void sessao.abrir().catch(naoFoi("arquivo"))), outro];
        const varios = feito!.salvos.length > 1;
        if (varios && !frases.abrirVarios) return [botao("Abrir a pasta", "principal", mostrar), outro];
        const abrir = varios ? frases.abrirVarios! : dizer(frases.abrir ?? "", sessao.preparo());
        return [botao(abrir, "principal", () => void sessao.abrir().catch(naoFoi("arquivo"))), botao("Mostrar na pasta", "neutro", mostrar), outro];
      }
      case "erro": {
        const soOutro = falha?.escolhaResolve === "outro-arquivo";
        return [
          !soOutro && botao("Tentar de novo", "principal", () => (falha?.escolhaResolve ? sessao.voltar() : void sessao.comecar())),
          botao(palavras.escolher, soOutro ? "principal" : "neutro", () => {
            sessao.voltar();
            void escolher();
          }),
        ];
      }
    }
  };
  return <div className={css.rodape}>{dentro()}</div>;
}
