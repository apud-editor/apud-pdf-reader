// SALVAR O QUE ESTÁ NA MESA: sempre num arquivo novo, onde a pessoa escolher. O original não muda.
import { abrirPdf } from "../../moldura/abas.ts";
import { avisar, tirarAviso } from "../../pecas/Aviso.tsx";
import { ponte } from "../../ponte/index.ts";
import { abrirMontador } from "../../ponte/montar.ts";
import { pastaDe, salvador as doPrograma, semFinal, type Salvador } from "../../ponte/salvar.ts";
import { fraseDe } from "../molde/motivos.ts";
import { dizerPaginas } from "../molde/paginas.ts";
import { aConferir } from "../montagem.ts";
import { montagemDe, type Mesa } from "./mesa.ts";

const AVISO = "organizar";
/** Mais curto que isto, não vale dizer que está salvando. */
const DEMORA = 600;

/**
 * `escolhidas`: só as páginas escolhidas, num PDF à parte; a mesa fica como está. `aoSalvar` vem antes do aviso de que
 * está pronto: quem sai da tela por ali leva o aviso para onde chega.
 */
export async function salvarCopia(mesa: Mesa, quais: "todas" | "escolhidas", aoSalvar?: () => void, { salvador, montar }: { salvador: Salvador; montar: typeof abrirMontador } = { salvador: doPrograma, montar: abrirMontador }): Promise<void> {
  const { fontes, folhas, escolhidas, salvando } = mesa.estado;
  const vao = quais === "todas" ? folhas : folhas.filter((f) => escolhidas.has(f.id));
  if (salvando || !vao.length) return;
  mesa.salvando(true);
  const parar = new AbortController();
  let relogio: ReturnType<typeof setTimeout> | undefined;
  let pasta = pastaDe(fontes[0]!.caminho);
  try {
    const nome = `${semFinal(fontes[0]!.nome)} (${quais === "todas" ? "organizado" : "separado"}).pdf`;
    const [livre = nome] = await salvador.prever(pasta, [nome]).catch(() => [nome]);
    const escolhido = await salvador.escolherNome(pasta, livre);
    if (!escolhido) return;
    pasta = escolhido.pasta;
    relogio = setTimeout(() => avisar({ id: AVISO, texto: "Salvando a cópia…", acoes: [{ nome: "Cancelar", aoClicar: () => parar.abort() }] }), DEMORA);
    const montador = montar(parar.signal);
    const { pdf, avisos } = await montador.montar(montagemDe(fontes, vao, quais === "todas")).finally(() => montador.fechar());
    const [salvo] = await salvador.salvar(pasta, [{ nome: escolhido.nome, bytes: pdf }], parar.signal);
    if (quais === "todas") mesa.salvou(folhas);
    clearTimeout(relogio);
    aoSalvar?.();
    const { caminho, nome: ficou } = salvo!;
    const mostrar = () => void ponte.mostrarNaPasta(caminho).catch(() => avisar({ texto: `Não encontrei ${ficou}` }));
    const diferente = aConferir(avisos).map(({ texto, paginas }) => ` ${texto}${paginas ? `: ${dizerPaginas(paginas)}` : ""}.`);
    avisar({
      id: AVISO,
      texto: diferente.length ? `${ficou} está pronto.${diferente.join("")}` : `${ficou} está pronto`,
      // O que falta conferir espera a pessoa.
      passa: !diferente.length,
      acoes: [
        { nome: "Abrir", aoClicar: () => abrirPdf(caminho, ficou) },
        { nome: "Mostrar na pasta", icone: "pasta", aoClicar: mostrar },
      ],
    });
  } catch (erro) {
    clearTimeout(relogio);
    tirarAviso(AVISO);
    if (parar.signal.aborted) return;
    console.error("organizar:", erro);
    const escrita = await salvador.escreverPasta(pasta).catch(() => pasta);
    // Aqui não há o botão "Mudar…" do molde: a janela de salvar já é o lugar de trocar.
    const frase = fraseDe(erro, escrita).replace(/ [^.]*“Mudar…”\./, "");
    avisar({ id: AVISO, naoGravou: true, texto: `Não deu para salvar. ${frase}` });
  } finally {
    clearTimeout(relogio);
    mesa.salvando(false);
  }
}
