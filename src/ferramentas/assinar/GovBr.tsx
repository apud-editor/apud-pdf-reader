// AS TELAS DE "PELO GOV.BR": a escolha no alto do painel, os três passos, a espera e a pergunta de antes. O que acontece
// está em govbr.ts.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { abrirFerramenta } from "../../moldura/abas.ts";
import { Botao } from "../../pecas/Botao.tsx";
import { Escolha } from "../../pecas/Escolher.tsx";
import { Icone } from "../../pecas/icones.tsx";
import { Janela } from "../../pecas/Janela.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { aoPassarArquivos } from "../../ponte/arrastar.ts";
import { ponte } from "../../ponte/index.ts";
import { dadosDoArquivo } from "../../ponte/informacoes.ts";
import { FICHAS } from "../fichas.ts";
import { Bloco, PaginaDoArquivo, type DasOpcoes } from "../index.ts";
import { Pilha } from "../molde/Pagina.tsx";
import { todasAsPaginas } from "../molde/paginas.ts";
import type { EsperaPropria } from "../molde/tipos.ts";
import type { Escolhas } from "./escolhas.ts";
import { abrirOSite, CABE_NO_SITE, pergunta, receberNaEspera } from "./govbr.ts";
import { Mesa } from "./Mesa.tsx";
import { SuaAssinatura } from "./Painel.tsx";
import css from "./GovBr.module.css";

export function PainelDeAssinar(passar: DasOpcoes<Escolhas>) {
  const { opcoes, mudar, desligada } = passar;
  return (
    <>
      <Bloco nome="Como assinar">
        <Escolha
          nome="Como assinar"
          opcoes={[
            { valor: "na-pagina", nome: "Na página" },
            { valor: "gov-br", nome: "Pelo gov.br" },
          ]}
          valor={opcoes.como}
          aoMudar={(como) => mudar({ como })}
          desligada={desligada}
        />
      </Bloco>
      {opcoes.como === "gov-br" ? <PeloGovBr {...passar} /> : <SuaAssinatura {...passar} />}
    </>
  );
}

export const CentroDeAssinar = (passar: DasOpcoes<Escolhas>) => (passar.opcoes.como === "gov-br" ? <Paginas {...passar} /> : <Mesa {...passar} />);

// ─── antes ────────────────────────────────────────────────────────────────────────────────────────────────────────

const PASSOS = ["O site do gov.br abre no navegador", "Lá, entre na sua conta, escolha o PDF, assine e baixe o PDF assinado", "O PDF assinado aparece aqui e fica junto do original"];

