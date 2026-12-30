import { beforeEach, expect, it, vi } from "vitest";
import { mudarEscolhas } from "../../configuracoes/escolhas.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { abrirLoja, podeFecharAJanela } from "../../ponte/loja-no-pdf.ts";
import { oficinaDeMentira } from "../../ponte/oficina.ts";
import { LojaDaAba } from "./loja-da-aba.ts";
import { grifo } from "./para-testes.ts";

let quantos = 0;
/** Uma loja cuja leitura só acaba quando o teste manda. */
function prova() {
  const caminho = `${++quantos}.pdf`;
  const oficina = oficinaDeMentira({ [caminho]: [grifo("do arquivo")] });
  const esperando: { le: () => void; falha: () => void }[] = [];
  const loja = new LojaDaAba(caminho, undefined, (c, s) =>
    new Promise((le, falha) => esperando.push({ le: () => le(abrirLoja(c, s, oficina)), falha: () => falha(new ErroDaOficina("caiu")) })),
  );
  const ids = () => loja.lista().map((a) => a.id);
  const noArquivo = async () => (await oficina.ler(caminho, "")).anotacoes.map((a) => a.id);
  return { loja, ids, noArquivo, le: () => esperando.shift()!.le(), falha: () => esperando.shift()!.falha() };
}

// Quem salva sempre: o leitor grava sozinho. O que muda para quem escolheu "Perguntar" está em perguntar*.test.
beforeEach(() => mudarEscolhas({ salvar: "sempre" }));
it("o que se anota antes de as anotações chegarem se junta às do arquivo, e grava", async () => {
  const p = prova();
  const aviso = vi.fn();
  p.loja.ouvir(aviso);
  p.loja.criar(grifo("cedo"));
  expect([p.loja.estado(), p.loja.falta()]).toEqual(["gravando", true]);
  p.le();
  await p.loja.pronta();
  expect(p.ids()).toEqual(["do arquivo", "cedo"]);
  expect(aviso).toHaveBeenCalled();
  expect(await p.loja.fechar()).toBe(true);
  expect(await p.noArquivo()).toEqual(["do arquivo", "cedo"]);
});

it("o PDF não espera para sempre pelas anotações", async () => {
  const p = prova();
  await p.loja.pronta(10);
  expect([p.ids(), p.loja.semLer()]).toEqual([[], null]);
  p.le();
  await vi.waitFor(() => expect(p.ids()).toEqual(["do arquivo"]));
});

it("não leu: diz por quê, guarda o que se anota e, quando der, põe no arquivo", async () => {
  const p = prova();
  p.falha();
  await p.loja.pronta();
  expect([p.loja.semLer(), p.loja.motivo(), p.loja.estado(), p.loja.falta()]).toEqual(["caiu", "caiu", "nao-aceita", false]);
  p.loja.criar(grifo("sem lugar"));
  expect([p.loja.falta(), await p.loja.fechar()]).toEqual([true, false]);
  const tentou = p.loja.tentarDeNovo();
  p.le();
  expect(await tentou).toBe(true);
  expect([p.loja.semLer(), p.loja.falta()]).toEqual([null, false]);
  expect(await p.noArquivo()).toEqual(["do arquivo", "sem lugar"]);
});

it("a aba que fechou antes de as anotações chegarem não deixa nada aberto", async () => {
  const p = prova();
  const aviso = vi.fn();
  p.loja.ouvir(aviso);
  p.loja.encerrar();
  p.le();
  await p.loja.pronta();
  await new Promise((r) => setTimeout(r, 5));
  expect(aviso).not.toHaveBeenCalled();
});

it("sair da tela grava o que falta; largar, não", async () => {
  const [um, dois] = [prova(), prova()];
  for (const p of [um, dois]) (p.le(), await p.loja.pronta(), p.loja.criar(grifo("nova")));
  um.loja.encerrar();
  dois.loja.largar();
  dois.loja.encerrar();
  await vi.waitFor(async () => expect(await um.noArquivo()).toEqual(["do arquivo", "nova"]));
  expect(await dois.noArquivo()).toEqual(["do arquivo"]);
});

it("fechar a janela com algo escrito que nem loja tem: tenta de novo e, se não dá, a janela fica", async () => {
  const p = prova();
  p.falha();
  await p.loja.pronta();
  expect(await podeFecharAJanela()).toBe(true);
  p.loja.criar(grifo("sem lugar"));
  const [primeira] = [podeFecharAJanela(), await new Promise((r) => setTimeout(r, 5))];
  p.falha();
  expect(await primeira).toBe(false);
  const segunda = podeFecharAJanela();
  await new Promise((r) => setTimeout(r, 5));
  p.le();
  expect(await segunda).toBe(true);
  expect(await p.noArquivo()).toEqual(["do arquivo", "sem lugar"]);
});

it("quem vai ler o PDF do disco espera pelo que falta, ainda que as anotações nem tenham chegado", async () => {
  const p = prova();
  // Sem nada por gravar, não se espera por elas.
  expect(await p.loja.gravarJa()).toBe(true);
  p.loja.criar(grifo("cedo"));
  const gravou = p.loja.gravarJa();
  p.le();
  expect(await gravou).toBe(true);
  expect(await p.noArquivo()).toEqual(["do arquivo", "cedo"]);
});
