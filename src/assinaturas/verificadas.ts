// A RESPOSTA DA OFICINA sobre as assinaturas de cada PDF aberto. Pede-se depois de o PDF aparecer, sem ninguém esperar por
// ela, e de novo quando o arquivo muda: porque o leitor gravou nele ou porque outro programa o trocou.
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import type { Leitura } from "../encaixes/index.ts";
import { chaveDoCaminho } from "../leitura/onde-parou.ts";
import { foiRemontado } from "../nada-se-perde/remontado.ts";
import { criarLoja, type Loja } from "../pecas/loja.ts";
import { verificar as aDoPrograma, type Assinatura, type Verificar } from "../ponte/assinaturas.ts";
import { dadosDoArquivo as osDoDisco, type DadosDoArquivo, type PedirDados } from "../ponte/informacoes.ts";
import { dizer, type Situacao } from "./dizer.ts";

const lojas = new WeakMap<Leitura, Loja<Situacao | null>>();

/** Nulo enquanto não há resposta, e num PDF sem assinatura. */
export function situacaoDe(leitura: Leitura): Loja<Situacao | null> {
  const loja = lojas.get(leitura) ?? criarLoja<Situacao | null>(null);
  lojas.set(leitura, loja);
  return loja;
}

/** Fica de olho num PDF aberto. Devolve como parar. */
export function vigiarAsAssinaturas(leitura: Leitura, verificar: Verificar = aDoPrograma, dadosDoArquivo: PedirDados = osDoDisco): () => void {
  const { anotacoes: loja, pdf, caminho } = leitura;
  // O PDF que o leitor remontou não é o que foi assinado: a conta nunca fecharia.
  if (!(loja instanceof LojaDaAba) || foiRemontado(pdf)) return () => {};
  const situacao = situacaoDe(leitura);
  let parou = false;
  /** A versão que está na tela, e o que se disse dela. */
  let naTela: { marca: string; assinaturas: Assinatura[] } | null = null;
  let pedida: string | null = null;
  let arquivo: DadosDoArquivo | null = null;
  let vez = 0;

  const ver = async () => {
    const minha = ++vez;
    const vale = () => !parou && minha === vez;
    try {
      const antes = await dadosDoArquivo(caminho);
      const noDisco = await verificar(caminho, loja.senha ?? "");
      if (!vale()) return;
      arquivo = antes;
      if (noDisco.marca === loja.marca()) naTela = noDisco;
      const daTela = naTela?.marca === loja.marca() ? dizer(naTela!.assinaturas) : null;
      const doDisco = dizer(noDisco.assinaturas);
      // Se outro programa trocou o arquivo depois que ele se abriu, só está tudo certo quando as duas versões estão.
      const tudoCerto = !!daTela && !daTela.valeConferir && !!doDisco && !doDisco.valeConferir;
      situacao.mudar(() => (tudoCerto || doDisco?.valeConferir ? doDisco : daTela?.valeConferir ? daTela : null));
    } catch (erro) {
      // O que se disse da versão que está na tela continua certo.
      if (vale() && naTela?.marca !== loja.marca()) situacao.mudar(() => null);
      console.warn("assinaturas:", erro);
    }
  };
  const aoMudarALoja = () => {
    const marca = loja.marca();
    if (!loja.assinado() || !marca || marca === pedida) return;
    pedida = marca;
    void ver();
  };
  const aoVoltar = async () => {
    if (!arquivo) return;
    const agora = await dadosDoArquivo(caminho).catch(() => null);
    if (!parou && agora && (agora.bytes !== arquivo?.bytes || agora.mudado !== arquivo.mudado)) void ver();
  };
  const voltou = () => void aoVoltar();
  const deixar = loja.ouvir(aoMudarALoja);
  window.addEventListener("focus", voltou);
  aoMudarALoja();
  return () => {
    parou = true;
    deixar();
    window.removeEventListener("focus", voltou);
  };
}

/** O PDF que se vai abrir já mostra quem o assinou: é o que a pessoa acabou de fazer no site do gov.br. */
let aMostrar: string | null = null;
export const mostrarAoAbrir = (caminho: string) => void (aMostrar = chaveDoCaminho(caminho));
export function eParaMostrar(caminho: string): boolean {
  if (aMostrar !== chaveDoCaminho(caminho)) return false;
  aMostrar = null;
  return true;
}
