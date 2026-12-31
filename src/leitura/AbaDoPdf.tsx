// O QUE A ABA DE UM PDF MOSTRA: enquanto abre, a barra vazia; depois as folhas, o pedido de senha ou o que deu errado.
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Anotar } from "../anotacoes/pagina/Anotar.tsx";
import type { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import { ErroAoAbrir } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { TelaDeOrganizar } from "../ferramentas/organizar/Organizar.tsx";
import { TelaDeImprimir } from "../imprimir/Imprimir.tsx";
import { JanelaDeInformacoes } from "../informacoes/Informacoes.tsx";
import { trocarPdfDaAba, usarAbas, usarRecencia, type AbaDePdf } from "../moldura/abas.ts";
import { QuadroDaLeitura } from "../moldura/QuadroDaLeitura.tsx";
import { abrirOQueDa, type Aberta } from "../nada-se-perde/abrir-o-que-da.ts";
import { acharDeNovo, eOMesmo, mudarDeLugar } from "../nada-se-perde/mudou-de-pasta.ts";
import { NadaSePerde } from "../nada-se-perde/NadaSePerde.tsx";
import { QualDestes } from "../nada-se-perde/QualDestes.tsx";
import { usarLoja } from "../pecas/loja.ts";
import { ponte, type ArquivoEscolhido } from "../ponte/index.ts";
import type { FichaDoPdf } from "../ponte/pastas.ts";
import { usarLado, type Emprestimo } from "./ao-lado/comparando.ts";
import { NoLado } from "./ao-lado/Lado.tsx";
import { AoLadoDaAba } from "./ao-lado/TelaAoLado.tsx";
import { useSoTexto, useVista } from "./comandos.ts";
import { Folhas } from "./Folhas.tsx";
import { encerrarMedida, pedidoDeMedida } from "./medicao.ts";
import { JanelaDeMedida, Medindo, type Resultado } from "./Medindo.tsx";
import { motorDeTela } from "./motor/index.ts";
import { lembrarOndeParou } from "./navegar/lembrar.ts";
import { Voltar } from "./navegar/Voltar.tsx";
import { NaoDeuParaAbrir, type Motivo } from "./NaoDeuParaAbrir.tsx";
import { chaveDoCaminho, copiarParada } from "./onde-parou.ts";
import { PedirSenha } from "./PedirSenha.tsx";
import { Recados } from "./Recados.tsx";
import { lembrarSenha, senhaDe } from "./senhas.ts";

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
  | { fase: "aberto"; leitura: Leitura; anotacoes: LojaDaAba; senha?: string }
  /** Não está mais onde estava, e há parecidos em outro lugar. */
  | { fase: "qual"; pdfs: readonly FichaDoPdf[] }
  | { fase: "erro"; motivo: Motivo };

/** O programa responde com uma palavra (src-tauri/src/arquivos.rs). */
const motivoDaLeitura = (erro: unknown): Motivo => (erro === "sumiu" || erro === "nao-e-pdf" ? erro : "outro");

export function AbaDoPdf({ aba }: { aba: AbaDePdf }) {
  const recencia = usarRecencia(aba.id);
  // Num lado a lado (o seu, ou o de outra aba), o PDF desta aba é desenhado lá.
  const lado = usarLado(aba.id, usarAbas().ativa);
  // Só abre quando vem para a frente, ou para o lado de outro: dez PDFs abertos de uma vez pelo Windows não se leem todos juntos.
  const [veio, setVeio] = useState(recencia >= 0);
  if (!veio && (recencia >= 0 || lado)) setVeio(true);
  const [estado, setEstado] = useState<Estado>({ fase: "abrindo" });
  const [tentativa, setTentativa] = useState<{ senha?: string; vez: number; semPressa?: boolean }>({ vez: 0 });
  const dados = useRef<ArrayBuffer | null>(null);
  const pararDeLembrar = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!veio) return;
    let vale = true;
    let aberta: Aberta | null = null;
    let esquecerSenha: (() => void) | null = null;
    // A pessoa pode já a ter escrito numa ferramenta.
    const { senha = senhaDe(aba.caminho), vez, semPressa } = tentativa;
    void (async () => {
      try {
        dados.current ??= await ponte.lerArquivo(aba.caminho);
      } catch (erro) {
        const motivo = motivoDaLeitura(erro);
        // Um arquivo que mudou de lugar não é defeito do programa.
        (motivo === "sumiu" ? console.warn : console.error)(erro);
        const { certeza, pdfs } = vale && motivo === "sumiu" ? await acharDeNovo(aba.caminho) : { certeza: false, pdfs: [] };
        if (!vale) return;
        if (certeza) {
          mudarDeLugar(aba.caminho, pdfs[0]!);
          return trocarPdfDaAba(aba.id, pdfs[0]!.caminho, pdfs[0]!.nome);
        }
        setEstado(pdfs.length ? { fase: "qual", pdfs } : { fase: "erro", motivo });
        return;
      }
      if (!vale) return;
      try {
        const pronta = await abrirOQueDa(motorDeTela, { caminho: aba.caminho, nome: aba.nome, dados: dados.current, senha }, semPressa);
        const { leitura, anotacoes } = pronta;
        if (!vale) {
          anotacoes.encerrar();
          return void leitura.pdf.fechar();
        }
        aberta = pronta;
        pararDeLembrar.current = lembrarOndeParou(leitura);
        if (senha !== undefined && leitura.pdf.temSenha) esquecerSenha = lembrarSenha(aba.caminho, senha);
        // O motor já tem a cópia dele: guardar a nossa dobraria a memória de cada PDF.
        dados.current = null;
        setEstado({ fase: "aberto", leitura, anotacoes, senha });
      } catch (erro) {
        if (!vale) return;
        const motivo = erro instanceof ErroAoAbrir ? erro.motivo : "outro";
        if (motivo === "pede-senha" || motivo === "senha-errada") return setEstado({ fase: "senha", errada: motivo === "senha-errada" && tentativa.senha !== undefined, vez });
        // Arquivo estragado não é defeito do programa; o resto, sim.
        (motivo === "estragado" ? console.warn : console.error)(erro);
        dados.current = null;
        setEstado({ fase: "erro", motivo });
      }
    })();
    return () => {
      vale = false;
      aberta?.anotacoes.encerrar();
      pararDeLembrar.current?.();
      pararDeLembrar.current = null;
      esquecerSenha?.();
      void aberta?.leitura.pdf.fechar();
    };
  }, [veio, aba.id, aba.caminho, aba.nome, tentativa]);

  const tentar = (senha?: string, semPressa?: boolean) => setTentativa((t) => ({ senha, vez: t.vez + 1, semPressa }));
  const abrirOutro = ({ caminho, nome }: ArquivoEscolhido) => {
    setEstado({ fase: "abrindo" });
    dados.current = null;
    if (chaveDoCaminho(caminho) === chaveDoCaminho(aba.caminho)) tentar();
    else trocarPdfDaAba(aba.id, caminho, nome);
  };
  /** O que a pessoa apontou no lugar do que sumiu. */
  const abrirAchado = (achado: ArquivoEscolhido) => {
    mudarDeLugar(aba.caminho, achado);
    abrirOutro(achado);
  };

  /** Antes de o PDF abrir, a senha ou o que deu errado aparece onde ele apareceria. */
  const naTela = (conteudo: ReactNode) => (
    <>
      {lado ? (
        <NoLado aba={aba} lado={lado}>
          {conteudo}
        </NoLado>
      ) : (
        conteudo
      )}
      <AoLadoDaAba aba={aba} />
    </>
  );

  // Enquanto a resposta da última tentativa não chega, o motor está conferindo.
  if (estado.fase === "senha") return naTela(<PedirSenha errada={estado.errada} conferindo={tentativa.vez !== estado.vez} aoAbrir={tentar} />);
  if (estado.fase === "erro") {
    const deNovo = () => {
      setEstado({ fase: "abrindo" });
      tentar();
    };
    const procurou = async (escolhido: ArquivoEscolhido) => ((await eOMesmo(aba, escolhido)) ? abrirAchado : abrirOutro)(escolhido);
    return naTela(<NaoDeuParaAbrir aba={aba} motivo={estado.motivo} aoTentar={deNovo} aoProcurar={(e) => void procurou(e)} />);
  }
  if (estado.fase === "qual") return naTela(<QualDestes aba={aba} pdfs={estado.pdfs} aoEscolher={abrirAchado} aoNenhum={() => setEstado({ fase: "erro", motivo: "sumiu" })} />);
  if (estado.fase === "abrindo") return naTela(!lado && <QuadroDaLeitura leitura={null} />);
  // Volta ao mesmo lugar e ao mesmo tamanho: quem cuida é `lembrarOndeParou`.
  const abrirDeNovo = (semPressa?: boolean) => {
    setEstado({ fase: "abrindo" });
    tentar(estado.senha, semPressa);
  };
  const continuarNaCopia = (copia: ArquivoEscolhido) => {
    // Guarda o lugar de agora, e a cópia começa por ele.
    pararDeLembrar.current?.();
    copiarParada(aba.caminho, copia);
    // Tudo o que faltava foi na cópia: o rascunho do original não precisa voltar.
    void estado.anotacoes.descartar();
    estado.anotacoes.largar();
    abrirOutro(copia);
  };
  return (
    <>
      <Aberto aba={aba} leitura={estado.leitura} senha={estado.senha} lado={lado} comImagens={recencia >= 0 && recencia < COM_IMAGENS} abrirDeNovo={abrirDeNovo} continuarNaCopia={continuarNaCopia} />
      <AoLadoDaAba aba={aba} />
    </>
  );
}

