import { beforeEach, expect, it, vi } from "vitest";
import { ErroAoSalvar } from "../../ponte/salvar.ts";
import { apoioDeMentira, bytes, escolhido, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { Sessao } from "./sessao.ts";
import { ErroDaFerramenta, type Feito, type Molde, type Trabalho } from "./tipos.ts";

const CASA = "C:\\Casa\\";
const DISCO = {
  [`${CASA}Horta.pdf`]: "6",
  [`${CASA}Contrato.pdf`]: "2",
  [`${CASA}Banco.pdf`]: "senha:abc:3",
  [`${CASA}Ruim.pdf`]: "x",
};
type Opcoes = { letra: string };
type DaPalavra = Trabalho<Opcoes>;

let apoio: ApoioDeMentira;
beforeEach(() => {
  apoio = apoioDeMentira(DISCO);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const molde = (mais: Partial<Molde<Opcoes>> = {}): Molde<Opcoes> => ({
  aceita: { tipo: "pdf", varios: true },
  opcoes: { letra: "a" },
  frases: { botao: "Converter em Word", espera: "Convertendo…", falha: "Não deu para converter", abrir: "Abrir no Word" },
  selo: "word",
  saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => a.nome.replace(".pdf", ".docx")), resumo: `${arquivos.length} arquivos do Word` }),
  trabalho: async ({ arquivos }) => ({ arquivos: arquivos.map((a) => bytes(a.nome)) }),
  ...mais,
});
const nova = (mais?: Partial<Molde<Opcoes>>) => new Sessao(molde(mais), apoio);
const por = async (sessao: Sessao<Opcoes>, ...nomes: string[]) => {
  sessao.receber(nomes.map((n) => escolhido(CASA + n)));
  await vi.waitFor(() => expect(sessao.estado.arquivos.every((a) => a.estado !== "lendo")).toBe(true));
  await vi.waitFor(() => !sessao.preparo().arquivos.length || expect(sessao.estado.destino).not.toBeNull());
};
const nomes = (sessao: Sessao<Opcoes>) => sessao.estado.arquivos.map((a) => a.nome);
const salvos = () => [...apoio.salvador.arquivos.keys()];

/** Uma ferramenta que espera a ordem do teste para terminar. */
function comRedea() {
  let solta!: (feito: Feito) => void;
  let quebra!: (erro: Error) => void;
  let dado!: DaPalavra;
  const trabalho = vi.fn((t: DaPalavra) => {
    dado = t;
    return new Promise<Feito>((certo, errado) => ((solta = certo), (quebra = errado)));
  });
  return { trabalho, soltar: (f: Feito) => solta(f), quebrar: (e: Error) => quebra(e), dado: () => dado };
}

it("um arquivo com problema não derruba os outros, e o trabalho só recebe os que servem", async () => {
  const s = nova();
  await por(s, "Horta.pdf", "Banco.pdf", "Ruim.pdf", "Sumiu.pdf", "Contrato.pdf");
  expect(s.estado.arquivos.map((a) => a.estado)).toEqual(["pronto", "pede-senha", "estragado", "sumiu", "pronto"]);
  await s.comecar();
  expect(s.estado.fase).toBe("pronto");
  expect(salvos()).toEqual(["Horta.docx", "Contrato.docx"]);
  expect(s.estado.feito).toMatchObject({ resumo: "2 arquivos do Word", legenda: "Salvos em C: › Casa" });
});

it("a senha certa faz o arquivo valer, e vai para o trabalho; a errada diz que está errada", async () => {
  const trabalho = vi.fn(molde().trabalho);
  const s = nova({ trabalho });
  await por(s, "Banco.pdf");
  expect(s.podeIr()).toBe(false);
  const { id } = s.estado.arquivos[0]!;
  s.darSenha(id, "xyz");
  await vi.waitFor(() => expect(s.estado.arquivos[0]!.estado).toBe("senha-errada"));
  s.darSenha(id, "abc");
  await vi.waitFor(() => expect(s.podeIr()).toBe(true));
  await s.comecar();
  expect(trabalho.mock.calls[0]![0].arquivos[0]).toMatchObject({ senha: "abc", total: 3, paginas: [1, 2, 3] });
});

