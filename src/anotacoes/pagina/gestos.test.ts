// O que cada gesto deixa na loja: é o que vai para o arquivo.
import { beforeEach, expect, it, vi } from "vitest";
import { ESCOLHAS_DE_SEMPRE, mudarEscolhas } from "../../configuracoes/escolhas.ts";
import type { Anotacao, Grifo } from "../../contratos/anotacoes.ts";
import type { Quadro } from "../../contratos/pdf.ts";
import { campo } from "../../formulario/para-testes.ts";
import { avisar } from "../../pecas/Aviso.tsx";
import { focoDe } from "../foco.ts";
import { LojaNaMemoria } from "../loja-na-memoria.ts";
import { abrir, ajustar, apagar, comentar, comentarArea, copiarTrecho, desfazer, escrever, escreverNaPagina, fecharCartao, grifar, marcarArea, partesDe, pintar, porNoLugar, refazer } from "./gestos.ts";
import { grifo, leituraDeMentira } from "./para-testes.ts";
import type { ParteDoTrecho } from "./trecho.ts";

vi.mock("../../pecas/Aviso.tsx", async (original) => ({ ...(await original<object>()), avisar: vi.fn() }));

let l: ReturnType<typeof leituraDeMentira>;
const comeca = (...lista: Anotacao[]) => (l = leituraDeMentira(new LojaNaMemoria(lista)));
beforeEach(() => void (comeca(), mudarEscolhas(ESCOLHAS_DE_SEMPRE), vi.mocked(avisar).mockClear()));

const linha = (y: number, x1 = 72, x2 = 200): Quadro => ({ x1, y1: y, x2, y2: y + 12 });
const parte = (pagina: number, texto: string, ...quadros: Quadro[]): ParteDoTrecho => ({ pagina, texto, quadros: quadros.length ? quadros : [linha(700)] });
const lista = () => l.anotacoes.lista() as Grifo[];
const resumo = () => lista().map((a) => [a.tipo === "grifo" ? a.cor : a.tipo, a.pagina, a.trecho, a.comentario]);
const aberta = () => focoDe(l).ler().escrevendo?.id ?? null;

it("grifar e sublinhar guardam o trecho, sem nome de autor", () => {
  grifar(l, [parte(1, "a luz")], "verde");
  grifar(l, [parte(2, "o vento")], "sublinhado");
  expect(resumo()).toEqual([["verde", 1, "a luz", ""], ["sublinhado", 2, "o vento", ""]]);
  expect(lista()[0]).toMatchObject({ autor: "", deFora: false, quadros: [linha(700)] });
  expect("cor" in lista()[1]!).toBe(false);
});

it("grifar por cima: o novo toma o lugar, os comentários se juntam na ordem do texto, e desfazer devolve tudo", () => {
  comeca(
    grifo("depois", { quadros: [linha(660)], comentario: "segundo" }),
    grifo("antes", { quadros: [linha(700)], comentario: "primeiro" }),
    grifo("mudo", { quadros: [linha(680)] }),
    grifo("longe", { quadros: [linha(400)], comentario: "fica" }),
  );
  const era = lista();
  grifar(l, [parte(1, "tudo", linha(700), linha(680), linha(660))], "azul");
  expect(resumo()).toEqual([["amarelo", 1, "A horta", "fica"], ["azul", 1, "tudo", "primeiro\nsegundo"]]);
  desfazer(l);
  expect(lista()).toEqual(era);
  refazer(l);
  expect(lista()).toHaveLength(2);
});

it("encostar na linha de baixo não é estar por cima", () => {
  comeca(grifo("a", { quadros: [linha(688)] }));
  grifar(l, [parte(1, "x", linha(700))], "azul");
  expect(lista()).toHaveLength(2);
});

it("por cima do grifo de outro programa também; o sublinhado dele fica", () => {
  comeca(grifo("g", { deFora: true, comentario: "de fora" }), { ...grifo("s", { deFora: true }), tipo: "sublinhado", cor: undefined } as unknown as Anotacao);
  grifar(l, [parte(1, "x")], "rosa");
  expect(lista().map((a) => a.id === "s" || a.comentario)).toEqual([true, "de fora"]);
});

