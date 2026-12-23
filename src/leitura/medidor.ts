// O MEDIDOR: abre um PDF, mede, e devolve um texto para copiar. As medidas do computador do Claude só servem para
// comparar; as que valem são as do Windows do Francisco.
//
//   const { texto } = await medir({ nome, dados, lugar });   // `lugar`: um elemento visível, do tamanho da janela
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { LojaNaMemoria } from "../anotacoes/loja-na-memoria.ts";
import type { MotorDeTela } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { Folhas } from "./Folhas.tsx";
import { mesaDe } from "./mesa.ts";

export interface ParaMedir {
  motor: MotorDeTela;
  nome: string;
  dados: ArrayBuffer;
  senha?: string;
  /** Onde pôr as folhas enquanto mede. Precisa estar à vista. */
  lugar: HTMLElement;
  /** Quantas vezes rolar o PDF inteiro. */
  voltas?: number;
  /** Páginas por segundo ao rolar. */
  ritmo?: number;
  aoAndar?: (oque: string) => void;
  parar?: AbortSignal;
}

export interface Volta {
  segundos: number;
  quadros: number;
  /** Milésimos entre um quadro e o outro. A 60 por segundo, 17. */
  quadroDoMeio: number;
  quadro95: number;
  /** Quadros que demoraram mais de 50 milésimos: é quando se sente um tranco. */
  trancos: number;
  /** O maior tempo que uma folha ficou em branco à vista, rolando. */
  emBranco: number;
  /** Megabytes, ao fim da volta. */
  memoria: number | null;
  imagens: number;
}

export interface Medicao {
  texto: string;
  paginas: number;
  abrir: number;
  primeira: number;
  /** `medidas`: quantas páginas entraram na conta. */
  porPagina: { meio: number; p95: number; pior: number; qual: number; medidas: number };
  voltas: Volta[];
}

const MEGA = 2 ** 20;
const AMOSTRA = 100;
/** Os números das páginas que se medem: todas, ou `AMOSTRA` delas, da primeira à última. */
export const amostra = (paginas: number) =>
  Array.from({ length: Math.min(paginas, AMOSTRA) }, (_, i) => (paginas <= AMOSTRA ? i + 1 : 1 + Math.round((i * (paginas - 1)) / (AMOSTRA - 1))));
const quadro = () => new Promise<number>((r) => requestAnimationFrame(r));
const parte = (lista: readonly number[], p: number) => [...lista].sort((a, b) => a - b)[Math.min(lista.length - 1, Math.floor(lista.length * p))] ?? 0;
/**
 * Só o que o JavaScript usa, e o navegador arredonda. A memória inteira do programa se vê no Gerenciador de Tarefas.
 */
const memoria = () => {
  const m = (performance as { memory?: { usedJSHeapSize: number } }).memory;
  return m ? m.usedJSHeapSize / MEGA : null;
};

export async function medir({ motor, nome, dados, senha, lugar, voltas = 2, ritmo = 20, aoAndar, parar }: ParaMedir): Promise<Medicao> {
  aoAndar?.("Abrindo");
  let t = performance.now();
  const pdf = await motor.abrir(dados, senha);
  const abrir = performance.now() - t;
  const leitura: Leitura = { caminho: nome, nome, pdf, anotacoes: new LojaNaMemoria(), escaneado: false };
  const raiz = createRoot(lugar);
  try {
    t = performance.now();
    raiz.render(createElement(Folhas, { leitura }));
    const mesa = mesaDe(pdf);
    while (!mesa.folha(1)?.inteira && !mesa.vista().falhas.includes(1)) {
      parar?.throwIfAborted();
      await quadro();
    }
    const primeira = performance.now() - t;

    // Cada página sozinha, na nitidez de uma tela boa, como em documentos/consulta/motor.md. Num PDF comprido, uma
    // amostra espalhada por ele.
    const quais = amostra(pdf.paginas);
    const tempos: number[] = [];
    for (const [i, n] of quais.entries()) {
      parar?.throwIfAborted();
      if (i % 10 === 0) aoAndar?.(`Desenhando a página ${n} de ${pdf.paginas}`);
      const tela = document.createElement("canvas");
      t = performance.now();
      await pdf.desenhar(n, tela, 2, parar).catch(() => {});
      tempos.push(performance.now() - t);
      tela.width = tela.height = 0;
    }
    const pior = Math.max(...tempos);

    const feitas: Volta[] = [];
    const janela = lugar.querySelector<HTMLElement>("[role=region]")!;
    for (let v = 1; v <= voltas; v++) {
      aoAndar?.(`Rolando: volta ${v} de ${voltas}`);
      feitas.push(await rolar(janela, mesa, pdf.paginas / ritmo, parar));
    }
    const medicao = { paginas: pdf.paginas, abrir, primeira, porPagina: { meio: parte(tempos, 0.5), p95: parte(tempos, 0.95), pior, qual: quais[tempos.indexOf(pior)]!, medidas: quais.length }, voltas: feitas };
    return { ...medicao, texto: escrever(nome, dados.byteLength, medicao) };
  } finally {
    raiz.unmount();
    await pdf.fechar();
  }
}

