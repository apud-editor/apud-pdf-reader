// O QUE AS PEÇAS FAZEM POR QUEM NÃO USA O MOUSE OU OUVE A TELA: a barra com uma parada só, o botão que se desliga sem perder
// o foco, a janelinha que o devolve a quem a abriu, e o que é dito uma vez.
import { useRef, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usarBarra } from "./barra.ts";
import { Botao, BotaoDeIcone } from "./Botao.tsx";
import { DeVezEmQuando, QuandoParar } from "./Falado.tsx";
import { falar, Voz } from "./falar.tsx";
import { Janelinha } from "./Janelinha.tsx";
import { achar, apertar, clicar, desligado, fazer, mostrar, nomeDoFoco } from "./para-testes.tsx";

const passa = (ms: number) => fazer(() => void vi.advanceTimersByTime(ms));
const dito = () => document.querySelector("[role=status]")!.textContent;
const paradas = () => [...document.querySelectorAll<HTMLElement>("[role=toolbar] :is(button, input):enabled")].filter((x) => x.tabIndex === 0).map((x) => x.getAttribute("aria-label") ?? x.textContent);

function Barra({ semGrifar = false }: { semGrifar?: boolean }) {
  return (
    <div {...usarBarra<HTMLDivElement>()} aria-label="Barra">
      <button disabled={semGrifar}>Grifar</button>
      <input aria-label="Página" defaultValue="12" />
      <button disabled>Refazer</button>
      <button>Mais</button>
    </div>
  );
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("a barra é uma parada só do Tab, e as setas andam nela sem parar no que está desligado", () => {
  mostrar(<Barra />);
  expect(paradas()).toEqual(["Grifar"]);
  fazer(() => achar("button", "Grifar").focus());
  const foi = (tecla: string) => (apertar(tecla), nomeDoFoco());
  expect([foi("End"), foi("ArrowRight"), foi("ArrowLeft"), foi("Home")]).toEqual(["Mais", "Grifar", "Mais", "Grifar"]);
  expect(foi("ArrowRight")).toBe("Página");
  expect(paradas()).toEqual(["Página"]);
});

it("no campo da página, a seta anda pelos números e só sai na beirada", () => {
  mostrar(<Barra />);
  const campo = document.querySelector("input")!;
  fazer(() => (campo.focus(), campo.setSelectionRange(1, 1)));
  expect(apertar("ArrowRight").defaultPrevented).toBe(false);
  expect(apertar("Home").defaultPrevented).toBe(false);
  expect(nomeDoFoco()).toBe("Página");
  fazer(() => campo.setSelectionRange(2, 2));
  apertar("ArrowRight");
  expect(nomeDoFoco()).toBe("Mais");
});

it("se o botão da vez se desliga, a parada da barra passa para outro", async () => {
  const { mudar } = mostrar(<Barra />);
  mudar(<Barra semGrifar />);
  await Promise.resolve();
  expect(paradas()).toEqual(["Página"]);
});

it("o botão que se desliga com o foco nele guarda o foco, sem fazer nada, até a pessoa sair", () => {
  const passar = vi.fn();
  function Tela() {
    const [n, setN] = useState(0);
    return (
      <>
        <BotaoDeIcone nome="Próxima" icone="seta-direita" disabled={n === 1} onClick={() => (passar(), setN(1))} />
        <Botao>Outro</Botao>
      </>
    );
  }
  mostrar(<Tela />);
  const botao = achar("button", "Próxima") as HTMLButtonElement;
  fazer(() => botao.focus());
  clicar(botao);
  expect([nomeDoFoco(), desligado(botao), botao.disabled]).toEqual(["Próxima", true, false]);
  clicar(botao);
  expect(passar).toHaveBeenCalledTimes(1);
  fazer(() => achar("button", "Outro").focus());
  expect(botao.disabled).toBe(true);
});

it("a janelinha devolve o foco a quem a tela disser, e não ao vizinho por onde ela se alinha", () => {
  function Tela() {
    const [ancora, setAncora] = useState<HTMLElement | null>(null);
    const [aberta, setAberta] = useState(false);
    const seta = useRef<HTMLButtonElement>(null);
    return (
      <>
        <button ref={setAncora}>Grifar</button>
        <button ref={seta} onClick={() => setAberta(true)}>
          Cores
        </button>
        {aberta && ancora && (
          <Janelinha ancora={ancora} aoFechar={() => setAberta(false)} devolver={seta} role="dialog" aria-label="Cores">
            <button>Amarelo</button>
          </Janelinha>
        )}
      </>
    );
  }
  mostrar(<Tela />);
  fazer(() => achar("button", "Cores").focus());
  clicar(achar("button", "Cores"));
  expect(nomeDoFoco()).toBe("Amarelo");
  apertar("Escape");
  expect(nomeDoFoco()).toBe("Cores");
});

it("o lugar novo é dito uma vez, quando para de mudar; o do começo não é notícia", () => {
  const { mudar } = mostrar(<QuandoParar texto="Página 1 de 14" />);
  passa(5000);
  expect(dito()).toBe("");
  for (const n of [2, 3, 4]) {
    mudar(<QuandoParar texto={`Página ${n} de 14`} />);
    passa(200);
    expect(dito()).toBe("");
  }
  passa(600);
  expect(dito()).toBe("Página 4 de 14");
});

it("o progresso é dito de dez em dez segundos, e não a cada página; o que acaba logo não diz nada", () => {
  const { mudar } = mostrar(<DeVezEmQuando texto="Página 1 de 700" />);
  for (let n = 2; n <= 90; n++) {
    mudar(<DeVezEmQuando texto={`Página ${n} de 700`} />);
    passa(100);
  }
  expect(dito()).toBe("");
  passa(1500);
  expect(dito()).toBe("Página 90 de 700");
  mudar(<DeVezEmQuando texto="" />);
  expect(dito()).toBe("");
});

it("a mesma frase, duas vezes seguidas, entra na tela de novo, e por isso é dita de novo", () => {
  mostrar(<Voz />);
  fazer(() => falar("Desfeito"));
  const primeira = document.querySelector("[role=status]")!.firstElementChild;
  fazer(() => falar("Desfeito"));
  expect(dito()).toBe("Desfeito");
  expect(document.querySelector("[role=status]")!.firstElementChild).not.toBe(primeira);
});
