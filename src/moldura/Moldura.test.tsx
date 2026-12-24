import { beforeEach, expect, it, vi } from "vitest";
import { LojaNaMemoria } from "../anotacoes/loja-na-memoria.ts";
import type { PdfAberto } from "../contratos/pdf.ts";
import type { Encaixe, Leitura } from "../encaixes/index.ts";
import { avisar, tirarAviso } from "../pecas/Aviso.tsx";
import { BotaoDeBarra } from "../pecas/Botao.tsx";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco, procurar } from "../pecas/para-testes.tsx";
import { abas, abrirPdf, ativarAba, esvaziarAbas, INICIO } from "./abas.ts";
import { Moldura } from "./Moldura.tsx";
import { QuadroDaLeitura, usarPaineis } from "./QuadroDaLeitura.tsx";

const imprimir = vi.fn();
const chamadas = vi.hoisted(() => ({ encaixes: [] as Encaixe[] }));
// Sem ler o arquivo de verdade: ele traz os encaixes do programa inteiro, e os que usam o QuadroDaLeitura o carregariam antes desta troca.
vi.mock("../encaixes/index.ts", () => ({
  encaixesDe: (onde: Encaixe["onde"]) => chamadas.encaixes.filter((e) => e.onde === onde).sort((a, b) => a.ordem - b.ordem),
}));

function BotaoDoPainel() {
  const paineis = usarPaineis();
  return <BotaoDeBarra nome="Anotações" ligado={paineis.aberto("anotacoes")} onClick={() => paineis.alternar("anotacoes")} />;
}

chamadas.encaixes = [
  { onde: "tela", id: "inicio", ordem: 10, nome: "Início", icone: "inicio", Componente: () => <p>Os recentes</p> },
  { onde: "tela", id: "configuracoes", ordem: 90, nome: "Configurações", noPe: true, Componente: () => <p>As escolhas</p> },
  { onde: "lateral", id: "pastas", ordem: 10, Componente: ({ fina }) => <p>{fina ? "pastas finas" : "pastas largas"}</p> },
  { onde: "barra", id: "voltar", ordem: 20, zona: "fazer", Componente: () => <button type="button">Segundo</button> },
  { onde: "barra", id: "grifar", ordem: 10, zona: "fazer", Componente: ({ leitura }) => <button type="button">Grifar {leitura.nome}</button> },
  { onde: "barra", id: "anotacoes", ordem: 10, zona: "ver", Componente: BotaoDoPainel },
  {
    onde: "painel",
    id: "anotacoes",
    ordem: 10,
    lado: "direita",
    Componente: ({ fechar }) => (
      <button type="button" onClick={fechar}>
        Fechar o painel
      </button>
    ),
  },
  { onde: "mais", id: "imprimir", ordem: 110, rotulo: "Imprimir", atalho: "Ctrl+P", aoClicar: imprimir },
  { onde: "mais", id: "reconhecer", ordem: 210, rotulo: "Reconhecer o texto", aparece: (l) => l.escaneado, aoClicar: () => {} },
  { onde: "mais", id: "info", ordem: 410, rotulo: "Informações do PDF", aoClicar: () => {} },
  {
    onde: "ferramenta",
    id: "dividir",
    ordem: 10,
    grupo: "organizar",
    nome: "Dividir",
    noMenu: "Dividir em partes",
    Componente: ({ arquivo }) => <p>Dividindo {arquivo}</p>,
  },
];

const leitura = (nome: string): Leitura => ({
  caminho: `C:\\${nome}.pdf`,
  nome,
  pdf: { paginas: 6 } as PdfAberto,
  anotacoes: new LojaNaMemoria(),
  escaneado: false,
});
const mostrarPrograma = () => mostrar(<Moldura pdf={(aba) => <QuadroDaLeitura leitura={leitura(aba.nome)} onde={0.3} />} />);
const naTela = () => [...document.querySelectorAll("[role=tabpanel]:not([inert])")].map((x) => x.textContent).join();
const aba = (nome: string) => achar("tab", nome);

