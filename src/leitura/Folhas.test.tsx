import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PdfAberto } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { achar, apertar, clicar, mostrar, procurar } from "../pecas/para-testes.tsx";
import { comandosDe } from "./comandos.ts";
import { Folhas } from "./Folhas.tsx";

const leitura = (nome: string) =>
  ({
    nome,
    pdf: { paginas: 3, pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }), desenhar: async () => {}, texto: async () => [] } as unknown as PdfAberto,
  }) as Leitura;
const zoom = (l: Leitura) => comandosDe(l).vista().zoom;

/** Espera as páginas e o texto delas chegarem. */
const assenta = () => act(() => new Promise<void>((r) => setTimeout(r, 200)));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it("o teclado muda o zoom só do PDF da aba que está na frente", async () => {
  const [frente, tras] = [leitura("um.pdf"), leitura("dois.pdf")];
  mostrar(
    <>
      <section>
        <Folhas leitura={frente} />
      </section>
      <section inert>
        <Folhas leitura={tras} />
      </section>
    </>,
  );
  await assenta();
  apertar("Ctrl+=");
  expect(zoom(frente)).toBeCloseTo(1.1);
  apertar("Ctrl+-");
  apertar("Ctrl+-");
  expect(zoom(frente)).toBeCloseTo(0.9);
  await assenta();
  expect(zoom(tras)).toBe(1);
});

it("o foco vai para as folhas quando o PDF abre, mas não sai de onde a pessoa escreve", async () => {
  mostrar(<section tabIndex={-1} ref={(el) => el?.focus()}><Folhas leitura={leitura("um.pdf")} /></section>);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Páginas de um.pdf");
  mostrar(<><input ref={(el) => el?.focus()} /><Folhas leitura={leitura("dois.pdf")} /></>);
  expect(document.activeElement?.tagName).toBe("INPUT");
  await assenta();
});

it("o contorno do foco aparece para quem chega pelo Tab, e não para quem troca de aba pelo teclado", async () => {
  mostrar(<Folhas leitura={leitura("um.pdf")} />);
  await assenta();
  const folhas = document.querySelector<HTMLElement>("[role=region]")!;
  const chega = (tecla: string) => (folhas.blur(), apertar(tecla), folhas.focus(), folhas.dataset.peloTab !== undefined);
  expect([chega("Tab"), chega("Ctrl+Tab"), chega("Ctrl+2")]).toEqual([true, false, false]);
});

it("quem lê com as setas do leitor de tela acha, depois da última folha montada, por onde seguir, e cai no começo da outra", async () => {
  const l = leitura("um.pdf");
  l.pdf = { ...l.pdf, paginas: 40 };
  mostrar(<Folhas leitura={l} />);
  await assenta();
  const montadas = [...document.querySelectorAll<HTMLElement>("[data-folha]")].map((f) => Number(f.dataset.folha));
  const seguinte = `Ir para a página ${montadas.at(-1)! + 1}`;
  expect(procurar("button", "Ir para a página 0")).toBeUndefined();
  expect(document.querySelector("[data-folha]:last-of-type ~ button, [data-folha] ~ button")!.textContent).toBe(seguinte);
  expect(achar("button", seguinte).tabIndex).toBe(-1);
  clicar(achar("button", seguinte));
  await assenta();
  expect((document.activeElement as HTMLElement).dataset.folha).toBe(String(montadas.at(-1)! + 1));
});