it("o mesmo arquivo não entra duas vezes, a não ser quando a ordem importa", async () => {
  const s = nova();
  await por(s, "Horta.pdf", "Horta.pdf");
  await por(s, "Horta.pdf");
  expect(nomes(s)).toEqual(["Horta.pdf"]);
  const juntar = nova({ aceita: { tipo: "pdf", varios: true, ordem: true } });
  await por(juntar, "Horta.pdf", "Horta.pdf");
  expect(nomes(juntar)).toHaveLength(2);
});

it("só aceita o tipo dela; a de um arquivo só fica com o último", async () => {
  const s = nova({ aceita: { tipo: "pdf" } });
  expect(s.receber([{ caminho: "C:\\foto.png", nome: "foto.png" }])).toBe(false);
  await por(s, "Horta.pdf");
  await por(s, "Contrato.pdf");
  expect(nomes(s)).toEqual(["Contrato.pdf"]);
  expect(s.estado.destino!.nomes).toEqual(["Contrato.docx"]);
});

it("muda de lugar e tira, e o nome acompanha", async () => {
  const s = nova({ saida: ({ arquivos }) => ({ nomes: [`${arquivos[0]!.nome} junto.pdf`] }) });
  await por(s, "Horta.pdf", "Contrato.pdf");
  s.mover(s.estado.arquivos[1]!.id, 0);
  expect(nomes(s)).toEqual(["Contrato.pdf", "Horta.pdf"]);
  await vi.waitFor(() => expect(s.estado.destino!.nomes).toEqual(["Contrato.pdf junto.pdf"]));
  s.tirar(s.estado.arquivos[0]!.id);
  expect(nomes(s)).toEqual(["Horta.pdf"]);
  s.tirar(s.estado.arquivos[0]!.id);
  await vi.waitFor(() => expect(s.estado.destino).toBeNull());
});

it("só algumas páginas: escrever e clicar são a mesma coisa", async () => {
  const trabalho = vi.fn(molde().trabalho);
  const s = nova({ trabalho, paginas: true });
  await por(s, "Horta.pdf");
  s.mudarQuais("algumas");
  expect(s.podeIr()).toBe(false);
  s.escrever("1-3, 6");
  s.alternarPagina(2);
  s.alternarPagina(5);
  expect(s.estado.escritas).toBe("1, 3, 5-6");
  s.escrever("9");
  expect(s.podeIr()).toBe(false);
  s.escrever("4, 2");
  await s.comecar();
  expect(trabalho.mock.calls[0]![0].arquivos[0]!.paginas).toEqual([2, 4]);
  expect(s.estado.andamento.total).toBe(2);
});

it("o nome já usado ganha um número, na tela e no disco, e vale o nome que a pessoa escolheu", async () => {
  apoio = apoioDeMentira(DISCO, ["Horta.docx"]);
  const s = nova();
  await por(s, "Horta.pdf");
  expect(s.estado.destino!.nomes).toEqual(["Horta (2).docx"]);
  await s.comecar();
  expect(s.estado.feito).toMatchObject({ resumo: "Horta (2).docx", legenda: "Salvo em C: › Casa" });
  const outra = nova();
  await por(outra, "Horta.pdf");
  await outra.mudarDestino();
  expect(outra.estado.destino!.nomes).toEqual(["Outro nome.docx"]);
  await outra.comecar();
  expect(outra.estado.feito!.resumo).toBe("Outro nome.docx");
});

it("imagens são salvas, e não salvos", async () => {
  const s = nova({ saida: () => ({ nomes: ["1.png", "2.png"], resumo: "2 imagens" }), trabalho: async () => ({ arquivos: [bytes("a"), bytes("b")] }) });
  await por(s, "Horta.pdf");
  await s.comecar();
  expect(s.estado.feito).toMatchObject({ resumo: "2 imagens", legenda: "Salvas em C: › Casa" });
});