beforeEach(() => {
  esvaziarAbas();
  imprimir.mockClear();
});

it("a barra lateral mostra as telas dos encaixes e troca entre elas", () => {
  mostrarPrograma();
  expect(naTela()).toContain("Os recentes");
  expect(naTela()).toContain("pastas largas");
  expect(achar("button", "Início").getAttribute("aria-current")).toBe("page");
  clicar(achar("button", "Configurações"));
  expect(naTela()).toContain("As escolhas");
  clicar(achar("button", "Recolher a barra lateral"));
  expect(naTela()).toContain("pastas finas");
  clicar(achar("button", "Abrir a barra lateral"));
});

it("a leitura mostra os botões na zona e na ordem pedidas", () => {
  mostrarPrograma();
  fazer(() => abrirPdf("C:\\horta.pdf", "horta"));
  const [fazerZona, , ver] = document.querySelector("[role=toolbar]")!.children;
  expect([...fazerZona!.children].map((x) => x.textContent)).toEqual(["Grifar horta", "Segundo"]);
  expect([...ver!.querySelectorAll("button")].map((x) => x.getAttribute("aria-label"))).toEqual(["Anotações", "Mais"]);
});

it("um botão da barra abre e fecha o painel dele", () => {
  mostrarPrograma();
  fazer(() => abrirPdf("C:\\horta.pdf", "horta"));
  clicar(achar("button", "Anotações"));
  expect(achar("button", "Anotações").getAttribute("aria-pressed")).toBe("true");
  clicar(achar("button", "Fechar o painel"));
  expect(procurar("button", "Fechar o painel")).toBeUndefined();
});

it("o Mais esconde o que não serve, separa os assuntos e leva o PDF para a ferramenta", () => {
  mostrarPrograma();
  fazer(() => abrirPdf("C:\\horta.pdf", "horta"));
  clicar(achar("button", "Mais"));
  const menu = achar("menu", "Mais");
  expect([...menu.querySelectorAll("[role=menuitem] > span:first-child, hr")].map((x) => x.textContent || "—")).toEqual([
    "Imprimir",
    "—",
    "Ferramentas",
    "—",
    "Informações do PDF",
  ]);
  clicar(achar("menuitem", "Ferramentas"));
  clicar(achar("menuitem", "Dividir em partes"));
  expect(naTela()).toBe("Dividindo C:\\horta.pdf");
  expect(abas().ativa).toBe(INICIO);
});

it("o atalho de um item do Mais vale só para o PDF que está na frente", () => {
  mostrarPrograma();
  fazer(() => abrirPdf("C:\\a.pdf", "a"));
  fazer(() => abrirPdf("C:\\b.pdf", "b"));
  apertar("Ctrl+p");
  expect(imprimir).toHaveBeenCalledTimes(1);
  expect(imprimir.mock.calls[0]![0].nome).toBe("b");
  apertar("Ctrl+1");
  apertar("Ctrl+p");
  expect(imprimir).toHaveBeenCalledTimes(1);
});

it("as abas pelo teclado: Ctrl+Tab, Ctrl+número, Ctrl+W, Ctrl+Shift+T e mudar de lugar", () => {
  mostrarPrograma();
  fazer(() => ["a", "b", "c"].forEach((n) => abrirPdf(`C:\\${n}.pdf`, n)));
  const ordem = () => abas().pdfs.map((p) => p.nome).join("");
  apertar("Ctrl+Tab");
  expect(aba("Início").getAttribute("aria-selected")).toBe("true");
  apertar("Ctrl+Shift+Tab");
  apertar("Ctrl+2");
  expect(aba("a").getAttribute("aria-selected")).toBe("true");
  apertar("Ctrl+Shift+PageDown");
  expect(ordem()).toBe("bac");
  apertar("Ctrl+w");
  expect(ordem()).toBe("bc");
  apertar("Ctrl+Shift+T");
  expect(ordem()).toBe("bac");
});

