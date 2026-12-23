import { useState } from "react";
import { expect, it, vi } from "vitest";
import { Botao } from "./Botao.tsx";
import { Camada } from "./Camada.tsx";
import { Campo } from "./Campo.tsx";
import { Janela } from "./Janela.tsx";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco } from "./para-testes.tsx";

const salvou = vi.fn();

function Exemplo() {
  const [aberta, setAberta] = useState(false);
  return (
    <Camada>
      <Botao onClick={() => setAberta(true)}>Salvar…</Botao>
      {aberta && (
        <Janela
          titulo="Salvar uma cópia"
          aoFechar={() => setAberta(false)}
          aoConfirmar={salvou}
          pe={
            <>
              <Botao onClick={() => setAberta(false)}>Cancelar</Botao>
              <Botao type="submit">Salvar</Botao>
            </>
          }
        >
          <Campo rotulo="Nome" valor="Horta" aoMudar={() => {}} />
        </Janela>
      )}
    </Camada>
  );
}

function abrirJanela() {
  salvou.mockClear();
  mostrar(<Exemplo />);
  fazer(() => achar("button", "Salvar…").focus());
  clicar(achar("button", "Salvar…"));
}

it("começa no campo, prende o Tab e, com Esc, devolve o foco a quem abriu", () => {
  abrirJanela();
  const janela = document.querySelector("[role=dialog]")!;
  expect(document.getElementById(janela.getAttribute("aria-labelledby")!)!.textContent).toBe("Salvar uma cópia");
  expect(document.activeElement!.tagName).toBe("INPUT");
  apertar("Shift+Tab");
  expect(nomeDoFoco()).toBe("Fechar");
  apertar("Tab");
  expect(document.activeElement!.tagName).toBe("INPUT");
  apertar("Escape");
  expect(document.querySelector("[role=dialog]")).toBeNull();
  expect(nomeDoFoco()).toBe("Salvar…");
});

it("o que ficou atrás não pode ser usado até ela fechar", () => {
  abrirJanela();
  expect(() => achar("button", "Salvar…")).toThrow();
  clicar(achar("button", "Cancelar"));
  achar("button", "Salvar…");
});

it("o botão do pé confirma", () => {
  abrirJanela();
  clicar(achar("button", "Salvar"));
  expect(salvou).toHaveBeenCalledTimes(1);
});
