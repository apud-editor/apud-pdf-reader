import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { Leitura } from "../encaixes/index.ts";
import daSenha from "../ferramentas/tirar-senha/tirar-senha.recado.ts";
import { abas, esvaziarAbas } from "../moldura/abas.ts";
import { avisar } from "../pecas/Aviso.tsx";
import { achar, clicar, mostrar } from "../pecas/para-testes.tsx";
import { Recados, type FonteDeRecado } from "./Recados.tsx";

afterEach(esvaziarAbas);
const leitura = (temSenha = false) => ({ caminho: "C:\\a.pdf", pdf: { temSenha } }) as Leitura;
const textos = () => [...document.querySelectorAll("[role=status] > div")].map((x) => x.textContent);

it("vão na ordem combinada, o que não tem o que dizer não aparece, e a resposta que muda sozinha se refaz", () => {
  let avisar!: () => void;
  let formulario: string | null = null;
  const parar = vi.fn();
  const fontes: FonteDeRecado[] = [
    { id: "escaneado", ordem: 20, de: () => ({ texto: "As páginas são imagens" }) },
    { id: "formulario", ordem: 10, de: () => (formulario ? { texto: formulario } : null), quandoMudar: (_l, aviso) => ((avisar = aviso), parar) },
  ];
  const { mudar } = mostrar(<Recados leitura={leitura()} fontes={fontes} />);
  expect(textos()).toEqual(["As páginas são imagens"]);
  formulario = "Este PDF é um formulário";
  act(() => avisar());
  expect(textos()).toEqual(["Este PDF é um formulário", "As páginas são imagens"]);
  mudar(null);
  expect(parar).toHaveBeenCalledOnce();
});

it("dá lugar ao aviso de baixo, que numa janela estreita chega até o canto", () => {
  mostrar(<Recados leitura={leitura()} fontes={[{ id: "um", ordem: 1, de: () => ({ texto: "As páginas são imagens" }) }]} />);
  const lugar = () => document.querySelector("[role=status]")!.hasAttribute("data-com-aviso");
  expect(lugar()).toBe(false);
  let tirar!: () => void;
  act(() => void (tirar = avisar({ texto: "Salvo" })));
  expect(lugar()).toBe(true);
  act(() => tirar());
  expect(lugar()).toBe(false);
});

it("o PDF que pede senha oferece tirá-la, já com ele escolhido; os outros não dizem nada", () => {
  const { mudar } = mostrar(<Recados leitura={leitura()} fontes={[daSenha]} />);
  expect(textos()).toEqual([]);
  mudar(<Recados leitura={leitura(true)} fontes={[daSenha]} />);
  expect(textos()).toEqual(["Este PDF pede senha toda vezTirar a senha…"]);
  clicar(achar("button", "Tirar a senha…"));
  expect(abas().inicio).toEqual({ ferramenta: "tirar-senha", arquivo: "C:\\a.pdf" });
});
