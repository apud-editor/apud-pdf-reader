// O QUE A ABA DE UM PDF MOSTRA: enquanto abre, a barra vazia; depois as folhas, o pedido de senha ou o que deu errado.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Anotar } from "../anotacoes/pagina/Anotar.tsx";
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import { ErroAoAbrir } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { TelaDeImprimir } from "../imprimir/Imprimir.tsx";
import { JanelaDeInformacoes } from "../informacoes/Informacoes.tsx";
import { usarAbas, usarRecencia, type AbaDePdf } from "../moldura/abas.ts";
import { QuadroDaLeitura } from "../moldura/QuadroDaLeitura.tsx";
import { usarLoja } from "../pecas/loja.ts";
import { ponte } from "../ponte/index.ts";
import { abrirLeitura } from "./abrir.ts";
import { useSoTexto, useVista } from "./comandos.ts";
import { Folhas } from "./Folhas.tsx";
import { encerrarMedida, pedidoDeMedida } from "./medicao.ts";
import { JanelaDeMedida, Medindo, type Resultado } from "./Medindo.tsx";
import { motorDeTela } from "./motor/index.ts";
import { lembrarOndeParou } from "./navegar/lembrar.ts";
import { Voltar } from "./navegar/Voltar.tsx";
import { NaoDeuParaAbrir, type Motivo } from "./NaoDeuParaAbrir.tsx";
import { PedirSenha } from "./PedirSenha.tsx";
import { Recados } from "./Recados.tsx";
import { lembrarSenha } from "./senhas.ts";

/** Vem quando a pessoa o pede pela primeira vez: traz junto o que lê e entende o texto. */
const SoTexto = lazy(() => import("./so-texto/no-programa.tsx"));

/**
 * Cada PDF aberto guarda as imagens das páginas (até 128 MB). Só os últimos que a pessoa viu as guardam: os outros as
 * soltam, e desenham de novo, no mesmo lugar e no mesmo zoom, quando ela volta.
 */
export const COM_IMAGENS = 3;

type Estado =
  | { fase: "abrindo" }
  | { fase: "senha"; errada: boolean; vez: number }
  | { fase: "aberto"; leitura: Leitura; senha?: string }
  | { fase: "erro"; motivo: Motivo };

/** O programa responde com uma palavra (src-tauri/src/arquivos.rs). */
const motivoDaLeitura = (erro: unknown): Motivo => (erro === "sumiu" || erro === "nao-e-pdf" ? erro : "outro");

