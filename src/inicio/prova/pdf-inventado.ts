// Um PDF pequeno, inventado na hora: uma capa e páginas com linhas de texto. Só para os testes e para o `npm run dev`.

export interface Inventado {
  titulo: string;
  paginas: number;
  /** A cor da figura da capa, de 0 a 1. */
  cor?: number[];
  /** A cor toma a capa toda. */
  cheia?: boolean;
  deitada?: boolean;
  /** Uma frase só para esta página: para a busca achar. */
  frase?: { pagina: number; texto: string };
}

const FRASES = [
  "Um texto comum, escrito para encher a página e dar trabalho a quem procura.",
  "As linhas se repetem de um jeito que ninguém confunde com um documento de verdade.",
  "De vez em quando aparece uma palavra rara, como jabuticaba ou marimbondo.",
  "O resto é conversa: chuva, café, janela aberta e uma cadeira na varanda.",
];
const escapa = (s: string) => s.replace(/[\\()]/g, "\\$&");

export function pdfInventado({ titulo, paginas, cor = [0.85, 0.85, 0.85], cheia, deitada, frase }: Inventado): ArrayBuffer {
  const [l, a] = deitada ? [842, 595] : [595, 842];
  const objetos = [
    "<</Type/Catalog/Pages 2 0 R>>",
    `<</Type/Pages/Count ${paginas}/Kids[${Array.from({ length: paginas }, (_, i) => `${5 + 2 * i} 0 R`).join(" ")}]>>`,
    "<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>",
  ];
  const figura = `${cor.map((c) => c.toFixed(2)).join(" ")} rg`;
  for (let n = 1; n <= paginas; n++) {
    const linhas = Array.from({ length: 24 }, (_, i) => (frase?.pagina === n && i === 3 ? frase.texto : FRASES[(n + i) % FRASES.length]!));
    const conteudo =
      n === 1
        ? [
            cheia ? `${figura} 0 0 ${l} ${a} re f` : `${figura} 64 ${a / 3} ${l! - 128} ${a / 3} re f`,
            "0.15 g",
            ...titulo.match(/.{1,16}(\s|$)|.{1,16}/g)!.map((t, i) => `BT /F2 54 Tf 60 ${a! - 100 - i * 62} Td (${escapa(t.trim())}) Tj ET`),
          ]
        : [`BT /F2 24 Tf 70 ${a! - 90} Td (${escapa(`${titulo}, ${n}`)}) Tj ET`, `BT /F1 14 Tf 22 TL 70 ${a! - 130} Td ${linhas.map((t) => `(${escapa(t)}) Tj T*`).join(" ")} ET`];
    const corpo = conteudo.join("\n");
    objetos.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${l} ${a}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + 2 * (n - 1)} 0 R>>`);
    objetos.push(`<</Length ${corpo.length}>>stream\n${corpo}\nendstream`);
  }
  let saida = "%PDF-1.7\n";
  const lugares: number[] = [];
  objetos.forEach((o, i) => {
    lugares.push(saida.length);
    saida += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const indice = lugares.map((x) => `${String(x).padStart(10, "0")} 00000 n \n`).join("");
  const fim = `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${indice}trailer<</Size ${objetos.length + 1}/Root 1 0 R>>\nstartxref\n${saida.length}\n%%EOF`;
  return Uint8Array.from(saida + fim, (c) => c.charCodeAt(0) & 0xff).buffer as ArrayBuffer;
}
