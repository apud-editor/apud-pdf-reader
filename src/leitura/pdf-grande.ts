// Um PDF comprido, inventado na hora, para os testes e para o medidor. Não vai no programa.

export interface Tamanho {
  paginas: number;
  /** A cada quantas páginas vem uma deitada. 0: nenhuma. */
  deitadaACada?: number;
}

const FRASES = [
  "A água sobe devagar pela terra seca e some antes do meio-dia.",
  "Quem planta em vaso aprende a olhar a luz da janela.",
  "O vento da tarde leva o calor e balança os galhos novos.",
  "Depois da chuva, a varanda cheira a terra e a folha molhada.",
  "As raízes procuram espaço e, quando não acham, dão voltas no vaso.",
  "Um regador pequeno basta para começar.",
];

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const escapa = (s: string) => s.replace(/[\\()]/g, "\\$&");

export function pdfGrande({ paginas, deitadaACada = 25 }: Tamanho): ArrayBuffer {
  const objetos: string[] = [];
  const poe = (corpo: string) => objetos.push(corpo);
  poe("<</Type/Catalog/Pages 2 0 R>>");
  poe(`<</Type/Pages/Count ${paginas}/Kids[${Array.from({ length: paginas }, (_, i) => `${5 + 2 * i} 0 R`).join(" ")}]>>`);
  poe("<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>");
  poe("<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>");
  for (let n = 1; n <= paginas; n++) {
    const deitada = deitadaACada > 0 && n % deitadaACada === 0;
    const [l, a] = deitada ? [842, 595] : [595, 842];
    const linhas = Array.from({ length: Math.floor((a - 190) / 18) }, (_, i) => FRASES[(n * 7 + i * 5) % FRASES.length]!);
    const conteudo = [
      `BT /F2 22 Tf 72 ${a - 90} Td (${escapa(`Página ${n}`)}) Tj ET`,
      `BT /F1 12 Tf 18 TL 72 ${a - 130} Td ${linhas.map((t) => `(${escapa(t)}) Tj T*`).join(" ")} ET`,
      // Um gráfico de barras, para haver desenho e não só letra.
      ...Array.from({ length: 8 }, (_, i) => `${(0.3 + ((n + i) % 7) / 12).toFixed(2)} 0.6 ${(0.4 + (i % 5) / 10).toFixed(2)} rg ${l - 130 + i * 9} ${a - 100} 7 ${12 + ((n * 13 + i * 29) % 40)} re f`),
    ].join("\n");
    poe(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${l} ${a}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + 2 * (n - 1)} 0 R>>`);
    poe(`<</Length ${conteudo.length}>>stream\n${conteudo}\nendstream`);
  }
  const partes = ["%PDF-1.7\n"];
  const lugares: number[] = [];
  let tamanho = partes[0]!.length;
  for (const [i, corpo] of objetos.entries()) {
    lugares.push(tamanho);
    const objeto = `${i + 1} 0 obj\n${corpo}\nendobj\n`;
    partes.push(objeto);
    tamanho += objeto.length;
  }
  partes.push(
    `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`,
    ...lugares.map((l) => `${String(l).padStart(10, "0")} 00000 n \n`),
    `trailer<</Size ${objetos.length + 1}/Root 1 0 R>>\nstartxref\n${tamanho}\n%%EOF`,
  );
  return latin1(partes.join("")).buffer as ArrayBuffer;
}