it("o trecho que atravessa páginas é um grifo em cada uma, e tudo vale para todos", () => {
  grifar(l, [parte(1, "o sol."), parte(2, "O vento")], "lilas");
  const [a, b] = lista();
  expect([a!.pagina, b!.pagina, b!.id]).toEqual([1, 2, a!.id.replace("~1", "~2")]);
  pintar(l, b!.id, "verde");
  abrir(l, a!.id);
  // O cartão fica embaixo do fim do trecho.
  expect(aberta()).toBe(b!.id);
  escrever(l, a!.id, "Olhar");
  expect(resumo()).toEqual([["verde", 1, "o sol.", "Olhar"], ["verde", 2, "O vento", "Olhar"]]);
  apagar(l, a!.id);
  expect(lista()).toEqual([]);
  desfazer(l);
  expect(lista()).toHaveLength(2);
  // Por cima de uma ponta, saem as duas, e o comentário vem uma vez só.
  grifar(l, [parte(2, "O vento seca")], "azul");
  expect(resumo()).toEqual([["azul", 2, "O vento seca", "Olhar"]]);
});

it("comentar não grifa, e nada fica guardado enquanto não se escreve", () => {
  comentar(l, [parte(1, "a luz")]);
  expect([lista(), partesDe(l, aberta()!)]).toMatchObject([[], [{ trecho: "a luz", cor: null }]]);
  escrever(l, aberta()!, "O");
  escrever(l, aberta()!, "Oi");
  expect(resumo()).toEqual([[null, 1, "a luz", "Oi"]]);
  // Um passo só, e não um por letra.
  desfazer(l);
  expect([lista(), l.anotacoes.podeDesfazer()]).toEqual([[], false]);
});

it("o comentário vazio some sozinho; escrever de novo no cartão aberto o traz de volta", () => {
  comentar(l, [parte(1, "a luz")]);
  const id = aberta()!;
  escrever(l, id, "Oi");
  escrever(l, id, "");
  expect(lista()).toEqual([]);
  escrever(l, id, "Outra coisa");
  expect(resumo()).toEqual([[null, 1, "a luz", "Outra coisa"]]);
  escrever(l, id, "  ");
  fecharCartao(l);
  expect([lista(), partesDe(l, id)]).toEqual([[], []]);
});

it("comentar dentro de um grifo é comentar o grifo", () => {
  comeca(grifo("a", { quadros: [linha(700, 72, 300)] }));
  comentar(l, [parte(1, "x", linha(700, 100, 150))]);
  expect(aberta()).toBe("a");
});

it("clicar de novo na mesma cor tira o marca-texto e deixa o comentário; sem comentário, não faz nada", () => {
  comeca(grifo("a", { comentario: "fica" }), grifo("b", { pagina: 2 }));
  pintar(l, "a", "amarelo");
  pintar(l, "b", "amarelo");
  expect(lista().map((a) => a.cor)).toEqual([null, "amarelo"]);
  pintar(l, "a", "sublinhado");
  expect(resumo()[0]).toEqual(["sublinhado", 1, "A horta", "fica"]);
  pintar(l, "a", "sublinhado");
  expect(resumo()[0]).toEqual([null, 1, "A horta", "fica"]);
});

it("as de outro programa se apagam, mas não mudam", () => {
  comeca(grifo("a", { deFora: true, comentario: "dele" }));
  pintar(l, "a", "verde");
  escrever(l, "a", "meu");
  expect(resumo()).toEqual([["amarelo", 1, "A horta", "dele"]]);
  apagar(l, "a");
  expect(lista()).toEqual([]);
});

it("apagar avisa, e o Desfazer do aviso devolve a apagada mesmo depois de outra mudança", () => {
  comeca(grifo("a"), grifo("b", { pagina: 2 }));
  apagar(l, "a");
  const aviso = vi.mocked(avisar).mock.lastCall![0];
  expect([aviso.texto, aviso.acoes![0]!.nome]).toEqual(["Anotação apagada", "Desfazer"]);
  pintar(l, "b", "verde");
  aviso.acoes![0]!.aoClicar();
  expect(lista().map((a) => [a.id, a.cor])).toEqual([["b", "verde"], ["a", "amarelo"]]);
});

it("o Desfazer do aviso devolve a anotação, e não o campo que se preencheu depois", () => {
  l = leituraDeMentira(new LojaNaMemoria([grifo("a")], [campo("nome")]));
  apagar(l, "a");
  l.anotacoes.preencher("nome", ["Rosa"]);
  vi.mocked(avisar).mock.lastCall![0].acoes![0]!.aoClicar();
  expect([lista().map((a) => a.id), l.anotacoes.campos()[0]!.valor]).toEqual([["a"], ["Rosa"]]);
});

it("copiar o trecho: o que atravessa páginas sai emendado", async () => {
  const colado = vi.fn(async (_: string) => {});
  vi.stubGlobal("navigator", { clipboard: { writeText: colado } });
  comeca(grifo("x~1", { trecho: "pela ma-" }), grifo("x~2", { pagina: 2, trecho: "nhã" }));
  await copiarTrecho(l, "x~2");
  expect(colado).toHaveBeenCalledWith("pela manhã");
  vi.unstubAllGlobals();
});