it("anda só para a frente e nunca passa do total", async () => {
  const r = comRedea();
  const s = nova({ trabalho: r.trabalho });
  await por(s, "Horta.pdf", "Contrato.pdf");
  const fim = s.comecar();
  expect(s.estado.andamento).toEqual({ prontas: 0, total: 8, contando: false });
  r.dado().andar(0);
  expect(s.estado.andamento.contando).toBe(true);
  r.dado().andar(3);
  r.dado().andar(2);
  expect(s.estado.andamento.prontas).toBe(3);
  r.dado().andar(99);
  expect(s.estado.andamento.prontas).toBe(8);
  r.soltar({ arquivos: [bytes("a"), bytes("b")] });
  await fim;
  expect(s.estado.fase).toBe("pronto");
});

it("cancelar volta na hora com tudo como estava, avisa a ferramenta e não deixa arquivo", async () => {
  const r = comRedea();
  const s = nova({ trabalho: r.trabalho });
  await por(s, "Horta.pdf");
  s.mudarOpcoes({ letra: "b" });
  const fim = s.comecar();
  s.cancelar();
  expect(r.dado().parar.aborted).toBe(true);
  expect(s.estado).toMatchObject({ fase: "escolher", opcoes: { letra: "b" } });
  // A ferramenta não ouviu e terminou assim mesmo: o resultado se perde.
  r.soltar({ arquivos: [bytes("a")] });
  r.dado().andar(5);
  await fim;
  expect(s.estado.fase).toBe("escolher");
  expect(s.estado.andamento.prontas).toBe(0);
  expect(salvos()).toEqual([]);
});

it("cancelar no meio de salvar vários desfaz os que já tinham entrado", async () => {
  const s = nova();
  await por(s, "Horta.pdf", "Contrato.pdf");
  const { salvar } = apoio.salvador;
  apoio.salvador.salvar = (pasta, lista, parar) => {
    const [um, dois] = lista;
    // A pessoa cancela bem quando o segundo vai ser gravado.
    return salvar(pasta, [um!, { ...dois!, get bytes() { return s.cancelar(), dois!.bytes; } }], parar);
  };
  await s.comecar();
  expect(s.estado.fase).toBe("escolher");
  expect(salvos()).toEqual([]);
});

it("não deu certo: a frase da ferramenta aparece; tentar de novo não perde as opções", async () => {
  const trabalho = vi.fn(molde().trabalho).mockRejectedValueOnce(new ErroDaFerramenta("O PDF não tem texto."));
  const s = nova({ trabalho });
  await por(s, "Horta.pdf");
  s.mudarOpcoes({ letra: "z" });
  await s.comecar();
  expect(s.estado).toMatchObject({ fase: "erro", falha: { frase: "O PDF não tem texto.", mudarResolve: false } });
  await s.comecar();
  expect(s.estado.fase).toBe("pronto");
  expect(trabalho.mock.calls[1]![0].opcoes).toEqual({ letra: "z" });
});

it("um erro que ninguém previu não mostra palavras de programa", async () => {
  const s = nova({ trabalho: async () => Promise.reject(new TypeError("x is undefined")) });
  await por(s, "Horta.pdf");
  await s.comecar();
  expect(s.estado.falha!.frase).toBe("Nada foi salvo, e o original continua como estava.");
});

it("a pasta não deixou gravar: trocar de pasta e tentar de novo não refaz o trabalho", async () => {
  const trabalho = vi.fn(molde().trabalho);
  const s = nova({ trabalho });
  await por(s, "Horta.pdf");
  const { salvar } = apoio.salvador;
  apoio.salvador.salvar = async () => Promise.reject(new ErroAoSalvar("so-leitura", "Horta.docx"));
  await s.comecar();
  expect(s.estado.falha).toEqual({ frase: "A pasta C: › Casa não deixa gravar. Escolha outra em “Mudar…”.", mudarResolve: true });
  apoio.salvador.salvar = salvar;
  await s.mudarDestino();
  await s.comecar();
  expect(s.estado.feito!.resumo).toBe("Outro nome.docx");
  expect(trabalho).toHaveBeenCalledTimes(1);
});

