// O QUE ESTÁ ESCRITO NUM FORMULÁRIO. O PDF guarda o valor de um campo e, à parte, um desenho dele. Um programa pode mudar o
// valor e esquecer o desenho, e cada leitor mostra um dos dois. Quem compara só pelo desenho diria que os dois são iguais:
// quando o valor não está no desenho, os dois contam.
import type { CampoGuardado } from "../conversor/ler/index.ts";
import type { Caixa, Pedaco } from "../conversor/ler/tipos.ts";

const semEspaco = (t: string) => t.normalize("NFKC").replace(/\s+/g, "");
const ha = (lista: readonly string[], texto: string) => lista.some((x) => semEspaco(x) === semEspaco(texto));
const emPalavras = (t: string) => ` ${t.normalize("NFKC").split(/\s+/).filter(Boolean).join(" ")} `;

export function comOsCampos(textos: readonly Pedaco[], campos: readonly CampoGuardado[]): Pedaco[] {
  let saida = [...textos];
  for (const { caixa, valores, opcoes } of campos) {
    let nele = saida.filter((p) => !p.invisivel && dentro(p, caixa));
    // Uma lista desenhada com tudo o que se pode escolher, ou só com o escolhido: escrito está o escolhido, e no mesmo lugar.
    const daLista = nele.filter((p) => ha(opcoes, p.texto));
    if (daLista.length && (opcoes.every((o) => ha(daLista.map((p) => p.texto), o)) || daLista.every((p) => ha(valores, p.texto)))) {
      saida = saida.filter((p) => !daLista.includes(p));
      nele = nele.filter((p) => !daLista.includes(p));
    }
    const desenho = nele.map((p) => p.texto).join(" ");
    const faltam = valores.filter((v) => !emPalavras(desenho).includes(emPalavras(v)) && semEspaco(desenho) !== semEspaco(v));
    if (faltam.length) saida.push(escrito(faltam.join(" "), caixa, nele.at(-1)));
  }
  return saida;
}

const dentro = (p: Pedaco, c: Caixa) => p.xs[0]! >= c.x1 - 1 && p.xs[0]! <= c.x2 && p.base >= c.y1 && p.base <= c.y2 + 1;

/** O valor como se estivesse escrito no campo, depois do que já se vê nele. */
function escrito(texto: string, caixa: Caixa, vizinho: Pedaco | undefined): Pedaco {
  const tamanho = vizinho?.tamanho ?? Math.min(11, Math.max(4, (caixa.y2 - caixa.y1) * 0.7));
  const limpo = texto.replace(/\s+/g, " ").trim();
  const x = Math.min(caixa.x2 - 1, vizinho ? vizinho.xs.at(-1)! + tamanho * 0.3 : caixa.x1 + 1);
  const passo = Math.min(tamanho * 0.5, (caixa.x2 - x) / limpo.length);
  return {
    texto: limpo,
    xs: Array.from({ length: limpo.length + 1 }, (_, i) => x + i * passo),
    base: vizinho?.base ?? (caixa.y1 + caixa.y2) / 2 + tamanho * 0.35,
    tamanho,
    letra: vizinho?.letra ?? { nome: "", negrito: false, italico: false, serifa: false, mono: false },
    cor: "000000",
    marca: null,
    op: Number.MAX_SAFE_INTEGER,
  };
}