export function AbaDoPdf({ aba }: { aba: AbaDePdf }) {
  const recencia = usarRecencia(aba.id);
  // Só abre quando vem para a frente: dez PDFs abertos de uma vez pelo Windows não se leem todos juntos.
  const [veio, setVeio] = useState(recencia >= 0);
  if (!veio && recencia >= 0) setVeio(true);
  const [estado, setEstado] = useState<Estado>({ fase: "abrindo" });
  const [tentativa, setTentativa] = useState<{ senha?: string; vez: number }>({ vez: 0 });
  const dados = useRef<ArrayBuffer | null>(null);

  useEffect(() => {
    if (!veio) return;
    let vale = true;
    let aberta: Leitura | null = null;
    let anotacoes: LojaDaAba | null = null;
    let pararDeLembrar: (() => void) | null = null;
    let esquecerSenha: (() => void) | null = null;
    const { senha, vez } = tentativa;
    void (async () => {
      try {
        dados.current ??= await ponte.lerArquivo(aba.caminho);
      } catch (erro) {
        console.error(erro);
        if (vale) setEstado({ fase: "erro", motivo: motivoDaLeitura(erro) });
        return;
      }
      if (!vale) return;
      try {
        anotacoes = new LojaDaAba(aba.caminho, senha);
        const leitura = await abrirLeitura(motorDeTela, { caminho: aba.caminho, nome: aba.nome, dados: dados.current, senha, anotacoes });
        await anotacoes.pronta();
        if (!vale) return void leitura.pdf.fechar();
        aberta = leitura;
        pararDeLembrar = lembrarOndeParou(leitura);
        if (senha !== undefined && leitura.pdf.temSenha) esquecerSenha = lembrarSenha(aba.caminho, senha);
        // O motor já tem a cópia dele: guardar a nossa dobraria a memória de cada PDF.
        dados.current = null;
        setEstado({ fase: "aberto", leitura, senha });
      } catch (erro) {
        anotacoes?.encerrar();
        if (!vale) return;
        const motivo = erro instanceof ErroAoAbrir ? erro.motivo : "outro";
        if (motivo === "pede-senha" || motivo === "senha-errada") return setEstado({ fase: "senha", errada: motivo === "senha-errada", vez });
        // Arquivo estragado não é defeito do programa; o resto, sim.
        (motivo === "estragado" ? console.warn : console.error)(erro);
        dados.current = null;
        setEstado({ fase: "erro", motivo });
      }
    })();
    return () => {
      vale = false;
      anotacoes?.encerrar();
      pararDeLembrar?.();
      esquecerSenha?.();
      void aberta?.pdf.fechar();
    };
  }, [veio, aba.caminho, aba.nome, tentativa]);

  const tentar = (senha?: string) => setTentativa((t) => ({ senha, vez: t.vez + 1 }));

  // Enquanto a resposta da última tentativa não chega, o motor está conferindo.
  if (estado.fase === "senha") return <PedirSenha errada={estado.errada} conferindo={tentativa.vez !== estado.vez} aoAbrir={tentar} />;
  if (estado.fase === "erro") {
    const deNovo = () => {
      setEstado({ fase: "abrindo" });
      tentar();
    };
    return <NaoDeuParaAbrir aba={aba} motivo={estado.motivo} aoTentar={deNovo} />;
  }
  if (estado.fase === "abrindo") return <QuadroDaLeitura leitura={null} />;
  // Volta ao mesmo lugar e ao mesmo tamanho: quem cuida é `lembrarOndeParou`.
  const abrirDeNovo = () => {
    setEstado({ fase: "abrindo" });
    tentar(estado.senha);
  };
  return <Aberto aba={aba} leitura={estado.leitura} senha={estado.senha} comImagens={recencia < COM_IMAGENS} abrirDeNovo={abrirDeNovo} />;
}

interface DoAberto {
  aba: AbaDePdf;
  leitura: Leitura;
  senha?: string;
  comImagens: boolean;
  abrirDeNovo: () => void;
}

function Aberto({ aba, leitura, senha, comImagens, abrirDeNovo }: DoAberto) {
  // Com duas páginas lado a lado, quem lê a última chegou ao fim. Na primeira linha, ainda não andou nada.
  const pagina = useVista(leitura, (v) => (v.pagina === 1 && v.ate < leitura.pdf.paginas ? 1 : v.ate));
  const soTexto = useSoTexto(leitura);
  const paginas = leitura.pdf.paginas;
  const naFrente = usarAbas().ativa === aba.id;
  const medindo = usarLoja(pedidoDeMedida) === leitura;
  const [resultado, setResultado] = useState<Resultado | null>(null);

  // Trocar de aba no meio da medida estragaria os números: ela para.
  useEffect(() => {
    if (medindo && !naFrente) encerrarMedida();
  }, [medindo, naFrente]);

  return (
    <QuadroDaLeitura leitura={leitura} onde={paginas > 1 ? (pagina - 1) / (paginas - 1) : 1}>
      {medindo ? (
        <Medindo
          nome={aba.nome}
          ler={() => ponte.lerArquivo(aba.caminho)}
          senha={senha}
          aoTerminar={(r) => {
            encerrarMedida();
            setResultado(r);
          }}
          aoParar={encerrarMedida}
        />
      ) : (
        comImagens &&
        (soTexto ? (
          <Suspense>
            <SoTexto leitura={leitura} ler={() => ponte.lerArquivo(aba.caminho)} senha={senha} />
          </Suspense>
        ) : (
          <Folhas leitura={leitura} />
        ))
      )}
      <Anotar aba={aba} leitura={leitura} comFolhas={comImagens && !medindo && !soTexto} abrirDeNovo={abrirDeNovo} />
      <Voltar leitura={leitura} />
      <Recados leitura={leitura} />
      {resultado && <JanelaDeMedida resultado={resultado} aoFechar={() => setResultado(null)} />}
      <TelaDeImprimir leitura={leitura} senha={senha} />
      <JanelaDeInformacoes leitura={leitura} />
    </QuadroDaLeitura>
  );
}
