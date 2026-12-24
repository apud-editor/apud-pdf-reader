// O MIOLO E O PÉ DO PAINEL: as opções e os botões de cada fase.
import type { ReactNode } from "react";
import { avisar } from "../../pecas/Aviso.tsx";
import { Botao } from "../../pecas/Botao.tsx";
import { CaixaDeMarcar } from "../../pecas/Escolher.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { ErroAoSalvar } from "../../ponte/salvar.ts";
import { Bloco } from "./Bloco.tsx";
import { usarSessao } from "./contexto.ts";
import { BlocoDasPaginas } from "./EscolherPaginas.tsx";
import { dizer, type Conferir, type DasOpcoes } from "./tipos.ts";
import css from "./Painel.module.css";

export function Opcoes({ passar }: { passar: DasOpcoes<object> }) {
  const sessao = usarSessao();
  const { arquivos, destino, falha, abrirNoFim, fase } = usarLoja(sessao.loja);
  const { molde } = sessao;
  const { desligada } = passar;
  const [um] = arquivos;
  const apagado = desligada ? css.apagado : "";
  const paginas = molde.paginas && arquivos.length === 1 && um!.paginas !== 1 && (um!.estado === "pronto" || um!.estado === "lendo");
  return (
    <>
      <div className={apagado}>
        {paginas && molde.paginas !== "depois" && <BlocoDasPaginas desligada={desligada || um!.estado === "lendo"} />}
        {molde.Opcoes && <molde.Opcoes {...passar} />}
        {paginas && molde.paginas === "depois" && <BlocoDasPaginas desligada={desligada || um!.estado === "lendo"} />}
      </div>
      {/* Quando o que não deu certo foi a pasta ou o nome, é aqui que se resolve. */}
      {destino && (
        <div className={fase === "erro" && falha?.mudarResolve ? "" : apagado}>
          <Bloco nome={destino.titulo ?? "Vai se chamar"}>
            <div className={css.destino}>
              <span>
                <strong>{destino.nomes.length === 1 ? destino.nomes[0] : (destino.resumo ?? `${destino.nomes.length} arquivos`)}</strong>
                <span>{destino.escrita}</span>
              </span>
              <Botao
                tipo="quieto"
                aria-label={destino.nomes.length === 1 ? "Mudar o nome ou a pasta…" : "Mudar a pasta…"}
                disabled={desligada && !falha?.mudarResolve}
                onClick={() => void sessao.mudarDestino().catch(console.error)}
              >
                Mudar…
              </Botao>
            </div>
          </Bloco>
        </div>
      )}
      {destino?.nomes.length === 1 && molde.abrirAoTerminar && (
        <div className={apagado}>
          <CaixaDeMarcar nome={molde.abrirAoTerminar} marcada={abrirNoFim} aoMudar={(v) => sessao.mudarAbrirNoFim(v)} desligada={desligada} />
        </div>
      )}
    </>
  );
}

export function ValeConferir({ conferir }: { conferir: readonly Conferir[] }) {
  if (!conferir.length) return null;
  return (
    <section aria-label="Vale conferir" className={css.conferir}>
      <h2>Vale conferir</h2>
      <ul>
        {conferir.map(({ texto, pagina }, i) => (
          <li key={i}>
            <span>{texto}</span>
            {pagina !== undefined && <span>p. {pagina}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface DoRodape {
  escolher: () => Promise<void>;
  palavras: { escolher: string; outro: string };
}

export function Rodape({ escolher, palavras }: DoRodape) {
  const sessao = usarSessao();
  const { fase, feito, arquivos } = usarLoja(sessao.loja);
  const { frases } = sessao.molde;

  const botao = (nome: string, tipo: "principal" | "neutro" | "quieto", aoClicar: () => void, mais: { disabled?: boolean } = {}): ReactNode => (
    <Botao key={nome} tipo={tipo} tamanho="grande" data-foco={tipo === "principal" || fase === "esperar" ? "" : undefined} onClick={aoClicar} {...mais}>
      {nome}
    </Botao>
  );
  /** O arquivo novo pode ter sido apagado ou levado para outro lugar depois de pronto. */
  const naoFoi = (oque: "arquivo" | "pasta") => (erro: unknown) => {
    console.error("abrir:", erro);
    const { nome } = feito!.salvos[0]!;
    const sumiu = erro === "sumiu" || (erro instanceof ErroAoSalvar && erro.motivo === "sumiu");
    avisar({ texto: sumiu ? `Não encontrei ${nome}` : `Não deu para abrir ${oque === "pasta" ? "a pasta" : nome}` });
  };

  const dentro = () => {
    switch (fase) {
      case "escolher":
        return arquivos.length > 0 && botao(dizer(frases.botao, sessao.preparo()), "principal", () => void sessao.comecar(), { disabled: !sessao.podeIr() });
      case "esperar":
        return botao("Cancelar", "neutro", () => sessao.cancelar());
      case "pronto": {
        const mostrar = () => void sessao.mostrarNaPasta().catch(naoFoi("pasta"));
        const outro = botao(frases.outro ?? palavras.outro, "quieto", () => void escolher());
        const varios = feito!.salvos.length > 1;
        if (varios && !frases.abrirVarios) return [botao("Abrir a pasta", "principal", mostrar), outro];
        const abrir = varios ? frases.abrirVarios! : dizer(frases.abrir, sessao.preparo());
        return [botao(abrir, "principal", () => void sessao.abrir().catch(naoFoi("arquivo"))), botao("Mostrar na pasta", "neutro", mostrar), outro];
      }
      case "erro":
        return [
          botao("Tentar de novo", "principal", () => void sessao.comecar()),
          botao(palavras.escolher, "neutro", () => {
            sessao.voltar();
            void escolher();
          }),
        ];
    }
  };
  return <footer className={css.rodape}>{dentro()}</footer>;
}
