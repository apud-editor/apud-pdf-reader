// Os arquivos que chegam aos poucos: ou todos ficam, ou nenhum, também quando a pessoa cancela ou o disco falha no meio.
import { beforeEach, expect, it, vi } from "vitest";
import { ErroAoSalvar } from "../../ponte/salvar.ts";
import { apoioDeMentira, bytes, escolhido, type ApoioDeMentira } from "../para-testes.ts";
import { Entrega } from "./entrega.ts";
import { Sessao } from "./sessao.ts";
import type { Molde, Trabalho } from "./tipos.ts";

let apoio: ApoioDeMentira;
beforeEach(() => {
  apoio = apoioDeMentira({ "C:\\Casa\\Horta.pdf": "6" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const salvos = () => [...apoio.salvador.arquivos.keys()];

function molde(trabalho: Molde<object>["trabalho"]): Molde<object> {
  return {
    aceita: { tipo: "pdf" },
    opcoes: {},
    aosPoucos: true,
    frases: { botao: "Converter", espera: "Convertendo…", falha: "Não deu", abrir: "Ver" },
    selo: "imagem",
    saida: () => ({ nomes: ["a 1.jpg", "a 2.jpg", "a 3.jpg", "a 4.jpg"] }),
    trabalho,
  };
}

const quatro = async ({ entregar }: Trabalho<object>) => {
  for (let i = 1; i <= 4; i++) await entregar(bytes(`imagem ${i}`));
  return { arquivos: [] };
};

async function nova(trabalho: Molde<object>["trabalho"]) {
  const sessao = new Sessao(molde(trabalho), apoio);
  sessao.receber([escolhido("C:\\Casa\\Horta.pdf")]);
  await vi.waitFor(() => expect(sessao.estado.destino).not.toBeNull());
  return sessao;
}

it("cada um é salvo na hora em que é entregue, e no fim a tela diz quantos são", async () => {
  const antes: number[] = [];
  const s = await nova(async (t) => {
    for (let i = 1; i <= 4; i++) {
      await t.entregar(bytes(`imagem ${i}`));
      antes.push(salvos().length);
    }
    return { arquivos: [] };
  });
  await s.comecar();
  expect(antes).toEqual([1, 2, 3, 4]);
  expect(s.estado.fase).toBe("pronto");
  expect(s.estado.feito!.salvos.map((x) => x.nome)).toEqual(["a 1.jpg", "a 2.jpg", "a 3.jpg", "a 4.jpg"]);
});

it("cancelar no meio tira os que já tinham entrado, também o que estava sendo gravado", async () => {
  let segue!: () => void;
  const s = await nova(async (t) => {
    await t.entregar(bytes("1"));
    await t.entregar(bytes("2"));
    await new Promise<void>((r) => (segue = r));
    // A ferramenta que não ouve o "parar" não consegue mais gravar nada.
    await expect(t.entregar(bytes("3"))).rejects.toBeDefined();
    return { arquivos: [] };
  });
  const comecou = s.comecar();
  await vi.waitFor(() => expect(salvos()).toHaveLength(2));
  s.cancelar();
  await comecou;
  segue();
  await vi.waitFor(() => expect(salvos()).toEqual([]));
  expect(s.estado.fase).toBe("escolher");
});

it("um erro no meio tira os que entraram antes de dizer que nada foi salvo, e tentar de novo refaz", async () => {
  let vez = 0;
  const s = await nova(async (t) => {
    await t.entregar(bytes("1"));
    if (!vez++) throw new ErroAoSalvar("sem-espaco", "a 2.jpg");
    for (const i of ["2", "3", "4"]) await t.entregar(bytes(i));
    return { arquivos: [] };
  });
  await s.comecar();
  expect([s.estado.fase, salvos()]).toEqual(["erro", []]);
  expect(s.estado.falha!.frase).toContain("disco está cheio");
  await s.comecar();
  expect([s.estado.fase, salvos().length]).toEqual(["pronto", 4]);
});

it("quem entrega menos do que disse não deixa nada", async () => {
  const s = await nova(async (t) => {
    await t.entregar(bytes("1"));
    return { arquivos: [] };
  });
  await s.comecar();
  expect([s.estado.fase, salvos()]).toEqual(["erro", []]);
});

it("o programa só desfaz sozinho o grupo que não foi concluído", async () => {
  const concluir = vi.fn();
  const abrirGrupo = apoio.salvador.abrirGrupo.bind(apoio.salvador);
  apoio.salvador.abrirGrupo = async (pasta) => ({ ...(await abrirGrupo(pasta)), concluir });
  const s = await nova(quatro);
  await s.comecar();
  expect(concluir).toHaveBeenCalledOnce();
});

it("cancelar no último instante, com tudo gravado e a tela ainda esperando, tira todos", async () => {
  const abrirGrupo = apoio.salvador.abrirGrupo.bind(apoio.salvador);
  let s!: Awaited<ReturnType<typeof nova>>;
  apoio.salvador.abrirGrupo = async (pasta) => {
    const grupo = await abrirGrupo(pasta);
    return { ...grupo, concluir: async () => (await grupo.concluir(), s.cancelar()) };
  };
  s = await nova(quatro);
  await s.comecar();
  await vi.waitFor(() => expect(salvos()).toEqual([]));
  expect(s.estado.fase).toBe("escolher");
});

it("o que foi aceito como pronto não se desfaz mais, chame quem chamar; o que já saiu não se aceita", async () => {
  const nomes = ["a 1.jpg", "a 2.jpg"];
  const parar = new AbortController();
  const nova = () => new Entrega(apoio.salvador, "C:\\Casa", nomes, parar.signal, 0);
  const aceita = nova();
  for (const n of nomes) await aceita.entregar(bytes(n));
  await aceita.concluir();
  expect(aceita.aceitar()).toHaveLength(2);
  await aceita.desfazer();
  expect(salvos()).toEqual(nomes);

  const desfeita = nova();
  await desfeita.entregar(bytes("1"));
  await desfeita.desfazer();
  expect(() => desfeita.aceitar()).toThrow();
  const cancelada = nova();
  await cancelada.entregar(bytes("1"));
  parar.abort();
  expect(() => cancelada.aceitar()).toThrow();
  await cancelada.desfazer();
  expect(salvos()).toEqual(nomes);
});
