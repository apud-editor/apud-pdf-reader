// A janela do Windows para escolher o nome, como o programa a pede.
import { expect, it, vi } from "vitest";

const save = vi.fn(async (_: { filters: { name: string; extensions: string[] }[] }) => "C:\\Casa\\a");
vi.mock("@tauri-apps/plugin-dialog", () => ({ save, open: vi.fn() }));
vi.mock("./index.ts", () => ({ ponte: { noPrograma: true } }));

it("cada tipo que se salva tem o seu nome na janela, e o final volta se faltar", async () => {
  const { salvador } = await import("./salvar.ts");
  const tipos = { pdf: "PDF", docx: "Word", xlsx: "Excel", png: "PNG", jpg: "JPG", md: "Markdown" };
  for (const [tipo, nome] of Object.entries(tipos)) {
    expect(await salvador.escolherNome("C:\\Casa", `a.${tipo}`)).toEqual({ pasta: "C:\\Casa", nome: `a.${tipo}` });
    expect(save.mock.lastCall![0].filters).toEqual([{ name: nome, extensions: [tipo] }]);
  }
});
