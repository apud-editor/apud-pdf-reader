import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { chaveDoCaminho } from "../leitura/onde-parou.ts";
import { AbelhaProcurando } from "../marca/Abelha.tsx";
import { Flor } from "../marca/Flor.tsx";
import { INICIO, usarAbas } from "../moldura/abas.ts";
import { escolherEAbrir } from "../moldura/abrir.ts";
import { Botao, BotaoDeIcone } from "../pecas/Botao.tsx";
import { Busca } from "../pecas/Campo.tsx";
import { Falado } from "../pecas/Falado.tsx";
import { usarLoja } from "../pecas/loja.ts";
import { usarAtalhos } from "../pecas/teclado.ts";
import { AlgumasFerramentas } from "./AlgumasFerramentas.tsx";
import { usarBusca } from "./busca.ts";
import { usarChegada } from "./chegada.ts";
import { Colecao } from "./Colecao.tsx";
import { Destaque } from "./Destaque.tsx";
import { favoritar, favoritos, modo as lojaDoModo, tirarDoInicio } from "./escolhas.ts";
import type { PastaNoInicio, PdfNoInicio } from "./estante.ts";
import { Faixa } from "./Faixa.tsx";
import { MenuDoPdf, usarMenuDeContexto } from "./MenuDoPdf.tsx";
import { adicionarPasta, tirarPasta } from "./Pastas.tsx";
import { PrimeiraVez } from "./PrimeiraVez.tsx";
import { escolherPasta, usarServico, usarTudo, type Servico } from "./servico.ts";
import css from "./Inicio.module.css";

/** Até aqui, e sem pasta nenhuma, sobra tela: embaixo dos PDFs vêm a faixa de soltar e as ferramentas. */
const POUCOS = 5;

/** A tela do Início e, com uma pasta escolhida na barra lateral, a dela. */
export function Inicio() {
  const s = usarServico();
  const { ultimo, recentes, daPasta, todos } = usarTudo(s);
  const pastas = usarLoja(s.estante.pastas);
  const { inicio } = usarAbas();
  const caminho = "tela" in inicio && inicio.tela === INICIO ? inicio.parametro : undefined;

  if (caminho !== undefined) {
    const pasta = pastas?.find((p) => p.caminho === caminho);
    if (!pasta) return null;
    const pdfs = daPasta.get(caminho) ?? [];
    if (!pdfs.length && pasta.estado !== "pronta" && pasta.estado !== "lendo") return <SemPasta s={s} pasta={pasta} />;
    return <Prateleira s={s} titulo={pasta.nome} pdfs={pdfs} escopo={pdfs} vazio={pasta.estado === "pronta" ? "Nenhum PDF nesta pasta" : ""} />;
  }
  if (!ultimo && !recentes.length) {
    // Ainda não se sabe das pastas: melhor nada, por um instante, do que o convite de quem nunca usou.
    if (!pastas || pastas.some((p) => p.estado === "lendo")) return null;
    if (!pastas.length) return <PrimeiraVez aoEscolherPasta={() => void escolherPasta(s)} />;
  }
  const poucos = pastas?.length === 0 && recentes.length < POUCOS;
  return (
    <Prateleira s={s} tela="Início" titulo="Recentes" pdfs={recentes} escopo={todos} destaque={ultimo} vazio={ultimo ? "" : "Nenhum PDF nas suas pastas"} poucos={poucos} podeTirar />
  );
}

export function Favoritos() {
  const s = usarServico();
  const { favoritos: pdfs } = usarTudo(s);
  return <Prateleira s={s} titulo="Favoritos" pdfs={pdfs} escopo={pdfs} vazio="Nenhum favorito" />;
}

interface DaPrateleira {
  s: Servico;
  /** O nome da tela, quando o título que se vê é o de uma parte dela. */
  tela?: string;
  titulo: string;
  pdfs: readonly PdfNoInicio[];
  /** Onde a busca procura: o Início inteiro, ou só esta pasta. */
  escopo: readonly PdfNoInicio[];
  destaque?: PdfNoInicio | null;
  /** O que dizer quando não há nenhum. */
  vazio: string;
  podeTirar?: boolean;
  /** Embaixo dos PDFs, a faixa de soltar e as ferramentas. */
  poucos?: boolean;
}

