import { afterEach, describe, expect, it, vi } from "vitest";
import { Fila, type Motor } from "./fila.ts";
import { quantosTrabalhadores } from "./index.ts";

interface DeMentira extends Motor<string, string> {
  pedido: string;
  morto: boolean;
  terminar(): void;
  falhar(): void;
}

function montar(maximo = 2, parado = 1000) {
  const motores: DeMentira[] = [];
  const fila = new Fila<string, string>(
    () => {
      let resolver: (r: string) => void;
      let rejeitar: (e: unknown) => void;
      const motor: DeMentira = {
        pedido: "",
        morto: false,
        rodar(p) {
          motor.pedido = p;
          return new Promise((ok, nao) => {
            resolver = ok;
            rejeitar = nao;
          });
        },
        matar: () => void (motor.morto = true),
        terminar: () => resolver(`lido ${motor.pedido}`),
        falhar: () => rejeitar(new Error("quebrou")),
      };
      motores.push(motor);
      return motor;
    },
    { maximo, parado },
  );
  return { fila, motores };
}

const passar = () => new Promise((r) => setTimeout(r));
afterEach(() => void vi.useRealTimers());

describe("a fila dos trabalhadores", () => {
  it("usa um núcleo a menos do que o computador tem", () => {
    expect([1, 2, 4, 8, 32].map(quantosTrabalhadores)).toEqual([1, 1, 3, 7, 8]);
  });

  it("divide os pedidos entre no máximo tantos trabalhadores, e o que sobra espera", async () => {
    const { fila, motores } = montar(2);
    const respostas = ["a", "b", "c"].map((p) => fila.rodar(p, "por"));
    expect(motores.map((m) => m.pedido)).toEqual(["a", "b"]);
    motores[0]!.terminar();
    await passar();
    expect(motores.map((m) => m.pedido)).toEqual(["c", "b"]);
    motores[0]!.terminar();
    motores[1]!.terminar();
    expect(await Promise.all(respostas)).toEqual(["lido a", "lido b", "lido c"]);
    fila.fechar();
  });

  it("parar um pedido em andamento derruba o trabalhador e não mexe nos outros", async () => {
    const { fila, motores } = montar(2);
    const controle = new AbortController();
    const um = fila.rodar("a", "por", controle.signal);
    const dois = fila.rodar("b", "por");
    const tres = fila.rodar("c", "por");
    controle.abort();
    await expect(um).rejects.toMatchObject({ name: "AbortError" });
    expect(motores.map((m) => m.morto)).toEqual([true, false, false]);
    expect(motores[2]!.pedido).toBe("c");
    motores[1]!.terminar();
    motores[2]!.terminar();
    expect(await Promise.all([dois, tres])).toEqual(["lido b", "lido c"]);
    fila.fechar();
  });

  it("parar um pedido que ainda espera só o tira da fila", async () => {
    const { fila, motores } = montar(1);
    const controle = new AbortController();
    const um = fila.rodar("a", "por");
    const dois = fila.rodar("b", "por", controle.signal);
    controle.abort();
    await expect(dois).rejects.toMatchObject({ name: "AbortError" });
    motores[0]!.terminar();
    expect(await um).toBe("lido a");
    expect(motores).toHaveLength(1);
    expect(motores[0]!.morto).toBe(false);
    await expect(fila.rodar("c", "por", controle.signal)).rejects.toMatchObject({ name: "AbortError" });
    fila.fechar();
  });

  it("um erro chega a quem pediu, e o pedido seguinte ganha um trabalhador novo", async () => {
    const { fila, motores } = montar(1);
    const um = fila.rodar("a", "por");
    const dois = fila.rodar("b", "por");
    motores[0]!.falhar();
    await expect(um).rejects.toThrow("quebrou");
    expect(motores[0]!.morto).toBe(true);
    motores[1]!.terminar();
    expect(await dois).toBe("lido b");
    fila.fechar();
  });

  it("fecha os trabalhadores que ficam parados, e abre outro quando precisa", async () => {
    vi.useFakeTimers();
    const { fila, motores } = montar(2, 1000);
    const um = fila.rodar("a", "por");
    motores[0]!.terminar();
    await um;
    await vi.advanceTimersByTimeAsync(999);
    expect(fila.abertos).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fila.abertos).toBe(0);
    expect(motores[0]!.morto).toBe(true);
    void fila.rodar("b", "por").catch(() => {});
    expect(motores).toHaveLength(2);
    // Com um pedido em andamento o relógio não corre.
    await vi.advanceTimersByTimeAsync(5000);
    expect(motores[1]!.morto).toBe(false);
    fila.fechar();
  });

  it("fechar larga tudo e recusa o que vier depois", async () => {
    const { fila, motores } = montar(1);
    const um = fila.rodar("a", "por");
    const dois = fila.rodar("b", "por");
    fila.fechar();
    await expect(um).rejects.toMatchObject({ name: "AbortError" });
    await expect(dois).rejects.toMatchObject({ name: "AbortError" });
    expect(motores[0]!.morto).toBe(true);
    await expect(fila.rodar("c", "por")).rejects.toThrow("fechado");
  });
});
