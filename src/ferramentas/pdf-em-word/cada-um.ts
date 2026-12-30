// O QUE O PDF EM WORD E O PDF EM EXCEL FAZEM IGUAL: um arquivo de cada vez, com um leitor só para as páginas escaneadas de
// todos, e as frases do que deu errado.
import type { PedidoDeWord, ValeConferir } from "../../contratos/conversor.ts";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import type { Idioma, LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { lerImagens } from "../../reconhecer/ler-imagens.ts";
import { ErroDaFerramenta, semFinal, type Conferir, type Feito, type Trabalho } from "../index.ts";

/** O que elas usam do programa. Os testes dão as versões de mentira. */
export interface Leitores {
  motor: MotorDeTela;
  criarLeitor(): Promise<LeitorDePaginas>;
}

export interface DeUm {
  pedido: PedidoDeWord & Required<Pick<PedidoDeWord, "reconhecido">>;
  /** As que se perderam estão em branco no PDF remontado: o conversor não tem como saber. */
  perdidas: ValeConferir[];
  /** Só quando são vários. */
  nome?: string;
}

export async function converterCadaUm({ arquivos, andar, parar }: Pick<Trabalho<unknown>, "arquivos" | "andar" | "parar">, { motor, criarLeitor }: Leitores, idioma: Idioma, converter: (um: DeUm) => Promise<{ arquivo: Blob; conferir: Conferir[] }>): Promise<Feito> {
  const prontos: Blob[] = [];
  const conferir: Conferir[] = [];
  let feitas = 0;
  // Um leitor para o trabalho todo, e só se aparecer uma página para ler.
  let leitor: Promise<LeitorDePaginas> | null = null;
  andar(0);
  try {
    for (const arquivo of arquivos) {
      parar.throwIfAborted();
      const pdf = await arquivo.ler();
      const paginas = [...arquivo.paginas];
      const imagens = lerImagens({
        abrir: () => motor.abrir(pdf, arquivo.senha),
        leitor: () => (leitor ??= criarLeitor()),
        idioma,
        imagens: () => arquivo.imagens?.filter((n) => paginas.includes(n)) ?? [],
        parar,
      });
      try {
        const feito = await converter({
          pedido: { pdf, senha: arquivo.senha, paginas, reconhecido: imagens.ler, aoAndar: (prontas) => andar(feitas + prontas), parar },
          perdidas: arquivo.perdidas.filter((n) => paginas.includes(n)).map((pagina) => ({ pagina, motivo: "pagina-nao-abriu" })),
          ...(arquivos.length > 1 && { nome: semFinal(arquivo.nome) }),
        });
        prontos.push(feito.arquivo);
        conferir.push(...feito.conferir);
      } catch (erro) {
        parar.throwIfAborted();
        throw comFrase(erro);
      } finally {
        await imagens.fechar();
      }
      feitas += paginas.length;
    }
    return { arquivos: prontos, conferir };
  } finally {
    // Se nem abriu, as páginas já foram como imagem.
    await (await (leitor as Promise<LeitorDePaginas> | null)?.catch(() => null))?.fechar();
  }
}

/** O arquivo abriu quando entrou na lista. Se agora não abre, alguém o mudou enquanto isso. */
function comFrase(erro: unknown): unknown {
  const nome = erro instanceof Error ? erro.name : "";
  if (nome === "PasswordException") return new ErroDaFerramenta("O PDF tem senha.");
  if (nome === "InvalidPDFException") return new ErroDaFerramenta("O PDF está estragado.");
  return erro;
}
