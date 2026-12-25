import { useState } from "react";
import { expect, it, vi } from "vitest";
import configuracao from "../../src-tauri/tauri.conf.json";
import { apertar, clicar, fazer, mostrar } from "../pecas/para-testes.tsx";
import { usarAtalhos } from "../pecas/teclado.ts";
import { abrirPdf, esvaziarAbas } from "./abas.ts";
import { Moldura } from "./Moldura.tsx";

// Sem os encaixes do programa: aqui só importa a janela.
vi.mock("../encaixes/index.ts", () => ({ encaixesDe: () => [] }));

/** A roda no lugar dado. Devolve o evento, para se ver se o navegador foi calado. */
function roda(em: Element, jeito: WheelEventInit) {
  const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -5, ...jeito });
  fazer(() => void em.dispatchEvent(e));
  return e;
}

it("o WebView2 está com o zoom ligado, sem o que a pinça do touchpad não chega à página", () => {
  for (const janela of configuracao.app.windows) expect(janela).toHaveProperty("zoomHotkeysEnabled", true);
});

it("a moldura cala o zoom da janela: a pinça, o Ctrl + roda, os atalhos e a pinça na tela de toque", () => {
  mostrar(<Moldura pdf={() => null} />);
  expect(roda(document.body, { ctrlKey: true }).defaultPrevented).toBe(true);
  expect(roda(document.body, {}).defaultPrevented).toBe(false);
  for (const atalho of ["Ctrl+=", "Ctrl+-", "Ctrl+_", "Ctrl+0", "Ctrl+Shift+="]) expect([atalho, apertar(atalho).defaultPrevented]).toEqual([atalho, true]);
  // "+" sozinho no fim do nome do atalho não passa pelo `apertar`.
  const mais = new KeyboardEvent("keydown", { key: "+", ctrlKey: true, bubbles: true, cancelable: true });
  fazer(() => void document.body.dispatchEvent(mais));
  expect(mais.defaultPrevented).toBe(true);
  expect(document.documentElement.style.touchAction).toBe("pan-x pan-y");
});

it("não toca no que não é zoom: digitar, copiar e o AltGr, que chega como Ctrl e Alt", () => {
  mostrar(<Moldura pdf={() => null} />);
  for (const atalho of ["-", "0", "Ctrl+c", "Ctrl+Insert", "Ctrl+Alt+="]) expect([atalho, apertar(atalho).defaultPrevented]).toEqual([atalho, false]);
});

it("quem usa os atalhos continua a ouvi-los, mesmo tendo chegado depois do guarda", () => {
  const faz = vi.fn();
  function Leitura() {
    usarAtalhos({ "Ctrl+-": faz, "Ctrl+0": faz });
    return null;
  }
  function Programa() {
    const [aberta, abrir] = useState(false);
    return (
      <>
        <Moldura pdf={() => null} />
        <button type="button" onClick={() => abrir(true)}>Abrir</button>
        {aberta && <Leitura />}
      </>
    );
  }
  mostrar(<Programa />);
  apertar("Ctrl+a");
  clicar([...document.querySelectorAll("button")].find((b) => b.textContent === "Abrir")!);
  expect(apertar("Ctrl+-").defaultPrevented).toBe(true);
  expect(apertar("Ctrl+0").defaultPrevented).toBe(true);
  expect(faz).toHaveBeenCalledTimes(2);
});

it("vale num campo que não deixa a tecla seguir adiante", () => {
  mostrar(
    <>
      <Moldura pdf={() => null} />
      <textarea onKeyDown={(e) => e.stopPropagation()} />
    </>,
  );
  fazer(() => document.querySelector("textarea")!.focus());
  expect(apertar("Ctrl+-").defaultPrevented).toBe(true);
  expect(apertar("Ctrl+a").defaultPrevented).toBe(false);
});

it("a pinça em cima das abas não as faz andar", () => {
  esvaziarAbas();
  abrirPdf("C:\\horta.pdf", "horta.pdf");
  mostrar(<Moldura pdf={() => null} />);
  // A tira: o Início e, depois dele, o rolo das outras abas.
  const rolo = document.querySelector("[role=tablist]")!.parentElement!.lastElementChild!;
  let lugar = 0;
  Object.defineProperty(rolo, "scrollLeft", { get: () => lugar, set: (v: number) => (lugar = v) });
  roda(rolo, { ctrlKey: true, deltaY: 30 });
  expect(lugar).toBe(0);
  roda(rolo, { deltaY: 30 });
  expect(lugar).toBe(30);
  esvaziarAbas();
});