/** A busca, o destaque e os PDFs. O Início, os Favoritos e cada pasta são esta mesma tela. */
function Prateleira({ s, titulo, tela = titulo, pdfs, escopo, destaque, vazio, podeTirar, poucos }: DaPrateleira) {
  const rolo = usarChegada();
  const campo = useRef<HTMLDivElement>(null);
  const [escrito, setEscrito] = useState("");
  const { pdfs: achados, paginas, procurando } = usarBusca(s, escopo, escrito);
  const modo = usarLoja(lojaDoModo);
  const osFavoritos = usarLoja(favoritos);
  const chaves = useMemo(() => new Set(osFavoritos.map((f) => chaveDoCaminho(f.caminho))), [osFavoritos]);
  const eFavorito = useCallback((chave: string) => chaves.has(chave), [chaves]);
  const aoFavoritar = useCallback((p: PdfNoInicio) => favoritar({ caminho: p.caminho, nome: p.arquivo }, !chaves.has(p.chave)), [chaves]);
  const menu = usarMenuDeContexto<PdfNoInicio>();
  const buscando = escrito.trim() !== "";
  const mostrado = buscando ? "Resultados" : titulo;
  const Titulo = mostrado === tela ? "h1" : "h2";
  const mostra = buscando ? achados : pdfs;
  const oCampo = () => campo.current?.querySelector("input");

  usarAtalhos({
    "Ctrl+F": () => {
      oCampo()?.focus();
      oCampo()?.select();
    },
  });

  return (
    <main ref={rolo} className={css.rolo} data-foco tabIndex={-1}>
      {Titulo === "h2" && <Falado como="h1">{tela}</Falado>}
      <div className={`${css.dentro} ${poucos && !pdfs.length ? css.soUm : ""}`}>
        <div className={css.alto} ref={campo}>
          <Busca
            nome="Buscar PDF"
            placeholder="Buscar pelo nome ou pelo texto"
            className={css.busca}
            valor={escrito}
            aoMudar={setEscrito}
            onKeyDown={(e) => {
              if (e.key === "Escape" && escrito) setEscrito("");
              else if (e.key === "ArrowDown") rolo.current?.querySelector<HTMLElement>("[data-indice][tabindex='0']")?.focus();
              else return;
              e.preventDefault();
            }}
          />
          <Botao tipo="principal" tamanho="medio" onClick={() => void escolherEAbrir()}>
            Abrir PDF…
          </Botao>
        </div>
        {destaque && !buscando && (
          <Destaque pdf={destaque} capas={s.capas} favorito={eFavorito(destaque.chave)} aoFavoritar={aoFavoritar} aoPedirMenu={menu.pedir} />
        )}
        {(mostra.length > 0 || buscando || !destaque) && (
          <div className={`${css.titulo} ${destaque && !buscando ? css.longe : ""}`}>
            <Titulo>{mostrado}</Titulo>
            <BotaoDeIcone nome="Em miniaturas" icone="miniaturas" ligado={modo === "miniaturas"} onClick={() => lojaDoModo.mudar(() => "miniaturas")} />
            <BotaoDeIcone nome="Em lista" icone="lista" ligado={modo === "lista"} onClick={() => lojaDoModo.mudar(() => "lista")} />
          </div>
        )}
        <Falado como="p" role="status">
          {buscando && !procurando && (mostra.length ? (mostra.length === 1 ? "1 resultado" : `${mostra.length} resultados`) : "Nenhum PDF com essa busca")}
        </Falado>
        {mostra.length > 0 ? (
          <Colecao
            key={buscando ? "busca" : "tudo"}
            nome={mostrado}
            pdfs={mostra}
            modo={modo}
            capas={s.capas}
            rolo={rolo}
            paginas={paginas}
            eFavorito={eFavorito}
            aoFavoritar={aoFavoritar}
            aoPedirMenu={menu.pedir}
          />
        ) : buscando ? (
          !procurando && (
            <Vazio>
              <AbelhaProcurando />
              <strong>Nenhum PDF com essa busca</strong>
            </Vazio>
          )
        ) : (
          vazio && (
            <Vazio>
              <strong>{vazio}</strong>
            </Vazio>
          )
        )}
        {poucos && !buscando && (
          <div className={pdfs.length ? css.embaixo : css.logoEmbaixo}>
            <Faixa aoEscolherPasta={() => void adicionarPasta(s)} />
            <AlgumasFerramentas />
          </div>
        )}
      </div>
      {menu.aberto && (
        <MenuDoPdf
          aberto={menu.aberto}
          favorito={eFavorito(menu.aberto.de.chave)}
          aoFavoritar={aoFavoritar}
          aoTirar={podeTirar && !buscando ? (p) => tirarDoInicio(p.caminho, p.nome) : undefined}
          aoFechar={menu.fechar}
        />
      )}
    </main>
  );
}

const Vazio = ({ children }: { children: ReactNode }) => <div className={css.vazio}>{children}</div>;

/** A pasta foi apagada, está num pen drive que saiu, ou o Windows não a deixa ler. */
function SemPasta({ s, pasta }: { s: Servico; pasta: PastaNoInicio }) {
  const sumiu = pasta.estado === "sumiu";
  return (
    <main ref={usarChegada()} className={css.semPasta} data-foco tabIndex={-1}>
      <Flor estado="nao-deu-certo" />
      <h1>{sumiu ? `Não encontrei ${pasta.nome}` : `Não consegui ler ${pasta.nome}`}</h1>
      <p>{sumiu ? "Se ela está num pen drive ou na rede, conecte e tente de novo." : "O Windows não deixou abrir essa pasta."}</p>
      <div>
        <Botao tipo="principal" tamanho="medio" onClick={() => void s.estante.atualizar()}>
          Tentar de novo
        </Botao>
        <Botao tamanho="medio" onClick={() => void tirarPasta(s, pasta, pasta.caminho)}>
          Tirar do Início
        </Botao>
      </div>
    </main>
  );
}
