// O QUE JÁ FICOU PRONTO É DA PESSOA. Seja qual for o caminho por onde ela sai da ferramenta, os arquivos novos continuam
// na pasta. Vale para quem salva um, para quem salva vários juntos e para quem salva aos poucos.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Encaixe } from "../../encaixes/index.ts";
import { abrirFerramenta, abrirPdf, ativarAba, esvaziarAbas, INICIO, irPara } from "../../moldura/abas.ts";
import { Moldura } from "../../moldura/Moldura.tsx";
import { achar, clicar, fazer, mostrar, procurar } from "../../pecas/para-testes.tsx";
import { FICHA_DO_EXEMPLO } from "../exemplo/exemplo.tsx";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, bytes, escolhido, type ApoioDeMentira } from "../para-testes.ts";
import { semFinal, type Molde } from "../index.ts";

vi.mock("../../leitura/motor/index.ts", () => ({ motorDeTela: {} }));
const janela = vi.hoisted(() => ({ escolher: vi.fn<() => Promise<{ caminho: string; nome: string }[]>>() }));
vi.mock("../../ponte/escolher.ts", async (original) => ({ ...(await original<object>()), escolherArquivos: janela.escolher }));
const existem = vi.hoisted(() => ({ encaixes: [] as unknown[] }));
vi.mock("../../encaixes/index.ts", () => ({ encaixesDe: (onde: Encaixe["onde"]) => (existem.encaixes as Encaixe[]).filter((e) => e.onde === onde) }));

const CASA = "C:\\Casa\\";
let apoio: ApoioDeMentira;
let contador = 0;
let id: string;

const comum = {
  aceita: { tipo: "pdf" },
  opcoes: {},
  frases: { botao: "Converter", espera: "Convertendo…", falha: "Não deu", abrir: "Abrir" },
  selo: "imagem",
} as const;
const tres = (nome: string) => [1, 2, 3].map((n) => `${semFinal(nome)} ${n}.jpg`);

/** As três maneiras de uma ferramenta salvar, e o que cada uma deixa na pasta. */
const MANEIRAS: { como: string; molde: Molde<object>; deixa: (nome: string) => string[] }[] = [
  {
    como: "um arquivo",
    molde: { ...comum, saida: ({ arquivos: [a] }) => ({ nomes: [`${semFinal(a!.nome)}.docx`] }), trabalho: async () => ({ arquivos: [bytes("word")] }) },
    deixa: (nome) => [`${semFinal(nome)}.docx`],
  },
  {
    como: "vários juntos",
    molde: { ...comum, saida: ({ arquivos: [a] }) => ({ nomes: tres(a!.nome) }), trabalho: async () => ({ arquivos: [bytes("1"), bytes("2"), bytes("3")] }) },
    deixa: tres,
  },
  {
    como: "vários aos poucos",
    molde: {
      ...comum,
      aosPoucos: true,
      saida: ({ arquivos: [a] }) => ({ nomes: tres(a!.nome) }),
      trabalho: async ({ entregar }) => {
        for (const n of "123") await entregar(bytes(n));
        return { arquivos: [] };
      },
    },
    deixa: tres,
  },
];

const espera = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const ate = (confere: () => void) => act(() => vi.waitFor(confere));
const naPasta = () => [...apoio.salvador.arquivos.keys()].sort();

