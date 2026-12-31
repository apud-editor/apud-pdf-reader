// AS FRASES DO QUE NÃO DEU CERTO, em palavras simples.
import { ErroAoAbrir, ErroDaPagina } from "../../contratos/pdf.ts";
import type { TipoDeArquivo } from "../../ponte/escolher.ts";
import { ErroDeFoto } from "./foto.ts";
import { ErroDaOficina, type Motivo } from "../../ponte/oficina.ts";
import { ErroAoSalvar } from "../../ponte/salvar.ts";
import { ErroDaFerramenta, type Problema } from "./tipos.ts";
import { ErroDoWord } from "./word.ts";

/** Embaixo do arquivo, na lista. */
const NO_CARTAO: Record<Problema, string> = {
  "pede-senha": "Tem senha",
  "senha-errada": "Senha errada",
  estragado: "Está estragado",
  sumiu: "Não está mais na pasta",
  "nao-serve": "Não é um PDF",
  heic: "HEIC, do iPhone: não entra",
  "sem-word": "Para converter um arquivo .doc antigo, é preciso ter o Word neste computador.",
  outro: "Não abriu",
};

/** O que muda quando o arquivo não é um PDF. */
const DE_OUTRO_TIPO: Partial<Record<TipoDeArquivo, Partial<Record<Problema, string>>>> = {
  imagem: { estragado: "Está estragada" },
  word: { "nao-serve": "Não é um arquivo do Word", "pede-senha": "Este arquivo do Word tem senha. Tire a senha no Word e tente de novo." },
};

export const noCartao = (problema: Problema, tipo: TipoDeArquivo) => DE_OUTRO_TIPO[tipo]?.[problema] ?? NO_CARTAO[problema];

const GERAL = "Nada foi salvo, e o original continua como estava.";

function aoSalvar(motivo: ErroAoSalvar["motivo"], nome: string, pasta: string): string {
  switch (motivo) {
    case "so-leitura":
      return `A pasta ${pasta} não deixa gravar. Escolha outra em “Mudar…”.`;
    case "sumiu":
      return `A pasta ${pasta} não existe mais. Escolha outra em “Mudar…”.`;
    case "sem-espaco":
      return "O disco está cheio. Libere espaço e tente de novo.";
    case "nome-proibido":
      return `O Windows não aceita o nome ${nome}. Troque em “Mudar…”.`;
    case "caminho-longo":
      return "O nome e a pasta, juntos, são compridos demais para o Windows. Troque em “Mudar…”.";
    case "trancado":
      return "Outro programa está usando a pasta. Tente de novo.";
    default:
      return GERAL;
  }
}

const DA_OFICINA: Partial<Record<Motivo, string>> = {
  "pede-senha": "O PDF tem senha.",
  "senha-errada": "A senha do PDF está errada.",
  estragado: "O PDF está estragado.",
  estrutura: "O PDF está montado de um jeito que não dá para mudar.",
  assinado: "O PDF tem uma assinatura digital, que se perderia.",
  protegido: "Quem fez o PDF não deixa mudar nada nele.",
  "grande-demais": "O PDF é grande demais.",
  "folha-enorme": "O PDF tem uma folha com mais de 5 metros, e o PDF/A não aceita.",
  "sem-senha": "O PDF não tem senha.",
  "senha-nao-serve": "A senha tem um sinal que nem todo leitor aceita.",
  sumiu: "O PDF não está mais na pasta.",
  "sem-espaco": "O disco está cheio. Libere espaço e tente de novo.",
};

/** Vazia quando não há nada de útil a dizer. */
export const fraseDaOficina = (motivo: Motivo): string | undefined => DA_OFICINA[motivo];

/** `pasta`: já escrita como a pessoa vê, "Documentos › Casa". */
export function fraseDe(erro: unknown, pasta: string): string {
  if (erro instanceof ErroDaFerramenta) return erro.frase;
  if (erro instanceof ErroAoSalvar) return aoSalvar(erro.motivo, erro.nome, pasta);
  if (erro === "sumiu") return DA_OFICINA.sumiu!;
  if (erro instanceof ErroDaPagina) return `A página ${erro.numero} está estragada.`;
  if (erro instanceof ErroDaOficina) return DA_OFICINA[erro.motivo] ?? GERAL;
  if (erro instanceof ErroAoAbrir && erro.motivo !== "outro") return DA_OFICINA[erro.motivo] ?? GERAL;
  return GERAL;
}

/** Trocar o nome ou a pasta resolve: "Mudar…" continua valendo na tela do erro. */
export const mudarResolve = (erro: unknown) =>
  erro instanceof ErroAoSalvar && ["so-leitura", "sumiu", "sem-espaco", "nome-proibido", "caminho-longo"].includes(erro.motivo);

/** Escolher de outro jeito resolve: "Tentar de novo" volta para as escolhas. */
export function escolhaResolve(erro: unknown) {
  if (erro instanceof ErroDaFerramenta) return erro.escolhaResolve;
  // Repetir daria no mesmo.
  return erro instanceof ErroDaOficina && ["nao-vira-pdf-a", "folha-enorme"].includes(erro.motivo) ? "outro-arquivo" : undefined;
}

/** O que `lerArquivo` e o motor rejeitam, na palavra do cartão. */
export function problemaDe(erro: unknown): Problema {
  if (erro instanceof ErroAoAbrir) return erro.motivo;
  if (erro instanceof ErroDeFoto || erro instanceof ErroDoWord) return erro.problema;
  if (erro === "sumiu") return "sumiu";
  if (erro === "nao-e-pdf" || erro === "nao-e-word") return "nao-serve";
  // O navegador não conseguiu ler a imagem.
  if (erro instanceof DOMException) return "estragado";
  return "outro";
}