/** `agora`: o passo em que a pessoa está, a partir de 1. */
function Passos({ agora, children }: { agora?: number; children?: React.ReactNode }) {
  return (
    <ol className={css.passos}>
      {PASSOS.map((texto, i) => {
        const feito = agora !== undefined && i + 1 < agora;
        const este = i + 1 === agora;
        return (
          <li key={i} aria-current={este ? "step" : undefined}>
            <b aria-hidden={feito || undefined}>{feito ? <Icone nome="certo" tamanho={16} /> : i + 1}</b>
            <div>
              {texto}
              {este && children}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function PeloGovBr({ arquivos: [arquivo], opcoes: { bytes }, mudar }: DasOpcoes<Escolhas>) {
  const caminho = arquivo?.caminho;
  const guardar = useRef(mudar);
  useEffect(() => {
    guardar.current = mudar;
  });
  useEffect(() => {
    if (!caminho) return;
    let vale = true;
    // Sem saber o tamanho, não se barra ninguém: o site diz, se for o caso.
    void dadosDoArquivo(caminho)
      .then((d) => d.bytes)
      .catch(() => 0)
      .then((n) => vale && guardar.current({ bytes: n }));
    return () => void (vale = false);
  }, [caminho]);

  return (
    <>
      <section className={css.assunto}>
        <Passos />
      </section>
      <Bloco nome="Você precisa de">
        <p className={css.texto}>Uma conta gov.br prata ou ouro e o celular à mão: o código chega nele.</p>
      </Bloco>
      {bytes !== null && bytes > CABE_NO_SITE ? (
        <div role="alert" className={css.conferir}>
          <p>Este PDF tem {Math.round(bytes / 1_000_000)} MB, e o site do gov.br aceita até 100 MB.</p>
          <Botao onClick={() => abrirFerramenta(FICHAS.diminuir.id, caminho)}>{FICHAS.diminuir.noMenu}</Botao>
        </div>
      ) : (
        <div className={css.conferir}>
          <p>Para ser assinado, o PDF vai para o site do governo. Nas outras ferramentas, ele não sai do seu computador.</p>
        </div>
      )}
      <Pergunta />
    </>
  );
}

function Paginas({ arquivos: [arquivo] }: DasOpcoes<Escolhas>) {
  return (
    <div role="group" aria-label="Páginas do PDF" className={css.paginas}>
      {todasAsPaginas(arquivo!.paginas).map((n) => (
        <span key={n} role="img" aria-label={`Página ${n}`}>
          <PaginaDoArquivo arquivo={arquivo!} numero={n} largura={232} />
        </span>
      ))}
    </div>
  );
}

function Pergunta() {
  const agora = usarLoja(pergunta);
  const salvar = useRef<HTMLButtonElement>(null);
  // Quem aperta Enter sem ler salva: é o que não deixa nada para trás.
  useLayoutEffect(() => salvar.current?.focus({ preventScroll: true }), [agora]);
  // A pessoa saiu da ferramenta com a pergunta na tela.
  useEffect(() => () => pergunta.ler()?.responder("voltar"), []);
  if (!agora) return null;
  return (
    <Janela
      titulo="Salvar as alterações antes de assinar?"
      aoFechar={() => agora.responder("voltar")}
      aoConfirmar={() => agora.responder("salvar")}
      pe={
        <>
          <Botao tamanho="medio" onClick={() => agora.responder("sem-elas")}>
            Assinar sem elas
          </Botao>
          <Botao ref={salvar} tipo="principal" tamanho="medio" type="submit">
            Salvar
          </Botao>
        </>
      }
    >
      <p role={agora.porque ? "alert" : undefined} className={css.texto}>
        {agora.porque ?? "O PDF que está na pasta ainda não tem o que você mudou."}
      </p>
    </Janela>
  );
}

// ─── enquanto a pessoa assina ─────────────────────────────────────────────────────────────────────────────────────

function Esperando({ arquivos: [arquivo] }: DasOpcoes<Escolhas>) {
  const [porCima, setPorCima] = useState(false);
  useEffect(() => aoPassarArquivos(setPorCima), []);
  const escolhendo = useRef(false);
  const escolher = async () => {
    if (escolhendo.current) return;
    escolhendo.current = true;
    try {
      const escolhido = await ponte.escolherPdf();
      if (escolhido) receberNaEspera([escolhido]);
    } catch (erro) {
      console.error("escolher:", erro);
    } finally {
      escolhendo.current = false;
    }
  };
  return (
    <div className={`${css.soltar} ${porCima ? css.porCima : ""}`}>
      <span className={css.folha} aria-hidden="true">
        <Pilha varias={arquivo!.paginas > 1}>
          <PaginaDoArquivo arquivo={arquivo!} numero={arquivo!.paginas} largura={96} />
        </Pilha>
      </span>
      <h2>Assine no navegador</h2>
      <p>
        Quando você baixar o PDF assinado, ele aparece aqui.
        <br />
        Se não aparecer, solte-o nesta área.
      </p>
      <Botao data-foco="" onClick={() => void escolher()}>
        Escolher PDF…
      </Botao>
    </div>
  );
}

const NoPainel = ({ arquivos: [arquivo] }: DasOpcoes<Escolhas>) => (
  <section className={css.assunto}>
    <Passos agora={2}>
      <Botao className={css.naPasta} onClick={() => void ponte.mostrarNaPasta(arquivo!.caminho).catch(console.error)}>
        Mostrar o PDF na pasta
      </Botao>
    </Passos>
  </section>
);

const Botoes = () => (
  <Botao tamanho="grande" onClick={abrirOSite}>
    Abrir o site de novo
  </Botao>
);

export const espera: EsperaPropria<Escolhas> = { Centro: Esperando, Opcoes: NoPainel, Botoes, receber: receberNaEspera };