async function rolar(janela: HTMLElement, mesa: ReturnType<typeof mesaDe>, segundos: number, parar?: AbortSignal): Promise<Volta> {
  janela.scrollTop = 0;
  await quadro();
  const intervalos: number[] = [];
  const brancas = new Map<number, number>();
  let emBranco = 0;
  const comeco = performance.now();
  let antes = comeco;
  for (;;) {
    parar?.throwIfAborted();
    const agora = await quadro();
    intervalos.push(agora - antes);
    antes = agora;
    const parteFeita = Math.min(1, (agora - comeco) / 1000 / segundos);
    janela.scrollTop = parteFeita * (janela.scrollHeight - janela.clientHeight);

    const { top, bottom } = janela.getBoundingClientRect();
    const agoraEmBranco = new Set<number>();
    for (const f of janela.querySelectorAll<HTMLElement>("[data-folha]")) {
      const r = f.getBoundingClientRect();
      const numero = Number(f.dataset.folha);
      if (r.bottom <= top || r.top >= bottom || mesa.folha(numero)?.inteira || mesa.vista().falhas.includes(numero)) continue;
      agoraEmBranco.add(numero);
      if (!brancas.has(numero)) brancas.set(numero, agora);
      emBranco = Math.max(emBranco, agora - brancas.get(numero)!);
    }
    for (const n of brancas.keys()) if (!agoraEmBranco.has(n)) brancas.delete(n);
    // Só acaba quando a última folha à vista está desenhada.
    if (parteFeita === 1 && !agoraEmBranco.size) break;
  }
  await new Promise((r) => setTimeout(r, 500));
  return {
    segundos: (antes - comeco) / 1000,
    quadros: intervalos.length,
    quadroDoMeio: parte(intervalos, 0.5),
    quadro95: parte(intervalos, 0.95),
    trancos: intervalos.filter((i) => i > 50).length,
    emBranco,
    memoria: memoria(),
    imagens: mesa.memoria() / MEGA,
  };
}

function escrever(nome: string, bytes: number, m: Omit<Medicao, "texto">): string {
  const ms = (v: number) => `${Math.round(v)} ms`;
  const mb = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
  return [
    `${nome}: ${m.paginas} ${m.paginas === 1 ? "página" : "páginas"}, ${mb(bytes / MEGA)}`,
    `Abrir: ${ms(m.abrir)}`,
    `Primeira página na tela: ${ms(m.primeira)}`,
    `Cada página (em 2x${m.porPagina.medidas < m.paginas ? `, amostra de ${m.porPagina.medidas}` : ""}): meio ${ms(m.porPagina.meio)}, 95% até ${ms(m.porPagina.p95)}, a pior ${ms(m.porPagina.pior)} (p. ${m.porPagina.qual})`,
    ...m.voltas.map(
      (v, i) =>
        `Rolar, volta ${i + 1}: ${v.segundos.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s, quadro do meio ${ms(v.quadroDoMeio)}, 95% até ${ms(v.quadro95)}, ${v.trancos} ${v.trancos === 1 ? "tranco" : "trancos"}, folha em branco por no máximo ${ms(v.emBranco)}, memória do JavaScript ${v.memoria === null ? "não medida" : mb(v.memoria)}, imagens guardadas ${mb(v.imagens)}`,
    ),
    `Tela: ${innerWidth} × ${innerHeight}, nitidez ${devicePixelRatio}, ${navigator.hardwareConcurrency} núcleos`,
    navigator.userAgent,
  ].join("\n");
}
