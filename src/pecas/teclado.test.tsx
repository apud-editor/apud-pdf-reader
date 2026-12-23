import { expect, it, vi } from "vitest";
import { Camada } from "./Camada.tsx";
import { Janela } from "./Janela.tsx";
import { apertar, fazer, mostrar } from "./para-testes.tsx";
import { nomeDoAtalho, usarAtalhos } from "./teclado.ts";

const tecla = (key: string, mais: Partial<KeyboardEvent> = {}) =>
  nomeDoAtalho({ key, ctrlKey: false, altKey: false, shiftKey: false, ...mais });

it("escreve o atalho como a dica do mouse", () => {
  expect(tecla("s", { ctrlKey: true, shiftKey: true })).toBe("Ctrl+Shift+S");
  expect(tecla("+", { ctrlKey: true, shiftKey: true })).toBe("Ctrl++");
  expect(tecla("ArrowLeft", { altKey: true })).toBe("Alt+←");
  expect(tecla("Tab", { ctrlKey: true, shiftKey: true })).toBe("Ctrl+Shift+Tab");
});

function Com({ atalhos }: { atalhos: Record<string, () => void> }) {
  usarAtalhos(atalhos);
  return <input />;
}

it("uma letra solta não é atalho enquanto a pessoa escreve; com Ctrl, é", () => {
  const letra = vi.fn();
  const comCtrl = vi.fn();
  mostrar(<Com atalhos={{ G: letra, "Ctrl+F": comCtrl }} />);
  apertar("g");
  expect(letra).toHaveBeenCalledTimes(1);
  fazer(() => document.querySelector("input")!.focus());
  apertar("g");
  expect(apertar("Ctrl+f").defaultPrevented).toBe(true);
  expect(letra).toHaveBeenCalledTimes(1);
  expect(comCtrl).toHaveBeenCalledTimes(1);
});

it("os atalhos de uma aba param quando ela sai da frente e quando uma janela a cobre", () => {
  const faz = vi.fn();
  const tela = (atras: boolean, janela: boolean) => (
    <div inert={atras}>
      <Camada>
        <Com atalhos={{ "Ctrl+F": faz }} />
        {janela && <Janela titulo="Exemplo" aoFechar={() => {}} />}
      </Camada>
    </div>
  );
  const { mudar } = mostrar(tela(false, false));
  apertar("Ctrl+f");
  expect(faz).toHaveBeenCalledTimes(1);
  mudar(tela(true, false));
  apertar("Ctrl+f");
  mudar(tela(false, true));
  apertar("Ctrl+f");
  expect(faz).toHaveBeenCalledTimes(1);
  mudar(tela(false, false));
  apertar("Ctrl+f");
  expect(faz).toHaveBeenCalledTimes(2);
});