beforeEach(() => {
  apoio = apoioDeMentira({ [`${CASA}Horta.pdf`]: "6", [`${CASA}Contrato.pdf`]: "2" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas()));

describe.each(MANEIRAS)("quem salva $como", ({ molde, deixa }) => {
  /** A ferramenta aberta no programa inteiro, com a Horta já convertida. */
  async function pronto(oMolde = molde) {
    id = `exemplo-${++contador}`;
    existem.encaixes = [
      { onde: "tela", id: "ferramentas", ordem: 10, nome: "Ferramentas", Componente: () => <p>A página Ferramentas</p> },
      { onde: "tela", id: "configuracoes", ordem: 90, nome: "Configurações", Componente: () => <p>As escolhas</p> },
      ferramenta({ ...FICHA_DO_EXEMPLO, id }, oMolde, apoio),
      ferramenta({ ...FICHA_DO_EXEMPLO, id: "outra" }, MANEIRAS[0]!.molde, apoio),
    ];
    const programa = mostrar(<Moldura pdf={(aba) => <p>Lendo {aba.nome}</p>} />);
    fazer(() => abrirFerramenta(id, `${CASA}Horta.pdf`));
    await ate(() => expect(achar("button", "Converter").matches(":disabled")).toBe(false));
    clicar(achar("button", "Converter"));
    return programa;
  }
  const acabou = () => ate(() => expect(procurar("button", "Fazer com outro PDF…")).toBeTruthy());
  const daHorta = deixa("Horta.pdf").sort();

  it("voltar para Ferramentas, pelo botão da tela", async () => {
    await pronto();
    await acabou();
    expect(naPasta()).toEqual(daHorta);
    clicar(achar("button", "Ferramentas"));
    await espera();
    expect(document.body.textContent).toContain("A página Ferramentas");
    expect(naPasta()).toEqual(daHorta);
  });

  it("trocar de tela, e ler um PDF no meio", async () => {
    await pronto();
    await acabou();
    fazer(() => abrirPdf(`${CASA}Contrato.pdf`, "Contrato.pdf"));
    await espera();
    fazer(() => ativarAba(INICIO));
    fazer(() => irPara("configuracoes"));
    await espera();
    expect(document.body.textContent).toContain("As escolhas");
    expect(naPasta()).toEqual(daHorta);
  });

  it("abrir outra ferramenta, ou a mesma com outro PDF", async () => {
    await pronto();
    await acabou();
    fazer(() => abrirFerramenta("outra", `${CASA}Horta.pdf`));
    await espera();
    expect(naPasta()).toEqual(daHorta);
    fazer(() => abrirFerramenta(id, `${CASA}Contrato.pdf`));
    await ate(() => expect(achar("button", "Converter").matches(":disabled")).toBe(false));
    clicar(achar("button", "Converter"));
    await acabou();
    fazer(() => abrirFerramenta(id, `${CASA}Horta.pdf`));
    await espera();
    expect(naPasta()).toEqual([...daHorta, ...deixa("Contrato.pdf")].sort());
  });

  it("“Fazer com outro PDF…”: os dois ficam, também se o segundo for cancelado", async () => {
    let segue = () => {};
    let segura = false;
    await pronto({ ...molde, trabalho: async (t) => (segura && (await new Promise<void>((r) => (segue = r))), molde.trabalho(t)) });
    await acabou();
    janela.escolher.mockResolvedValueOnce([escolhido(`${CASA}Contrato.pdf`)]);
    clicar(achar("button", "Fazer com outro PDF…"));
    await ate(() => expect(achar("button", "Converter").matches(":disabled")).toBe(false));
    expect(naPasta()).toEqual(daHorta);
    segura = true;
    clicar(achar("button", "Converter"));
    await espera();
    clicar(achar("button", "Cancelar"));
    segue();
    await espera();
    expect(naPasta()).toEqual(daHorta);
    segura = false;
    clicar(achar("button", "Converter"));
    await acabou();
    clicar(achar("button", "Ferramentas"));
    await espera();
    expect(naPasta()).toEqual([...daHorta, ...deixa("Contrato.pdf")].sort());
  });

  it("converter de novo o mesmo PDF na mesma tela: ficam os dois, com nomes diferentes", async () => {
    await pronto();
    await acabou();
    janela.escolher.mockResolvedValueOnce([escolhido(`${CASA}Horta.pdf`)]);
    clicar(achar("button", "Fazer com outro PDF…"));
    await ate(() => expect(achar("button", "Converter").matches(":disabled")).toBe(false));
    clicar(achar("button", "Converter"));
    await acabou();
    clicar(achar("button", "Ferramentas"));
    await espera();
    expect(naPasta()).toHaveLength(2 * daHorta.length);
    expect(naPasta()).toEqual(expect.arrayContaining(daHorta));
  });

  it("sair no meio, voltar quando já acabou, e sair de novo", async () => {
    let segue = () => {};
    await pronto({ ...molde, trabalho: async (t) => (await new Promise<void>((r) => (segue = r)), molde.trabalho(t)) });
    await espera();
    clicar(achar("button", "Ferramentas"));
    await espera();
    segue();
    await ate(() => expect(naPasta()).toEqual(daHorta));
    fazer(() => abrirFerramenta(id));
    await acabou();
    clicar(achar("button", "Ferramentas"));
    await espera();
    expect(naPasta()).toEqual(daHorta);
  });

  it("fechar o programa depois de pronto; e no meio, nada fica pela metade", async () => {
    const { mudar } = await pronto();
    await acabou();
    mudar(null);
    apoio.salvador.fecharOPrograma();
    await espera();
    expect(naPasta()).toEqual(daHorta);
  });
});

it("quem salva aos poucos e fecha o programa no meio não deixa nada pela metade", async () => {
  const grupo = await apoio.salvador.abrirGrupo(CASA);
  await grupo.salvar({ nome: "1.jpg", bytes: bytes("1") });
  apoio.salvador.fecharOPrograma();
  expect(naPasta()).toEqual([]);
});
