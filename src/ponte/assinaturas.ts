// AS ASSINATURAS DIGITAIS de um PDF: quem assinou, e a espera pelo que a pessoa assina no site do gov.br. Tudo se confere
// no computador da pessoa (src-tauri/caixas/oficina/src/verificar.rs); o leitor não manda nada a ninguém.
import { Channel } from "@tauri-apps/api/core";
import { assinadoDeProva, PASTA_DOS_ASSINADOS } from "./de-mentira.ts";
import { ponte, type ArquivoEscolhido } from "./index.ts";
import { chamar } from "./oficina.ts";

/** Os dois únicos endereços que o leitor abre por causa de uma assinatura, e só depois de um clique. */
export const SITE_QUE_ASSINA = "https://assinador.iti.br";
export const SITE_QUE_CONFERE = "https://validar.iti.gov.br";

/** O mesmo de src-tauri/caixas/oficina/src/verificar.rs. */
export interface Assinatura {
  /** Como se mostra: "Joana Prates". Vazio se não se sabe. */
  nome: string;
  /** A hora que a assinatura declara, em ISO. */
  quando: string | null;
  /** Quem garante o nome. Nulo: não deu para confirmar, e `porque` diz o motivo. */
  quem: "gov.br" | "icp-brasil" | null;
  porque: "desconhecido" | "autoridade" | "fora-do-prazo" | "tipo" | "nao-confere" | null;
  /** O que se vê pode não ser o que foi assinado. Nulo: não dá para saber. */
  mudou: boolean | null;
}

export interface Verificado {
  /** De que versão do arquivo é a resposta: a mesma `marca` da loja das anotações. */
  marca: string;
  /** Na ordem em que foram feitas. */
  assinaturas: Assinatura[];
}

/** Rejeita com ErroDaOficina. */
export type Verificar = (caminho: string, senha: string) => Promise<Verificado>;

export interface PdfAchado extends ArquivoEscolhido {
  /** Está na pasta do original, e não em Downloads. */
  juntoDoOriginal: boolean;
}

/** `e-ele`: o original, com uma assinatura a mais. `outro`: está assinado, e não é igual ao que a pessoa mandou. */
export type Veredito = "e-ele" | "sem-assinatura" | "outro";

export interface EsperaDoAssinado {
  /** Para o que a pessoa solta, escolhe ou abre com dois cliques. */
  conferir(caminho: string): Promise<Veredito>;
  parar(): void;
}

/** Olha Downloads e a pasta do original até `parar`. Quem diz as pastas é o programa. Rejeita com ErroDaOficina. */
export type EsperarAssinado = (caminho: string, senha: string, aoAchar: (achado: PdfAchado) => void) => Promise<EsperaDoAssinado>;

const verificarNoPrograma: Verificar = (caminho, senha) => chamar("verificar_assinaturas", { caminho, senha });

const esperarNoPrograma: EsperarAssinado = async (caminho, senha, aoAchar) => {
  const id = crypto.randomUUID();
  const canal = new Channel<PdfAchado>();
  let parou = false;
  canal.onmessage = (achado) => void (!parou && aoAchar(achado));
  await chamar("esperar_assinado", { id, caminho, senha, aoAchar: canal });
  return {
    conferir: (outro) => chamar("conferir_assinado", { id, caminho: outro }),
    parar() {
      parou = true;
      chamar("parar_espera", { id }).catch(console.error);
    },
  };
};

// ── No navegador, sem a oficina: os PDFs de prova, com o que ela diz de cada um ──

const verificarDeMentira: Verificar = async (caminho) => {
  const de = (await import("../../testes/contratos/assinaturas.json")).default as unknown as Record<string, Assinatura[]>;
  return { marca: "0", assinaturas: de[assinadoDeProva(caminho) ?? ""] ?? [] };
};

/** Quem espera pela horta recebe a horta assinada, pouco depois. */
const esperarDeMentira: EsperarAssinado = async (caminho, _senha, aoAchar) => {
  const caminhoDele = `${PASTA_DOS_ASSINADOS}govbr.pdf`;
  const relogio = setTimeout(() => {
    if (caminho.endsWith("/horta.pdf")) aoAchar({ caminho: caminhoDele, nome: "horta_assinado.pdf", juntoDoOriginal: false });
  }, 4000);
  return {
    conferir: async (outro) => (outro === caminhoDele ? "e-ele" : assinadoDeProva(outro) ? "outro" : "sem-assinatura"),
    parar: () => clearTimeout(relogio),
  };
};

export const verificar: Verificar = ponte.noPrograma ? verificarNoPrograma : verificarDeMentira;
export const esperarAssinado: EsperarAssinado = ponte.noPrograma ? esperarNoPrograma : esperarDeMentira;
