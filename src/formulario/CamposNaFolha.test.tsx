// O que a pessoa vê e faz em cada tipo de campo, e o que chega à loja. O foco, a rolagem e a imagem da página se veem
// num Chrome de verdade (formulario.chrome.test.ts).
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { LojaNaMemoria } from "../anotacoes/loja-na-memoria.ts";
import { leituraDeMentira } from "../anotacoes/pagina/para-testes.ts";
import type { Campo } from "../contratos/formulario.ts";
import type { Pagina } from "../contratos/pdf.ts";
import { CAMADAS_DE_LER, SoLer } from "../leitura/ao-lado/so-ler.ts";
import { avisar } from "../pecas/Aviso.tsx";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco } from "../pecas/para-testes.tsx";
import { CamposNaFolha } from "./CamposNaFolha.tsx";
import { campo, lugar } from "./para-testes.ts";

vi.mock("../pecas/Aviso.tsx", async (original) => ({ ...(await original<object>()), avisar: vi.fn() }));
beforeEach(() => vi.mocked(avisar).mockClear());

const folha = (numero = 1, giro: Pagina["giro"] = 0): Pagina => ({ numero, largura: 600, altura: 800, giro });

function abrir(campos: Campo[], pagina = folha()) {
  const leitura = leituraDeMentira(new LojaNaMemoria([], campos));
  mostrar(<CamposNaFolha leitura={leitura} pagina={pagina} escala={1} />);
  return { leitura, valor: (id: string) => leitura.anotacoes.campos().find((c) => c.id === id)!.valor };
}
const peca = <T extends HTMLElement = HTMLInputElement>(nome: string) => document.querySelector<T>(`input[aria-label="${nome}"], textarea[aria-label="${nome}"], select[aria-label="${nome}"]`)!;
function escrever(nome: string, texto: string) {
  const el = peca<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(nome);
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, texto);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const OPCOES = [{ valor: "1", nome: "Um" }, { valor: "2", nome: "Dois" }];

it("cada tipo é a peça certa, com o nome que o PDF dá, os limites dele e o valor que já estava", () => {
  abrir([
    campo("Nome", { valor: ["Rosa"], limite: 30 }),
    campo("Recado", { tipo: "linhas", valor: ["uma\nduas"] }),
    campo("Código", { casas: true, limite: 4, valor: ["12"] }),
    campo("Senha", { senha: true }),
    campo("Forma", { tipo: "escolha", opcoes: OPCOES, valor: ["2"] }),
    campo("Dias", { tipo: "lista", varias: true, opcoes: OPCOES, valor: ["1", "2"] }),
  ]);
  expect([peca("Nome").value, peca("Nome").maxLength]).toEqual(["Rosa", 30]);
  expect(peca<HTMLTextAreaElement>("Recado").value).toBe("uma\nduas");
  expect([peca("Código").value, peca("Código").maxLength]).toEqual(["12", 4]);
  expect([...document.querySelectorAll("[data-campo='CódigoR'] i")].map((i) => i.textContent)).toEqual(["1", "2", "", ""]);
  expect(peca("Senha").type).toBe("password");
  expect(peca<HTMLSelectElement>("Forma").selectedOptions[0]!.textContent).toBe("Dois");
  expect(peca<HTMLSelectElement>("Dias").selectedOptions).toHaveLength(2);
});

it("o que se escreve e se escolhe chega à loja; apagar tudo esvazia o campo", () => {
  const { valor } = abrir([campo("Nome"), campo("Forma", { tipo: "escolha", opcoes: OPCOES })]);
  // O "ã" em duas partes, como um Mac o escreve, vai numa só.
  escrever("Nome", "Joa\u0303o");
  escrever("Forma", "2");
  expect([valor("Nome"), valor("Forma")]).toEqual([["João"], ["2"]]);
  escrever("Nome", "");
  escrever("Forma", "");
  expect([valor("Nome"), valor("Forma")]).toEqual([[], []]);
});

it("na lista em que se escreve, o texto livre fica, o nome de uma opção vira o valor dela, e escrever não troca letras no meio", () => {
  const { valor } = abrir([campo("Mês", { tipo: "escolha", escreve: true, opcoes: OPCOES })]);
  escrever("Mês", "1");
  expect(peca("Mês").value).toBe("1");
  escrever("Mês", "12 de maio");
  expect([peca("Mês").value, valor("Mês")]).toEqual(["12 de maio", ["12 de maio"]]);
  escrever("Mês", "Dois");
  expect(valor("Mês")).toEqual(["2"]);
  clicar(achar("button", "Escolher: Mês"));
  clicar(achar("menuitemradio", "Um"));
  expect([peca("Mês").value, valor("Mês")]).toEqual(["Um", ["1"]]);
});

it("a caixa marca e desmarca; as bolinhas trocam, e só a que o PDF deixa se desmarca", () => {
  const bolinhas = (id: string) => ["P", "G"].map((estado, i) => lugar({ noPdfJs: id + estado, estado, nome: `${id} ${estado}`, ordem: i }));
  const { valor } = abrir([
    campo("Aceito", { tipo: "marcar", lugares: [lugar({ noPdfJs: "a", estado: "Sim" })] }),
    campo("Vaso", { tipo: "opcoes", lugares: bolinhas("Vaso") }),
    campo("Terra", { tipo: "opcoes", desmarca: true, lugares: bolinhas("Terra") }),
  ]);
  clicar(peca("Aceito"));
  expect(valor("Aceito")).toEqual(["Sim"]);
  clicar(peca("Aceito"));
  expect(valor("Aceito")).toEqual([]);
  for (const qual of ["Vaso", "Terra"]) {
    clicar(peca(`${qual} P`));
    clicar(peca(`${qual} G`));
    expect(valor(qual)).toEqual(["G"]);
    clicar(peca(`${qual} G`));
  }
  expect([valor("Vaso"), valor("Terra")]).toEqual([["G"], []]);
  expect(achar("radiogroup", "Vaso").querySelectorAll("input")).toHaveLength(2);
});

