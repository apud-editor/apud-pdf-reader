// A planilha aberta por dentro, para comparar com o que o PDF tem. Só para os testes.
import { abrirWord } from "../para-testes.ts";

type Casa = string | number | null | { data: string } | { hora: string };

const cru = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** Cada aba, com o que o Excel vai ter em cada casa: número é número, e data e hora são o que o formato diz. */
export function abrirExcel(bytes: Uint8Array): { nome: string; casas: Casa[][]; xml: string }[] {
  const partes = abrirWord(bytes);
  const texto = (n: string) => partes.get(n)!.toString("utf8");
  const estilos = texto("xl/styles.xml");
  const formatos = new Map([...estilos.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map((m) => [m[1]!, cru(m[2]!)]));
  const doEstilo = [.../<cellXfs[^>]*>(.*?)<\/cellXfs>/s.exec(estilos)![1]!.matchAll(/<xf numFmtId="(\d+)"/g)].map((m) => formatos.get(m[1]!) ?? "");
  return [...texto("xl/workbook.xml").matchAll(/<sheet name="([^"]*)" sheetId="(\d+)"/g)].map((m) => {
    const xml = texto(`xl/worksheets/sheet${m[2]}.xml`);
    const colunas = xml.match(/<col /g)!.length;
    const casas = [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/gs)].map((l) => {
      const linha: Casa[] = Array.from({ length: colunas }, () => null);
      for (const c of l[1]!.matchAll(/<c r="([A-Z]+)\d+"(?: s="(\d+)")?[^>]*?(?:\/>|>(.*?)<\/c>)/gs)) {
        const coluna = [...c[1]!].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1;
        const numero = /<v>(.*?)<\/v>/.exec(c[3] ?? "")?.[1];
        const escrito = /<t [^>]*>(.*?)<\/t>/s.exec(c[3] ?? "")?.[1];
        if (escrito !== undefined) linha[coluna] = cru(escrito);
        else if (numero !== undefined) linha[coluna] = comFormato(Number(numero), doEstilo[Number(c[2] ?? 0)]!);
      }
      return linha;
    });
    return { nome: cru(m[1]!), casas, xml };
  });
}

function comFormato(n: number, formato: string): Casa {
  const f = formato.replace(/"[^"]*"/g, "");
  if (/y/.test(f)) return { data: new Date(Math.round((n - 25569) * 86_400_000)).toISOString().slice(0, 10) };
  if (/h/.test(f)) return { hora: new Date(Math.round(n * 86_400_000)).toISOString().slice(11, 16) };
  return n;
}