const PEDACO = { pagina: 2, quadro: { x1: 100, y1: 100, x2: 300, y2: 200 } };

it("a área segue as regras do grifo: comentar não pinta, a mesma cor tira a cor, e o comentário vazio não deixa nada", () => {
  comentarArea(l, PEDACO);
  expect(lista()).toEqual([]);
  escrever(l, aberta()!, "A figura");
  expect(lista()).toEqual([expect.objectContaining({ tipo: "area", ...PEDACO, cor: null, comentario: "A figura", autor: "", deFora: false })]);
  pintar(l, aberta()!, "verde");
  pintar(l, aberta()!, "sublinhado");
  expect(lista()[0]!.cor).toBe("verde");
  pintar(l, aberta()!, "verde");
  expect(lista()[0]).toMatchObject({ cor: null, comentario: "A figura" });
  escrever(l, aberta()!, "");
  expect(lista()).toEqual([]);

  comeca();
  marcarArea(l, PEDACO, "rosa");
  expect(lista()).toEqual([expect.objectContaining({ tipo: "area", ...PEDACO, cor: "rosa", comentario: "" })]);
  expect(aberta()).toBeNull();
});

it("escrever na página: a caixa cresce com o texto, tudo num desfazer só, e a vazia não deixa nada", () => {
  escreverNaPagina(l, PEDACO);
  const id = aberta()!;
  fecharCartao(l);
  expect([lista(), l.anotacoes.podeDesfazer()]).toEqual([[], false]);

  escreverNaPagina(l, PEDACO);
  const outro = aberta()!;
  expect(outro).not.toBe(id);
  const maior = { ...PEDACO.quadro, x2: 400 };
  escrever(l, outro, "O", PEDACO.quadro);
  escrever(l, outro, "Oi", maior);
  fecharCartao(l);
  expect(lista()).toEqual([expect.objectContaining({ tipo: "texto", id: outro, pagina: 2, texto: "Oi", quadro: maior })]);
  desfazer(l);
  expect(lista()).toEqual([]);
  refazer(l);

  // Esvaziar o que já existia o apaga, e desfazer devolve inteiro.
  abrir(l, outro);
  escrever(l, outro, "");
  fecharCartao(l);
  expect(lista()).toEqual([]);
  desfazer(l);
  expect(lista()).toEqual([expect.objectContaining({ texto: "Oi", quadro: maior })]);
});

it("mover o que se escreveu: vários toques na seta são um desfazer só, e o de outro programa não se mexe", () => {
  escreverNaPagina(l, PEDACO);
  const id = aberta()!;
  escrever(l, id, "Oi", PEDACO.quadro);
  fecharCartao(l);
  const em = (d: number) => ({ ...PEDACO.quadro, x1: 100 + d, x2: 300 + d });
  for (const d of [10, 20, 30]) porNoLugar(l, id, em(d), "mover 1");
  porNoLugar(l, id, em(90), "mover 2");
  desfazer(l);
  expect(lista()).toEqual([expect.objectContaining({ quadro: em(30) })]);
  desfazer(l);
  expect(lista()).toEqual([expect.objectContaining({ quadro: em(0), texto: "Oi" })]);

  const deFora = { ...(lista()[0] as unknown as Anotacao), id: "f", deFora: true } as Anotacao;
  comeca(deFora);
  porNoLugar(l, "f", em(50));
  expect(l.anotacoes.lista()).toEqual([deFora]);
});

it("o nome das Configurações vai nas anotações novas, e só nelas", () => {
  mudarEscolhas({ nome: "  João Conceição " });
  comeca(grifo("antiga", { quadros: [linha(400)], comentario: "minha", autor: "Rita" }));
  grifar(l, [parte(1, "a luz")], "verde");
  marcarArea(l, { pagina: 2, quadro: linha(100) }, "azul");
  comentar(l, [parte(3, "o vento")]);
  escrever(l, aberta()!, "ver depois");
  expect(lista().map((a) => a.autor)).toEqual(["Rita", "João Conceição", "João Conceição", "João Conceição"]);
  escrever(l, "antiga", "mudei");
  pintar(l, "antiga", "rosa");
  expect(partesDe(l, "antiga")[0]).toMatchObject({ autor: "Rita", comentario: "mudei", cor: "rosa" });
});