it("dentro das abas, as setas andam, e o Delete fecha sem perder o foco", () => {
  mostrarPrograma();
  fazer(() => ["a", "b", "c"].forEach((n) => abrirPdf(`C:\\${n}.pdf`, n)));
  fazer(() => aba("c").focus());
  apertar("ArrowLeft");
  expect(nomeDoFoco()).toBe("b");
  expect(aba("c").getAttribute("aria-selected")).toBe("true");
  apertar("Delete");
  expect(nomeDoFoco()).toBe("c");
  expect(abas().pdfs.map((p) => p.nome)).toEqual(["a", "c"]);
});

it("na lista das abas só há abas: o Fechar é um botão ao lado dela, com o nome do PDF", () => {
  mostrarPrograma();
  fazer(() => ["a", "b"].forEach((n) => abrirPdf(`C:\\${n}.pdf`, n)));
  const lista = document.querySelector("[role=tablist]")!;
  const dela = lista.getAttribute("aria-owns")!.split(" ").map((id) => document.getElementById(id)!);
  expect(lista.childElementCount).toBe(0);
  expect(dela.map((x) => [x.getAttribute("role"), x.textContent])).toEqual([["tab", "Início"], ["tab", "a"], ["tab", "b"]]);
  clicar(achar("button", "Fechar b"));
  expect(abas().pdfs.map((p) => p.nome)).toEqual(["a"]);
});

it("a janela tem o nome do que está na frente: é o que dizem a barra de tarefas e o leitor de tela", () => {
  mostrarPrograma();
  expect(document.title).toBe("Apud PDF Reader");
  fazer(() => abrirPdf("C:\\Receitas.pdf", "Receitas"));
  expect(document.title).toBe("Receitas - Apud PDF Reader");
  fazer(() => ativarAba(INICIO));
  expect(document.title).toBe("Apud PDF Reader");
});

it("a aba guarda o que estava aberto nela e onde estava o foco", () => {
  mostrarPrograma();
  fazer(() => abrirPdf("C:\\a.pdf", "a"));
  clicar(achar("button", "Anotações"));
  fazer(() => achar("button", "Fechar o painel").focus());
  apertar("Ctrl+1");
  expect(procurar("button", "Fechar o painel")).toBeUndefined();
  fazer(() => ativarAba(abas().pdfs[0]!.id));
  expect(nomeDoFoco()).toBe("Fechar o painel");
});

it("o + e o Ctrl+O escolhem um PDF e o abrem", async () => {
  mostrarPrograma();
  apertar("Ctrl+o");
  await vi.waitFor(() => expect(abas().pdfs).toHaveLength(1));
  expect(naTela()).toContain("Grifar horta.pdf");
});

it("o aviso do que deu certo some quando a pessoa vai a outro lugar; o que não foi gravado continua", () => {
  mostrarPrograma();
  fazer(() => abrirPdf("C:\\horta.pdf", "horta"));
  const avisos = () => document.querySelector("[role=tabpanel] ~ div")!.textContent;
  const salvo = () => fazer(() => void avisar({ texto: "Salvo: horta (cópia).pdf", passa: true, acoes: [{ nome: "Abrir", aoClicar: () => {} }] }));
  salvo();
  fazer(() => abrirPdf("C:\\horta.pdf", "horta"));
  expect(avisos()).toContain("Salvo");
  fazer(() => ativarAba(INICIO));
  expect(avisos()).toBe("");
  salvo();
  clicar(achar("button", "Configurações"));
  expect(avisos()).toBe("");
  // Quem troca de aba e avisa logo depois ("Agora você está na cópia") não perde o aviso.
  fazer(() => {
    ativarAba(abas().pdfs[0]!.id);
    avisar({ id: "logo", texto: "Salvo. Agora você está na cópia.", passa: true, acoes: [{ nome: "Mostrar na pasta", aoClicar: () => {} }] });
  });
  expect(avisos()).toContain("Agora você está na cópia");
  fazer(() => void avisar({ id: "nao", texto: "Não gravou", naoGravou: true }));
  fazer(() => ativarAba(INICIO));
  expect(avisos()).toBe("Não gravou");
  fazer(() => tirarAviso("nao"));
});
