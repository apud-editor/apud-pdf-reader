// AS FRASES DE QUANDO A CÓPIA NÃO SE SALVA. A janela continua aberta: trocar o nome ou a pasta e tentar de novo é ali.
import { ErroDaOficina, type Motivo } from "../ponte/oficina.ts";
import { ErroAoSalvar } from "../ponte/salvar.ts";

const DE_NOVO = "A cópia não foi salva. Tente de novo.";
const CHEIO = "O disco está cheio. Libere espaço ou escolha uma pasta de outro disco em “Mudar…”.";
const NAO_DA = "Não dá para fazer uma cópia deste PDF com as suas mudanças. Copie o que você escreveu no painel Anotações.";
/** Os campos de um formulário não aparecem no painel: copiam-se da própria página. */
const semOPainel = (frase: string) => frase.replace(" no painel Anotações", "");

export const DA_OFICINA: Record<Motivo, string> = {
  "pede-senha": "O PDF não aceitou a senha. Feche a aba, abra o PDF outra vez e tente de novo.",
  "senha-errada": "O PDF não aceitou a senha. Feche a aba, abra o PDF outra vez e tente de novo.",
  estragado: `O PDF está estragado. ${NAO_DA}`,
  estrutura: NAO_DA,
  assinado: NAO_DA,
  protegido: NAO_DA,
  "grande-demais": `O PDF passa de 1 GB. ${NAO_DA}`,
  "so-leitura": "O Windows não deixa ler este PDF. Tente de novo.",
  trancado: "Outro programa está usando este PDF. Feche-o e tente de novo.",
  "mudou-no-disco": "Outro programa mudou este PDF. Feche a aba, abra o PDF outra vez e tente de novo.",
  sumiu: "Este PDF não está mais na pasta em que estava. Se está num pen drive, conecte e tente de novo.",
  "sem-espaco": CHEIO,
  demorou: "O PDF demorou demais. Tente de novo.",
  // Estes só acontecem ao imprimir, ao colocar ou tirar a senha, ao converter, ou são do programa.
  "ja-existe": DE_NOVO,
  "nao-vira-pdf-a": DE_NOVO,
  "folha-enorme": DE_NOVO,
  "sem-senha": DE_NOVO,
  "senha-nao-serve": DE_NOVO,
  "nao-deixa-imprimir": DE_NOVO,
  cancelou: DE_NOVO,
  "impressora-sumiu": DE_NOVO,
  "sem-servico": DE_NOVO,
  "impressora-mudou": DE_NOVO,
  "impressora-falhou": DE_NOVO,
  caiu: DE_NOVO,
  "pedido-errado": DE_NOVO,
  outro: DE_NOVO,
};

const AO_SALVAR: Record<ErroAoSalvar["motivo"], string> = {
  "nome-proibido": "O Windows não aceita este nome. Escolha outro.",
  "caminho-longo": "O nome e a pasta, juntos, são compridos demais para o Windows. Encurte o nome.",
  "so-leitura": "Esta pasta não deixa gravar. Escolha outra em “Mudar…”.",
  sumiu: "Esta pasta não existe mais. Escolha outra em “Mudar…”.",
  "sem-espaco": CHEIO,
  trancado: "Outro programa está usando a pasta. Tente de novo.",
  "tipo-errado": DE_NOVO,
  // Só acontece ao abrir.
  "sem-programa": DE_NOVO,
  outro: DE_NOVO,
};

/** `soCampos`: a pessoa só preencheu um formulário, e não anotou nada. */
export function porqueNaoSalvou(erro: unknown, soCampos = false): { texto: string; /** O problema é o nome. */ noNome: boolean } {
  if (erro instanceof ErroAoSalvar) return { texto: AO_SALVAR[erro.motivo], noNome: erro.motivo === "nome-proibido" || erro.motivo === "caminho-longo" };
  const texto = erro instanceof ErroDaOficina ? DA_OFICINA[erro.motivo] : DE_NOVO;
  return { texto: soCampos ? semOPainel(texto) : texto, noNome: false };
}