it("grifar por cima não troca de quem é o comentário; com comentários de duas pessoas, vale o nome de agora", () => {
  mudarEscolhas({ nome: "João" });
  comeca(grifo("a", { quadros: [linha(700)], comentario: "olhe aqui", autor: "Rita" }), grifo("mudo", { quadros: [linha(680)], autor: "Ana" }));
  grifar(l, [parte(1, "tudo", linha(700), linha(680))], "azul");
  expect(lista()).toMatchObject([{ autor: "Rita", comentario: "olhe aqui" }]);
  comeca(grifo("a", { quadros: [linha(700)], comentario: "um", autor: "Rita" }), grifo("b", { quadros: [linha(680)], comentario: "dois", autor: "Ana" }));
  grifar(l, [parte(1, "tudo", linha(700), linha(680))], "azul");
  expect(lista()).toMatchObject([{ autor: "João", comentario: "um\ndois" }]);
});

it("ajustar muda o trecho, e a cor, o comentário e o código ficam", () => {
  comeca(grifo("a", { comentario: "ver", cor: "rosa" }));
  expect(ajustar(l, "a", [parte(1, "A horta começa", linha(700, 72, 240))])).toBe("a");
  expect(lista()).toMatchObject([{ id: "a", cor: "rosa", comentario: "ver", trecho: "A horta começa", quadros: [linha(700, 72, 240)] }]);
  desfazer(l);
  expect(resumo()).toEqual([["rosa", 1, "A horta", "ver"]]);
});

it("ajustar sem mudar nada não deixa nada por salvar, e o de outro programa não muda", () => {
  comeca(grifo("a"), grifo("f", { pagina: 2, deFora: true }));
  const era = l.anotacoes.lista();
  ajustar(l, "a", [parte(1, "A horta")]);
  ajustar(l, "f", [parte(2, "outro")]);
  expect(l.anotacoes.lista()).toBe(era);
});

it("o trecho ajustado para a outra página vira duas partes, com as respostas e o cartão, e volta a ser uma", () => {
  const resposta = (respondeA: string): Anotacao => ({ tipo: "nota", id: "r", autor: "Ana", criadaEm: "", mudadaEm: "", deFora: true, pagina: 1, texto: "sim", respondeA });
  comeca(grifo("a", { comentario: "ver" }), resposta("a"));
  abrir(l, "a");
  const novo = ajustar(l, "a", [parte(1, "o sol."), parte(2, "O vento")]);
  const trechos = () => l.anotacoes.lista().filter((a) => a.tipo === "grifo").map((a) => [a.id, a.pagina, a.comentario]);
  const respondeA = () => l.anotacoes.lista().find((a) => a.id === "r");
  expect(trechos()).toEqual([["a~1", 1, "ver"], ["a~2", 2, "ver"]]);
  expect([novo, aberta(), respondeA()]).toMatchObject(["a~2", "a~2", { respondeA: "a~1" }]);
  // O começo foi para a página 2: a parte da 1 sai, e a resposta passa para a que fica.
  ajustar(l, "a~1", [parte(2, "O vento seca")]);
  expect([trechos(), aberta(), respondeA()]).toMatchObject([[["a~2", 2, "ver"]], "a~2", { respondeA: "a~2" }]);
  ajustar(l, "a~2", [parte(1, "sol."), parte(2, "O vento")]);
  expect(trechos().map((t) => t[0]).sort()).toEqual(["a~2", "a~3"]);
  for (let i = 0; i < 3; i++) desfazer(l);
  expect([trechos(), respondeA()]).toMatchObject([[["a", 1, "ver"]], { respondeA: "a" }]);
});

it("ajustar por cima de outro grifo junta os comentários; o que já se cruzava fica", () => {
  comeca(
    grifo("a", { quadros: [linha(700)], comentario: "meu" }),
    grifo("cruza", { quadros: [linha(700, 150, 260)], cor: null, comentario: "fica" }),
    grifo("baixo", { quadros: [linha(680)], comentario: "dele" }),
  );
  ajustar(l, "a", [parte(1, "tudo", linha(700, 72, 300), linha(680))]);
  expect(lista().map((a) => [a.id, a.comentario])).toEqual([["a", "meu\ndele"], ["cruza", "fica"]]);
  desfazer(l);
  expect(lista()).toHaveLength(3);
});

it("o só comentado não toma o lugar de um grifo, e sem nada escrito continua fora da loja", () => {
  comeca(grifo("g", { quadros: [linha(680)] }));
  comentar(l, [parte(1, "a luz")]);
  const id = aberta()!;
  ajustar(l, id, [parte(1, "a luz e mais", linha(700), linha(680))]);
  expect([lista().map((a) => a.id), partesDe(l, id)]).toMatchObject([["g"], [{ trecho: "a luz e mais" }]]);
  escrever(l, id, "Oi");
  expect(resumo()).toEqual([["amarelo", 1, "A horta", ""], [null, 1, "a luz e mais", "Oi"]]);
});
