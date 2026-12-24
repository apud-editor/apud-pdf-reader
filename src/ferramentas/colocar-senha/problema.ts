// A SENHA QUE NEM TODO LEITOR ENTENDE. O formato manda preparar a senha antes de usá-la (SASLprep: "ª" vira "a"), mas nem
// todo leitor prepara. Só passam as que ficam iguais: abrem em qualquer um. A oficina confere de novo, com a regra inteira.

/** Em bytes. Depois disso, o formato corta, e o que sobra não vale nada. */
const MAIOR = 127;

/** Como ela vai para o PDF: "é" num sinal só, e não "e" com o acento solto. */
export const comporSenha = (senha: string) => senha.normalize("NFC");

/** O que não se vê, os espaços diferentes e os emojis, que vieram depois da regra. */
const ESTRANHO = /[\p{C}\p{Zl}\p{Zp}\p{Emoji_Presentation}]|(?! )\p{Zs}/u;

/** A frase não repete nada da senha. */
export function problemaDaSenha(escrita: string): string | undefined {
  const senha = comporSenha(escrita);
  if (senha.normalize("NFKC") !== senha || ESTRANHO.test(senha)) return "Nem todo leitor aceita º, ª, emoji e sinais parecidos";
  return new TextEncoder().encode(senha).length > MAIOR ? "A senha é comprida demais" : undefined;
}
