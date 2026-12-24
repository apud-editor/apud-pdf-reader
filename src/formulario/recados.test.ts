// O que o canto da leitura diz de um formulário.
import { beforeEach, expect, it, vi } from "vitest";
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import type { Campo, Formulario } from "../contratos/formulario.ts";
import type { Leitura } from "../encaixes/index.ts";
import { pedirCopia } from "../nada-se-perde/pedido.ts";
import { abrirLoja } from "../ponte/loja-no-pdf.ts";
import { oficinaDeMentira } from "../ponte/oficina.ts";
import recado from "./formulario.recado.ts";
import { irAoCampo } from "./ir.ts";
import limites from "./limites.recado.ts";
import { campo, ficha, formularioDe } from "./para-testes.ts";

vi.mock("./ir.ts", async (original) => ({ ...(await original<object>()), irAoCampo: vi.fn() }));
vi.mock("../nada-se-perde/pedido.ts", () => ({ pedirCopia: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

let vez = 0;
async function abrir(formulario: Formulario & { recusa: null }) {
  const oficina = oficinaDeMentira({}, async () => formulario);
  const anotacoes = new LojaDaAba(`${++vez}.pdf`, undefined, (c, s) => abrirLoja(c, s, oficina));
  await anotacoes.pronta();
  const leitura = { caminho: anotacoes.caminho, pdf: { paginas: 3 }, anotacoes } as unknown as Leitura;
  return { leitura, poe: (id: string, ...valor: string[]) => anotacoes.preencher(id, valor), diz: () => recado.de(leitura)?.texto ?? null };
}

it("conta os que faltam, leva ao próximo e, no fim, oferece a cópia", async () => {
  const { leitura, poe, diz } = await abrir(formularioDe(campo("nome"), campo("rua"), campo("aceito", { tipo: "marcar" })));
  expect(diz()).toBe("Faltam 2 campos");
  recado.de(leitura)!.acao!.aoClicar();
  expect(vi.mocked(irAoCampo).mock.lastCall?.[1].noPdfJs).toBe("nomeR");
  poe("nome", "Rosa");
  expect(diz()).toBe("Falta 1 campo");
  poe("rua", "das Flores");
  expect(diz()).toBe("Tudo preenchido");
  const { nome, aoClicar } = recado.de(leitura)!.acao!;
  expect(nome).toBe("Salvar uma cópia…");
  aoClicar();
  expect(pedirCopia).toHaveBeenCalledWith(leitura);
  poe("rua");
  expect(diz()).toBe("Falta 1 campo");
});

it("não diz nada do PDF sem formulário, do que só tem caixas de marcar e do que já veio preenchido", async () => {
  const cheio = campo("nome", { valor: ["Rosa"] });
  for (const campos of [[], [campo("x", { tipo: "marcar" })], [cheio]] as Campo[][]) expect((await abrir(formularioDe(...campos))).diz()).toBeNull();
  const { poe, diz } = await abrir(formularioDe(cheio));
  poe("nome", "Rosa Maria");
  expect(diz()).toBe("Tudo preenchido");
});

it("a ficha de prova", async () => expect((await abrir(ficha)).diz()).toBe("Faltam 13 campos"));

it("diz o que o formulário faria sozinho, uma coisa só, e nada quando ele não faz", async () => {
  const diz = async (f: Partial<Formulario>) => limites.de((await abrir({ ...formularioDe(campo("x")), ...f })).leitura)?.texto ?? null;
  expect(await diz({})).toBeNull();
  expect(await diz({ contas: true, mascaras: true })).toMatch(/^Este formulário faz contas sozinho, mas não aqui\./);
  expect(await diz({ mascaras: true })).toMatch(/^Aqui o formulário não arruma as datas e os números\./);
  expect(await diz({ soNoAdobe: true })).toBe("Este formulário só abre no Adobe Acrobat.");
});
