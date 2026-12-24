import { expect, it } from "vitest";
import type { Campo } from "../contratos/formulario.ts";
import { entradaDe, osQueContam, osQueFaltam, paradasDe, proximoQueFalta, vizinha } from "./ordem.ts";
import { campo, lugar } from "./para-testes.ts";

const em = (noPdfJs: string, ordem: number, pagina = 1, estado: string | null = null) => lugar({ noPdfJs, ordem, pagina, estado });
const ids = (lista: readonly Campo[]) => lista.map((c) => c.id);

/** O nome aparece nas duas páginas; as bolinhas estão no meio; e há de tudo o que não recebe o foco ou não conta. */
const campos = [
  campo("nome", { valor: ["Rosa"], lugares: [em("n1", 0), em("n2", 6, 2)] }),
  campo("fixo", { soLeitura: true, lugares: [em("f", 1)] }),
  campo("vaso", { tipo: "opcoes", lugares: [em("v1", 2, 1, "P"), em("v2", 3, 1, "G")] }),
  campo("aceito", { tipo: "marcar", lugares: [em("a", 4, 1, "Sim")] }),
  campo("assina", { tipo: "assinatura", lugares: [em("s", 5, 2)] }),
  campo("senha", { senha: true, lugares: [em("p", 7, 2)] }),
  campo("recado", { tipo: "linhas", lugares: [em("r", 8, 3)] }),
];
const primeiros = (p: ReturnType<typeof paradasDe>) => p.map((x) => x.lugares[0]!.noPdfJs);

it("as paradas seguem a ordem do PDF, um grupo de bolinhas é uma só, e cada página tem as suas", () => {
  expect(primeiros(paradasDe(campos))).toEqual(["n1", "f", "v1", "a", "s", "n2", "p", "r"]);
  expect(primeiros(paradasDe(campos, 2))).toEqual(["s", "n2", "p"]);
  expect(paradasDe(campos, 1)[2]!.lugares).toHaveLength(2);
});

it("o Tab passa por todas as páginas e pula o que não se preenche; nas pontas, sai do formulário", () => {
  const caminho: string[] = ["n1"];
  for (let v = vizinha(campos, "n1", 1); v; v = vizinha(campos, caminho.at(-1)!, 1)) caminho.push(v.lugares[0]!.noPdfJs);
  expect(caminho).toEqual(["n1", "v1", "a", "n2", "p", "r"]);
  expect(vizinha(campos, "a", -1)?.campo.id).toBe("vaso");
  expect(vizinha(campos, "v2", 1)?.campo.id).toBe("aceito");
  expect(vizinha(campos, "n1", -1)).toBeNull();
  expect(vizinha(campos, "de outro PDF", 1)).toBeNull();
});

it("nas bolinhas o foco entra na escolhida, e sem escolha na primeira", () => {
  const [vaso] = paradasDe([campos[2]!]);
  expect(entradaDe(vaso!).noPdfJs).toBe("v1");
  expect(entradaDe({ ...vaso!, campo: { ...vaso!.campo, valor: ["G"] } }).noPdfJs).toBe("v2");
});

it("conta o que se escreve ou se escolhe; não conta a caixa de marcar, a senha, a assinatura nem o que é só leitura", () => {
  expect(ids(osQueContam(campos))).toEqual(["nome", "vaso", "recado"]);
  expect(ids(osQueFaltam(campos))).toEqual(["vaso", "recado"]);
  expect(ids(osQueFaltam([campo("espaços", { valor: ["  "] }), campo("x", { valor: ["", "a"] })]))).toEqual(["espaços"]);
});

it("o próximo é depois de onde ela esteve; sem isso, na página que ela lê; e no fim volta ao primeiro", () => {
  const vai = (ultimo: string | null, pagina = 1) => proximoQueFalta(campos, ultimo, pagina)?.campo.id;
  expect([vai(null), vai("n1"), vai("v1"), vai("a"), vai("r"), vai(null, 2), vai(null, 9)]).toEqual(["vaso", "vaso", "recado", "recado", "vaso", "recado", "vaso"]);
  expect(proximoQueFalta([campos[0]!], null, 1)).toBeNull();
});