it("a ferramenta que devolve menos arquivos do que prometeu não salva nada", async () => {
  const s = nova({ trabalho: async () => ({ arquivos: [bytes("a")] }) });
  await por(s, "Horta.pdf", "Contrato.pdf");
  await s.comecar();
  expect(s.estado.fase).toBe("erro");
  expect(salvos()).toEqual([]);
});

it("abre ao terminar, se a pessoa deixou marcado: o PDF aqui, o resto no programa dele", async () => {
  const abrir = vi.spyOn(apoio.salvador, "abrir");
  const s = nova({ abrirAoTerminar: "Abrir no Word ao terminar" });
  await por(s, "Horta.pdf");
  await s.comecar();
  expect(abrir).toHaveBeenCalledWith(s.estado.feito!.salvos[0]!.caminho);
  const semAbrir = nova({ abrirAoTerminar: "Abrir no Word ao terminar" });
  await por(semAbrir, "Horta.pdf");
  semAbrir.mudarAbrirNoFim(false);
  await semAbrir.comecar();
  expect(abrir).toHaveBeenCalledTimes(1);
  const pdf = nova({ saida: () => ({ nomes: ["Horta menor.pdf"] }), trabalho: async () => ({ arquivos: [bytes("6")] }) });
  await por(pdf, "Horta.pdf");
  await pdf.comecar();
  await pdf.abrir();
  expect(apoio.abertosAqui).toEqual(["Horta menor.pdf"]);
});

it("um PDF novo depois de pronto começa outra vez; durante o trabalho, ele não se mete", async () => {
  const r = comRedea();
  const s = nova({ trabalho: r.trabalho });
  await por(s, "Horta.pdf");
  const fim = s.comecar();
  expect(s.receber([escolhido(`${CASA}Contrato.pdf`)])).toBe(false);
  r.soltar({ arquivos: [bytes("a")] });
  await fim;
  await por(s, "Contrato.pdf");
  expect(s.estado.fase).toBe("escolher");
  expect(nomes(s)).toEqual(["Contrato.pdf"]);
});

it("não deixa PDF aberto depois que acaba, nem muitos ao mesmo tempo", async () => {
  const antes = motorDeMentira.abertos;
  for (let i = 0; i < 8; i++) apoio.disco.set(`${CASA}${i}.pdf`, "1");
  const s = nova();
  await por(s, ...Array.from({ length: 8 }, (_, i) => `${i}.pdf`));
  expect(motorDeMentira.abertos - antes).toBeLessThanOrEqual(3);
  s.fechar();
  await vi.waitFor(() => expect(motorDeMentira.abertos).toBe(antes));
});

it("o PDF que está aberto numa aba já chega com a senha dela; e a que não serve mais se pede", async () => {
  apoio.senhaDe = (caminho) => (caminho.endsWith("Banco.pdf") ? "abc" : undefined);
  const s = nova();
  await por(s, "Banco.pdf", "Horta.pdf");
  expect(s.estado.arquivos).toMatchObject([
    { estado: "pronto", temSenha: true, senha: "abc" },
    { estado: "pronto", senha: undefined },
  ]);
  apoio.senhaDe = () => "velha";
  const outra = nova();
  await por(outra, "Banco.pdf");
  expect(outra.estado.arquivos).toMatchObject([{ estado: "senha-errada", senha: undefined }]);
});

