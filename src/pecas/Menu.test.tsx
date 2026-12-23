import { expect, it, vi } from "vitest";
import { Botao } from "./Botao.tsx";
import { Menu } from "./Menu.tsx";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco, procurar } from "./para-testes.tsx";

const dividir = vi.fn();

function abrirMenu() {
  dividir.mockClear();
  mostrar(
    <Menu
      nome="Mais"
      itens={[
        { rotulo: "Procurar" },
        { rotulo: "Desligado", desligado: true },
        "fio",
        { rotulo: "Ferramentas", itens: [{ rotulo: "Juntar" }, { rotulo: "Dividir", aoClicar: dividir }] },
        { rotulo: "Informações" },
      ]}
      botao={(l) => <Botao {...l}>Abrir</Botao>}
    />,
  );
  fazer(() => achar("button", "Abrir").focus());
  apertar("ArrowDown");
}

it("as setas andam, pulam o desligado e dão a volta; Início, Fim e a letra vão direto", () => {
  abrirMenu();
  expect(nomeDoFoco()).toBe("Procurar");
  apertar("ArrowDown");
  expect(nomeDoFoco()).toBe("Ferramentas");
  apertar("End");
  expect(nomeDoFoco()).toBe("Informações");
  apertar("ArrowDown");
  expect(nomeDoFoco()).toBe("Procurar");
  apertar("ArrowUp");
  expect(nomeDoFoco()).toBe("Informações");
  apertar("Home");
  apertar("f");
  expect(nomeDoFoco()).toBe("Ferramentas");
});

it("a seta abre e fecha o submenu; escolher nele fecha tudo e devolve o foco ao botão", () => {
  abrirMenu();
  apertar("f");
  apertar("ArrowRight");
  expect(nomeDoFoco()).toBe("Juntar");
  apertar("ArrowLeft");
  expect(nomeDoFoco()).toBe("Ferramentas");
  expect(procurar("menu", "Ferramentas")).toBeUndefined();
  apertar("ArrowRight");
  clicar(achar("menuitem", "Dividir"));
  expect(dividir).toHaveBeenCalledTimes(1);
  expect(procurar("menu", "Mais")).toBeUndefined();
  expect(nomeDoFoco()).toBe("Abrir");
});

it("Esc fecha um nível de cada vez e devolve o foco", () => {
  abrirMenu();
  apertar("f");
  apertar("ArrowRight");
  apertar("Escape");
  expect(nomeDoFoco()).toBe("Ferramentas");
  apertar("Escape");
  expect(nomeDoFoco()).toBe("Abrir");
  expect(achar("button", "Abrir").getAttribute("aria-expanded")).toBe("false");
});

it("um clique fora fecha", () => {
  abrirMenu();
  fazer(() => void document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  expect(procurar("menu", "Mais")).toBeUndefined();
});