it("o que é só leitura não se mexe, mas se ouve; a assinatura aparece, sem nada para apertar; e a senha não se diz", () => {
  abrir([
    campo("Número", { soLeitura: true, valor: ["42"] }),
    campo("Forma", { soLeitura: true, tipo: "escolha", opcoes: OPCOES, valor: ["1"] }),
    campo("Pago", { soLeitura: true, tipo: "marcar", valor: ["Sim"] }),
    campo("Cofre", { soLeitura: true, senha: true, valor: ["1234"] }),
    campo("Quem assina", { tipo: "assinatura" }),
  ]);
  expect(document.querySelectorAll("input, select, textarea, button")).toHaveLength(0);
  expect([...document.querySelectorAll("span")].map((s) => s.textContent)).toEqual(["Número: 42", "Forma: Um", "Pago: marcado", "Cofre"]);
  expect(achar("img", "Quem assina")).toBeTruthy();
});

it("no lado a lado só se lê: os campos aparecem com o que há neles, nada recebe o foco, e tudo se ouve", () => {
  const leitura = leituraDeMentira(new LojaNaMemoria([], [campo("Nome", { valor: ["Rosa"] }), campo("Número", { soLeitura: true, valor: ["42"] }), campo("Quem assina", { tipo: "assinatura" })]));
  mostrar(
    <SoLer.Provider value>
      <CamposNaFolha leitura={leitura} pagina={folha()} escala={1} />
    </SoLer.Provider>,
  );
  expect(peca("Nome").value).toBe("Rosa");
  expect(peca("Nome").closest("[inert]")).not.toBeNull();
  expect([...document.querySelectorAll("span")].filter((s) => !s.closest("[inert]")).map((s) => s.textContent)).toEqual(["Nome: Rosa", "Número: 42"]);
  expect(CAMADAS_DE_LER).toContain("formulario");
});

it("uma visita a um campo é um passo do desfazer, e a seguinte é outro", () => {
  const { leitura, valor } = abrir([campo("Nome"), campo("Rua", { lugares: [lugar({ noPdfJs: "rua", ordem: 1 })] })]);
  const entrar = (nome: string) => fazer(() => peca(nome).focus());
  entrar("Nome");
  for (const t of ["R", "Ro", "Rosa"]) escrever("Nome", t);
  entrar("Rua");
  escrever("Rua", "das Flores");
  entrar("Nome");
  escrever("Nome", "Rosa Maria");
  const passos = [];
  while (leitura.anotacoes.podeDesfazer()) passos.push((fazer(() => leitura.anotacoes.desfazer()), [valor("Nome")[0], valor("Rua")[0]]));
  expect(passos).toEqual([["Rosa", "das Flores"], ["Rosa", undefined], [undefined, undefined]]);
});

it("o Tab segue a ordem do PDF, e não a do arquivo; o Esc devolve o foco à página", () => {
  const leitura = leituraDeMentira(new LojaNaMemoria([], [campo("B", { lugares: [lugar({ noPdfJs: "b", ordem: 1 })] }), campo("A", { lugares: [lugar({ noPdfJs: "a", ordem: 0 })] })]));
  mostrar(
    <div data-foco tabIndex={-1} aria-label="as páginas">
      <CamposNaFolha leitura={leitura} pagina={folha()} escala={1} />
    </div>,
  );
  fazer(() => peca("A").focus());
  apertar("Tab");
  expect(nomeDoFoco()).toBe("B");
  apertar("Shift+Tab");
  expect(nomeDoFoco()).toBe("A");
  apertar("Escape");
  expect(nomeDoFoco()).toBe("as páginas");
});

it("a primeira senha avisa que não fica no PDF, e as outras letras não repetem", () => {
  abrir([campo("Senha", { senha: true }), campo("Nome")]);
  escrever("Nome", "Rosa");
  expect(avisar).not.toHaveBeenCalled();
  escrever("Senha", "a");
  escrever("Senha", "ab");
  expect(vi.mocked(avisar).mock.calls.map(([a]) => a.texto)).toEqual(["Senhas não ficam gravadas no PDF."]);
});

it.each([
  [0, 0, "", [100, 73, 200, 27]],
  [90, 0, "translateX(27px) rotate(90deg)", [700, 100, 200, 27]],
  // O texto que o PDF já deitou para ficar em pé na página girada.
  [90, 90, "", [700, 100, 27, 200]],
  [0, 90, "translateY(27px) rotate(270deg)", [100, 73, 27, 200]],
] as const)("página girada %i°, campo %i°: a caixa fica no lugar, e o texto como o PDF o quer", (giro, doCampo, transform, [left, top, width, height]) => {
  abrir([campo("Nome", { lugares: [lugar({ noPdfJs: "n", giro: doCampo })] })], folha(1, giro));
  const { style } = document.querySelector<HTMLElement>("[data-campo='n']")!;
  expect([style.left, style.top, style.width, style.height, style.transform]).toEqual([left, top, width, height].map((n) => `${n}px`).concat(transform));
});
