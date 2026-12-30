// O que o teste e as medidas chamam de dentro do Chrome.
import { wordEmFolhas, type Folhas } from "../index.ts";
import { Pacote } from "../pacote.ts";
import { palavrasDoWord, palavrasQueFaltam } from "../palavras.ts";

const base64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};
export type DaProva = Omit<Folhas, "recursos"> & { recursos: { nome: string; tipo: string; base64: string }[]; tempo: number };

/** O texto de cada pedaço de uma página, e onde cada linha ficou, em pontos do papel. */
export interface DaPagina {
  corpo: string;
  notas: string;
  cabeca: string;
  pe: string;
  fim: number;
}

/** Uma caixa de texto: o que há nela, e se tudo ficou lá dentro. */
export interface DaCaixa {
  texto: string;
  cabe: boolean;
}

declare global {
  interface Window {
    folhas(endereco: string, como?: { ateAPagina?: number; dicas?: boolean }): Promise<DaProva>;
    faltam(endereco: string, paginas: string[]): Promise<string[]>;
    paginas(endereco: string, como?: { ateAPagina?: number; dicas?: boolean }): Promise<DaPagina[]>;
    caixas(endereco: string): Promise<DaCaixa[]>;
    parar(endereco: string, depois: number): Promise<{ erro: string; levou: number }>;
  }
}
window.folhas = async (endereco, como) => {
  const bytes = new Uint8Array(await (await fetch(endereco)).arrayBuffer());
  const t = performance.now();
  const f = await wordEmFolhas(bytes, como);
  return { ...f, tempo: performance.now() - t, recursos: f.recursos.map((r) => ({ nome: r.nome, tipo: r.tipo, base64: base64(r.bytes) })) };
};
window.faltam = async (endereco, paginas) => palavrasQueFaltam(palavrasDoWord(new Pacote(new Uint8Array(await (await fetch(endereco)).arrayBuffer()))), paginas);

/** As páginas montadas pelo conversor, abertas numa moldura como na impressão, para se medir. */
async function medir<T>(endereco: string, como: Parameters<typeof window.paginas>[1], faz: (doc: Document) => T): Promise<T> {
  const f = await wordEmFolhas(new Uint8Array(await (await fetch(endereco)).arrayBuffer()), como);
  const enderecos = new Map(f.recursos.map((r) => [r.nome, URL.createObjectURL(new Blob([r.bytes], { type: r.tipo }))]));
  const moldura = document.createElement("iframe");
  moldura.style.cssText = "position:absolute;left:0;top:0;width:20000px;height:20000px";
  moldura.srcdoc = f.html.replace(/figuras\/\d+/g, (n) => enderecos.get(n)!);
  await new Promise((r) => {
    moldura.onload = r;
    document.body.append(moldura);
  });
  const doc = moldura.contentDocument!;
  await doc.fonts.ready;
  try {
    return faz(doc);
  } finally {
    moldura.remove();
    enderecos.forEach((e) => URL.revokeObjectURL(e));
  }
}
window.paginas = (endereco, como) => medir(endereco, como, (doc) => {
  const texto = (folha: Element, qual: string) => [...folha.querySelectorAll(qual)].map((e) => e.textContent).join("|");
  return [...doc.querySelectorAll(".folha")].map((folha) => {
    const topo = folha.getBoundingClientRect().top;
    const fins = [...folha.querySelectorAll(".coluna")].flatMap((c) => {
      const tudo = doc.createRange();
      tudo.selectNodeContents(c);
      return [...tudo.getClientRects()].map((q) => q.bottom - topo);
    });
    return { corpo: texto(folha, ".coluna"), notas: texto(folha, ".notas"), cabeca: texto(folha, ".cabeca"), pe: texto(folha, ".pe"), fim: Math.max(0, ...fins) / 10 };
  });
});
window.caixas = (endereco) => medir(endereco, undefined, (doc) => [...doc.querySelectorAll("[data-caixa]")].map((c) => {
  const [fora, tudo] = [c.getBoundingClientRect(), doc.createRange()];
  tudo.selectNodeContents(c);
  return { texto: c.textContent ?? "", cabe: [...tudo.getClientRects()].every((r) => r.top >= fora.top - 1 && r.bottom <= fora.bottom + 1 && r.left >= fora.left - 1 && r.right <= fora.right + 1) };
}));
window.parar = async (endereco, depois) => {
  const bytes = new Uint8Array(await (await fetch(endereco)).arrayBuffer());
  const parar = new AbortController();
  let quando = 0;
  setTimeout(() => {
    quando = performance.now();
    parar.abort();
  }, depois);
  const erro = await wordEmFolhas(bytes, { parar: parar.signal }).then(
    () => "",
    (e: Error) => e.name,
  );
  return { erro, levou: performance.now() - quando };
};
