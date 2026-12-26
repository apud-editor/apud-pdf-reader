// As linhas para assinar: um traço sozinho, com espaço em cima e um nome logo embaixo. Os outros traços soltos são enfeite.
import type { Traco } from "../ler/tipos.ts";
import { caixaDo, juntarTodas } from "../ler/tipos.ts";
import type { Colocado, PaginaEmBlocos, ReguaColocada, TextoColocado } from "./blocos.ts";
import type { Paragrafo } from "./documento.ts";
import { fazerLinha } from "./linhas.ts";
import { paragrafoVazio } from "./montar.ts";
import { textoDaLinha } from "./paragrafos.ts";

/** Numa linha de assinar, o traço fica um pouco abaixo da base das letras; o resto da linha vai para cima dele. */
const [ACIMA, ABAIXO] = [1.02, 0.15];

/** Quem assina embaixo deste traço: o que está escrito logo abaixo dele, no meio dele ou começando com ele. */
function temNome(t: Traco, nomes: TextoColocado, corpo: number): boolean {
  const linha = nomes.cru.linhas[0]!;
  const debaixo = linha.pedacos.filter((p) => (caixaDo(p).x1 + caixaDo(p).x2) / 2 > t.x1 - 12 && (caixaDo(p).x1 + caixaDo(p).x2) / 2 < t.x2 + 12);
  if (!debaixo.length) return false;
  const nome = juntarTodas(debaixo.map(caixaDo));
  const desce = linha.base - t.y1;
  if (desce < linha.tamanho * 0.6 || desce > linha.tamanho * 2.4 || nome.x2 - nome.x1 > (t.x2 - t.x1) * 1.6) return false;
  // Uma nota de rodapé também vem depois de um traço curto: começa com número ou sinal, em letra menor.
  if (!/^["“(]?\p{Lu}|^\(\p{L}/u.test(textoDaLinha(fazerLinha(debaixo)))) return false;
  const noMeio = Math.abs((nome.x1 + nome.x2) / 2 - (t.x1 + t.x2) / 2) < 8;
  return noMeio ? linha.tamanho >= corpo * 0.75 : Math.abs(nome.x1 - t.x1) < 4 && linha.tamanho >= corpo * 0.93;
}

/** Acha as linhas de assinar e as marca. As que estão lado a lado viram uma só, com vários traços. */
export function acharAssinaturas(paginas: PaginaEmBlocos[], corpo: number): void {
  for (const pg of paginas) {
    const cs = pg.colocados;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i]!;
      if (c.tipo !== "regua") continue;
      const juntas = [c];
      while (naMesmaAltura(c, cs[i + juntas.length])) juntas.push(cs[i + juntas.length] as ReguaColocada);
      const [antes, nomes] = [cs[i - 1], cs[i + juntas.length]];
      if (nomes?.tipo !== "texto" || nomes.lugar.indice !== c.lugar.indice) continue;
      const tracos = juntas.map((j) => j.regua).sort((a, b) => a.x1 - b.x1);
      // Um traço de lado a lado separa um assunto do outro; e um encostado no texto de cima é dele.
      if (tracos.some((t) => t.x2 - t.x1 > (c.lugar.x2 - c.lugar.x1) * 0.8 || !temNome(t, nomes, corpo))) continue;
      const y = c.regua.y1;
      if (antes && antes.lugar.indice === c.lugar.indice && y - antes.caixa.y2 < Math.max(corpo, nomes.caixa.y1 - y)) continue;
      c.assinar = tracos;
      c.caixa = { x1: tracos[0]!.x1, x2: tracos[tracos.length - 1]!.x2, y1: y - corpo * ACIMA, y2: y + corpo * ABAIXO };
      nomes.assina = true;
      cs.splice(i + 1, juntas.length - 1);
    }
  }
}

const naMesmaAltura = (a: ReguaColocada, b: Colocado | undefined) => b?.tipo === "regua" && Math.abs(b.regua.y1 - a.regua.y1) < 1.5 && b.lugar.indice === a.lugar.indice;

/** No Word, a linha de assinar é uma tabulação que vai riscando de onde o traço começa até onde ele acaba. */
export function linhaDeAssinar(tracos: Traco[], x1: number, pagina: number): Paragrafo {
  const paradas = tracos.flatMap((t) => [{ x: t.x1 - x1, pontilhada: false }, { x: t.x2 - x1, pontilhada: false, riscada: true }]).filter((p) => p.x > 1);
  return { ...paragrafoVazio(pagina), trechos: paradas.map(() => ({ tipo: "tab" as const })), alinhamento: "esquerda", entrelinha: ACIMA + ABAIXO, depois: 0, paradas };
}