interface DoAberto {
  aba: AbaDePdf;
  leitura: Leitura;
  senha?: string;
  lado: Emprestimo | null;
  comImagens: boolean;
  abrirDeNovo: (semPressa?: boolean) => void;
  continuarNaCopia: (copia: ArquivoEscolhido) => void;
}

function Aberto({ aba, leitura, senha, lado, comImagens, abrirDeNovo, continuarNaCopia }: DoAberto) {
  // Com duas páginas lado a lado, quem lê a última chegou ao fim. Na primeira linha, ainda não andou nada.
  const pagina = useVista(leitura, (v) => (v.pagina === 1 && v.ate < leitura.pdf.paginas ? 1 : v.ate));
  const soTexto = useSoTexto(leitura);
  const paginas = leitura.pdf.paginas;
  const naFrente = usarAbas().ativa === aba.id;
  const medindo = usarLoja(pedidoDeMedida) === leitura;
  // Num lado a lado, as imagens valem pela aba em que a tela dele está.
  const recenciaDoLado = usarRecencia(lado?.c.aba ?? aba.id);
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
        !lado &&
        (soTexto ? (
          <Suspense>
            <SoTexto leitura={leitura} ler={() => ponte.lerArquivo(aba.caminho)} senha={senha} />
          </Suspense>
        ) : (
          <Folhas leitura={leitura} />
        ))
      )}
      <Anotar aba={aba} leitura={leitura} comFolhas={comImagens && !lado && !medindo && !soTexto} abrirDeNovo={() => abrirDeNovo()} />
      {/* Num lado a lado, a volta é a do lado: ver Lado.tsx. Os recados são da leitura inteira, e esperam ela voltar. */}
      {!lado && <Voltar leitura={leitura} />}
      {!lado && <Recados leitura={leitura} />}
      {resultado && <JanelaDeMedida resultado={resultado} aoFechar={() => setResultado(null)} />}
      <TelaDeImprimir leitura={leitura} senha={senha} />
      <TelaDeOrganizar aba={aba} leitura={leitura} senha={senha} />
      <JanelaDeInformacoes leitura={leitura} />
      <NadaSePerde leitura={leitura} naFrente={naFrente} aoContinuar={continuarNaCopia} aoFaltarPaginas={() => abrirDeNovo(true)} />
      {lado && <NoLado aba={aba} lado={lado} leitura={leitura} comImagens={recenciaDoLado >= 0 && recenciaDoLado < COM_IMAGENS} />}
    </QuadroDaLeitura>
  );
}
