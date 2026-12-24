// "Informações do PDF…" (tela Ler 15 do protótipo).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Informacoes, PdfAberto } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { Botao } from "../pecas/Botao.tsx";
import { Janela } from "../pecas/Janela.tsx";
import { usarLoja } from "../pecas/loja.ts";
import { dadosDoArquivo, type DadosDoArquivo, type PedirDados } from "../ponte/informacoes.ts";
import { fecharInformacoes, pedidoDeInformacoes } from "./abertas.ts";
import { dizerGrifos, ondeEsta, papelDoPdf, quando, seusGrifos, tamanhoDoArquivo } from "./dizer.ts";
import { mostrarNaPasta } from "./na-pasta.ts";
import css from "./Informacoes.module.css";

interface Props {
  leitura: Leitura;
  pedirDados?: PedirDados;
}

/** Fica sempre na aba do PDF, e só aparece quando a pessoa pede. */
export function JanelaDeInformacoes(props: Props) {
  const { leitura } = props;
  useEffect(() => () => fecharInformacoes(leitura), [leitura]);
  return usarLoja(pedidoDeInformacoes) === leitura && <DoPdf {...props} />;
}

const NAO_SEI = "Não informado";

function DoPdf({ leitura, pedirDados = dadosDoArquivo }: Props) {
  const { pdf, caminho, nome, anotacoes } = leitura;
  const lista = useSyncExternalStore(anotacoes.ouvir, anotacoes.lista);
  const estado = useSyncExternalStore(anotacoes.ouvir, anotacoes.estado);
  const [noPdf, setNoPdf] = useState<Informacoes | null>(null);
  const [papel, setPapel] = useState<string | null>(null);
  /** `null` enquanto não chegou; `false` quando o arquivo não está mais lá. */
  const [noDisco, setNoDisco] = useState<DadosDoArquivo | null | false>(null);

  useEffect(() => {
    const parar = new AbortController();
    const chega =
      <T,>(poe: (v: T) => void) =>
      (v: T) => {
        if (!parar.signal.aborted) poe(v);
      };
    pdf.informacoes().then(chega(setNoPdf), console.error);
    papelDoPdf(pdf, parar.signal).then(chega(setPapel), console.error);
    return () => parar.abort();
  }, [pdf]);

  // Gravar um grifo muda o tamanho e a data do arquivo.
  const gravado = estado === "gravado";
  useEffect(() => {
    let vale = true;
    pedirDados(caminho).then(
      (d) => vale && setNoDisco(d),
      (erro: unknown) => {
        console.error(erro);
        if (vale) setNoDisco(false);
      },
    );
    return () => void (vale = false);
  }, [pedirDados, caminho, gravado]);

  const data = (ms: number | null) => (ms === null ? NAO_SEI : quando(new Date(ms)));
  const doDisco = (diz: (d: DadosDoArquivo) => string) => (noDisco ? diz(noDisco) : noDisco === false ? NAO_SEI : "");
  const linhas: [string, string][] = [
    ["Título", noPdf ? (noPdf.titulo ?? NAO_SEI) : ""],
    ["Autor", noPdf ? (noPdf.autor ?? NAO_SEI) : ""],
    ["Páginas", papel ? `${pdf.paginas}, ${papel}` : String(pdf.paginas)],
    ["Tamanho", doDisco((d) => tamanhoDoArquivo(d.bytes))],
    ["Onde está", ondeEsta(caminho)],
    ["Criado", doDisco((d) => data(d.criado))],
    ["Mudado", doDisco((d) => data(d.mudado))],
    ["Senha", pdf.temSenha ? "Tem" : "Não tem"],
    ["Seus grifos", dizerGrifos(seusGrifos(lista), estado)],
  ];

  return (
    <Janela titulo={nome} capa={<Capa pdf={pdf} />} aoFechar={() => fecharInformacoes(leitura)}>
      <dl className={css.linhas}>
        {linhas.map(([nome, valor]) => (
          <div key={nome}>
            <dt>{nome}</dt>
            <dd>{valor}</dd>
          </div>
        ))}
      </dl>
      <div data-pe="">
        <Botao onClick={() => void mostrarNaPasta(leitura)}>Mostrar na pasta</Botao>
      </div>
    </Janela>
  );
}

const CAPA = { largura: 72, altura: 96 };

/** A primeira página, ao lado do título de uma janela. */
export function Capa({ pdf }: { pdf: PdfAberto }) {
  const lugar = useRef<HTMLCanvasElement>(null);
  const [tamanho, setTamanho] = useState(CAPA);
  useEffect(() => {
    const parar = new AbortController();
    void (async () => {
      const { largura, altura, giro } = await pdf.pagina(1);
      const [l, a] = giro % 180 ? [altura, largura] : [largura, altura];
      const escala = Math.min(CAPA.largura / l, CAPA.altura / a);
      if (parar.signal.aborted || !lugar.current) return;
      setTamanho({ largura: l * escala, altura: a * escala });
      await pdf.desenhar(1, lugar.current, escala * devicePixelRatio, parar.signal);
      // A primeira página que não abre deixa a capa em branco.
    })().catch(() => {});
    return () => parar.abort();
  }, [pdf]);
  return <canvas ref={lugar} aria-hidden="true" data-pagina="branca" className={css.capa} style={{ width: tamanho.largura, height: tamanho.altura }} />;
}