it("com a senha no painel, o arquivo trancado já conta, e ela se confere quando a pessoa aperta o botão", async () => {
  const trabalho = vi.fn(async ({ arquivos }: DaPalavra) => ({ arquivos: arquivos.map((a) => bytes(a.nome)) }));
  const s = nova({ aceita: { tipo: "pdf" }, senhaNoPainel: (o) => o.letra, podeIr: ({ opcoes }) => !!opcoes.letra, esquecer: { letra: "" }, trabalho });
  await por(s, "Banco.pdf");
  expect(s.preparo().arquivos).toMatchObject([{ estado: "pede-senha", paginas: 0 }]);
  expect(s.estado.destino?.nomes).toEqual(["Banco.docx"]);
  expect(s.podeIr()).toBe(false);
  s.mudarOpcoes({ letra: "ABC" });
  await s.comecar();
  expect(s.estado).toMatchObject({ fase: "escolher", opcoes: { letra: "ABC" }, arquivos: [{ estado: "senha-errada" }] });
  expect(trabalho).not.toHaveBeenCalled();
  s.mudarOpcoes({ letra: "abc" });
  await s.comecar();
  expect(s.estado).toMatchObject({ fase: "pronto", opcoes: { letra: "" } });
  expect(trabalho.mock.lastCall![0].arquivos).toMatchObject([{ senha: "abc", total: 3 }]);
  // Trocar a senha certa por outra faz conferir de novo.
  await por(s, "Banco.pdf");
  s.mudarOpcoes({ letra: "abc" });
  await s.darSenha(s.estado.arquivos[0]!.id, "abc");
  s.mudarOpcoes({ letra: "abcd" });
  await s.comecar();
  expect(s.estado).toMatchObject({ fase: "escolher", arquivos: [{ estado: "senha-errada" }] });
});

it("o que é de esquecer some quando o arquivo é outro; o que não é, fica", async () => {
  const s = new Sessao({ ...molde({ aceita: { tipo: "pdf" } }), opcoes: { letra: "", ver: false }, esquecer: { letra: "" } } as never, apoio) as unknown as Sessao<{ letra: string; ver: boolean }>;
  await por(s as never, "Horta.pdf");
  s.mudarOpcoes({ letra: "segredo", ver: true });
  await por(s as never, "Contrato.pdf");
  expect(s.estado.opcoes).toEqual({ letra: "", ver: true });
});

it("quando a resposta de podeIr muda sozinha, a tela fica sabendo; e ninguém ouve depois de fechar", () => {
  let avisar!: () => void;
  const parar = vi.fn();
  const s = nova({ quandoMudar: (aviso) => ((avisar = aviso), parar) });
  const ouvinte = vi.fn();
  s.loja.ouvir(ouvinte);
  avisar();
  expect(ouvinte).toHaveBeenCalledOnce();
  s.fechar();
  expect(parar).toHaveBeenCalledOnce();
});

it("se o arquivo não se abre sozinho no fim, fica anotado até a tela contar", async () => {
  const s = nova({ abrirAoTerminar: "Abrir no Word ao terminar" });
  await por(s, "Horta.pdf");
  vi.spyOn(apoio.salvador, "abrir").mockRejectedValueOnce(new ErroAoSalvar("sem-programa", "Horta.docx"));
  await s.comecar();
  await vi.waitFor(() => expect(s.estado.naoAbriu?.erro).toMatchObject({ motivo: "sem-programa" }));
  expect(s.estado.fase).toBe("pronto");
  s.jaSabe();
  expect(s.estado.naoAbriu).toBeNull();
});

it("o PDF inteiro: conta as páginas da oficina, e o trabalho recebe o remontado e o que se perdeu", async () => {
  apoio.oficina = { ler: async () => ({ paginas: 8 }) as never, remontar: async () => ({ pdf: bytes("8"), perdidas: [3] }) };
  const trabalho = vi.fn(async ({ arquivos }: DaPalavra) => ({ arquivos: [new Uint8Array(await arquivos[0]!.ler())] }));
  const s = nova({ inteiro: true, trabalho });
  await por(s, "Horta.pdf");
  expect(s.estado.arquivos[0]!.paginas).toBe(8);
  await s.comecar();
  expect(trabalho.mock.calls[0]![0].arquivos[0]).toMatchObject({ total: 8, perdidas: [3] });
  expect(await apoio.salvador.arquivos.get("Horta.docx")!.text()).toBe("8");
  // As outras ferramentas nem perguntam à oficina.
  const outra = nova();
  await por(outra, "Horta.pdf");
  expect(outra.estado.arquivos[0]!.paginas).toBe(6);
});

it("sair da ferramenta depois de pronto não apaga o que foi entregue aos poucos", async () => {
  const s = nova({
    aosPoucos: true,
    trabalho: async ({ arquivos, entregar }) => {
      for (const a of arquivos) await entregar(bytes(a.nome));
      return { arquivos: [] };
    },
  });
  await por(s, "Horta.pdf", "Contrato.pdf");
  await s.comecar();
  expect(s.estado.fase).toBe("pronto");
  s.fechar();
  await new Promise((r) => setTimeout(r, 20));
  expect(salvos()).toEqual(["Horta.docx", "Contrato.docx"]);
});

it("dois lugares: dois de uma vez ocupam os dois; um só vai para o vazio, para o apontado ou, sem vazio, para o segundo", async () => {
  const s = nova({ aceita: { tipo: "pdf", lugares: ["O antigo", "O novo"] } });
  const ocupados = () => s.estado.arquivos.map((a) => [a.lugar, a.nome]);
  s.receber([escolhido(`${CASA}Horta.pdf`)], 1);
  expect(ocupados()).toEqual([[1, "Horta.pdf"]]);
  await por(s, "Contrato.pdf");
  expect(ocupados()).toEqual([
    [0, "Contrato.pdf"],
    [1, "Horta.pdf"],
  ]);
  await por(s, "Banco.pdf");
  expect(ocupados()).toEqual([
    [0, "Contrato.pdf"],
    [1, "Banco.pdf"],
  ]);
  s.receber([escolhido(`${CASA}Horta.pdf`)], 0);
  expect(ocupados()).toEqual([
    [0, "Horta.pdf"],
    [1, "Banco.pdf"],
  ]);
  s.trocarDeLugar();
  expect(ocupados()).toEqual([
    [0, "Banco.pdf"],
    [1, "Horta.pdf"],
  ]);
  s.tirar(s.estado.arquivos[0]!.id);
  s.trocarDeLugar();
  expect(ocupados()).toEqual([[0, "Horta.pdf"]]);
  await por(s, "Contrato.pdf", "Banco.pdf", "Ruim.pdf");
  expect(ocupados()).toEqual([
    [0, "Contrato.pdf"],
    [1, "Banco.pdf"],
  ]);
  // O trabalho recebe os dois na ordem dos lugares, ainda que tenham chegado na outra.
  await vi.waitFor(() => expect(s.estado.arquivos[1]!.estado).toBe("pede-senha"));
  await s.darSenha(s.estado.arquivos[1]!.id, "abc");
  s.trocarDeLugar();
  expect(s.preparo().arquivos.map((a) => a.nome)).toEqual(["Banco.pdf", "Contrato.pdf"]);
});

it("quem não faz arquivo não prevê nome, não grava nada, e o que achou se mostra uma vez; depois, as escolhas continuam lá", async () => {
  const mostrarAqui = vi.fn();
  const s = nova({ aceita: { tipo: "pdf", lugares: ["O antigo", "O novo"] }, saida: () => ({ nomes: [] }), trabalho: async () => ({ arquivos: [], mostrarAqui }) });
  s.receber([escolhido(`${CASA}Horta.pdf`), escolhido(`${CASA}Contrato.pdf`)]);
  await vi.waitFor(() => expect(s.podeIr()).toBe(true));
  expect(s.estado.destino).toBeNull();
  await s.comecar();
  expect(s.estado).toMatchObject({ fase: "pronto", feito: { salvos: [], mostrarAqui } });
  // Quem mostra é a tela, quando a pessoa está nela.
  expect(mostrarAqui).not.toHaveBeenCalled();
  expect(salvos()).toEqual([]);
  s.jaMostrou();
  expect(s.estado).toMatchObject({ fase: "escolher", feito: null, arquivos: [{ nome: "Horta.pdf" }, { nome: "Contrato.pdf" }] });
  expect(s.podeIr()).toBe(true);
});
