// As receitas do GitHub que montam, assinam, publicam e liberam o programa .
// A assinatura é feita aqui com o assinador de verdade (o @tauri-apps/cli) e uma chave de mentira, criada na hora.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load } from "js-yaml";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ARQUIVO_FIXO, atualizarOCanal, conferirAVersao, liberar, lockSoDoAssinador, montarLatest, nomeDoInstalador, porAVersao, verificarAssinatura, type Lancamentos, type Publicada, esperarOsTestes, SINAIS_DOS_TESTES, type Sinal } from "./atualizacoes.ts";

const RAIZ = join(import.meta.dirname, "..");
const TAURI = join(RAIZ, "node_modules/@tauri-apps/cli/tauri.js");
let pasta = "";
type Chave = { publica: string; assinar(bytes: string, versao: string | null): string };

function chaveDeMentira(nome: string): Chave {
  const onde = join(pasta, nome);
  execFileSync("node", [TAURI, "signer", "generate", "--ci", "-p", "senha", "-w", onde, "-f"], { stdio: "pipe" });
  return {
    publica: readFileSync(`${onde}.pub`, "utf8"),
    assinar(bytes, versao) {
      const arquivo = join(pasta, "instalador.exe");
      writeFileSync(arquivo, bytes);
      execFileSync("node", [TAURI, "signer", "sign", ...(versao ? ["--app-version", versao] : []), arquivo], {
        stdio: "pipe",
        env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY: readFileSync(onde, "utf8"), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "senha" },
      });
      return readFileSync(`${arquivo}.sig`, "utf8");
    },
  };
}

let nossa: Chave;
let outra: Chave;
beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), "leitor-atualizacoes-"));
  nossa = chaveDeMentira("nossa");
  outra = chaveDeMentira("outra");
});
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

describe("a assinatura", () => {
  const B = (t: string) => Buffer.from(t);
  it("aceita a certa e recusa: um byte mudado, outra chave, outra versão, sem versão e estragada", () => {
    const boa = nossa.assinar("instalador", "0.1.612");
    expect(verificarAssinatura(B("instalador"), boa, nossa.publica, "0.1.612")).toBeNull();
    expect(verificarAssinatura(B("instaladoR"), boa, nossa.publica, "0.1.612")).toMatch(/não confere/);
    expect(verificarAssinatura(B("instalador"), outra.assinar("instalador", "0.1.612"), nossa.publica, "0.1.612")).toMatch(/outra chave/);
    expect(verificarAssinatura(B("instalador"), boa, nossa.publica, "0.1.700")).toMatch(/0\.1\.612/);
    expect(verificarAssinatura(B("instalador"), nossa.assinar("instalador", null), nossa.publica, "0.1.612")).toMatch(/não diz a versão/);
    expect(verificarAssinatura(B("instalador"), "YWJj", nossa.publica, "0.1.612")).toMatch(/ilegível/);
    const trocada = Buffer.from(Buffer.from(boa, "base64").toString().replace("version:0.1.612", "version:0.1.700")).toString("base64");
    expect(verificarAssinatura(B("instalador"), trocada, nossa.publica, "0.1.700")).toMatch(/não confere/);
  });

  // Uma letra perdida ao copiar a chave, e nenhum programa instalado aceitaria mais uma atualização.
  it("a chave pública do código está inteira: uma chave do minisign, com o número que ela mesma diz", () => {
    const { pubkey } = (JSON.parse(readFileSync(join(RAIZ, "src-tauri/tauri.conf.json"), "utf8")) as { plugins: { updater: { pubkey: string } } }).plugins.updater;
    const [comentario = "", linha = ""] = Buffer.from(pubkey, "base64").toString("utf8").split("\n");
    const chave = Buffer.from(linha, "base64");
    expect([chave.length, chave.subarray(0, 2).toString(), chave.toString("base64")]).toEqual([42, "Ed", linha]);
    expect(comentario).toBe(`untrusted comment: minisign public key: ${Buffer.from(chave.subarray(2, 10)).reverse().toString("hex").toUpperCase()}`);
  });
});

/** Uma aba Releases de mentira. */
function lancamentos(iniciais: Record<string, { prerelease?: boolean; latest?: boolean; arquivos: Record<string, string> }>) {
  const tudo = structuredClone(iniciais);
  const feito: string[] = [];
  return {
    tudo,
    feito,
    listar: async () => Object.entries(tudo).map(([tag, v]): Publicada => ({ tag, prerelease: v.prerelease ?? true, arquivos: Object.keys(v.arquivos) })),
    maisRecente: async () => Object.entries(tudo).find(([, v]) => v.latest)?.[0] ?? null,
    baixar: async (tag: string, nome: string) => Buffer.from(tudo[tag].arquivos[nome]),
    porNoCanal: async (tag: string, nome: string, texto: string) => {
      feito.push(`canal ${JSON.parse(texto).version}`);
      tudo[tag] = { prerelease: true, arquivos: { [nome]: texto } };
    },
    liberar: async (tag: string, titulo: string) => {
      feito.push(`liberar ${tag} "${titulo}"`);
      for (const v of Object.values(tudo)) v.latest = false;
      Object.assign(tudo[tag], { prerelease: false, latest: true });
    },
  } satisfies Lancamentos & Record<string, unknown>;
}

function teste(n: number, chave = nossa, bytes = `instalador ${n}`) {
  const versao = `0.1.${n}`;
  const assinatura = chave.assinar(bytes, versao);
  return { arquivos: { [nomeDoInstalador(versao)]: bytes, [`${nomeDoInstalador(versao)}.sig`]: assinatura, "latest.json": montarLatest(n, assinatura), [ARQUIVO_FIXO]: bytes } as Record<string, string> };
}

describe("o latest.json", () => {
  it("diz a versão, a assinatura e o endereço do instalador desta versão", () => {
    const l = JSON.parse(montarLatest(612, "ASSINATURA", new Date("2026-12-22T10:00:00Z")));
    expect(l).toEqual({
      version: "0.1.612",
      pub_date: "2026-12-22T10:00:00.000Z",
      platforms: { "windows-x86_64": { signature: "ASSINATURA", url: "https://github.com/apud-editor/apud-pdf-reader/releases/download/teste-612/Apud.PDF.Reader_0.1.612_x64-setup.exe" } },
    });
  });
});

describe("o canal de teste", () => {
  it("aponta para a versão completa de número maior, como número e não como texto", async () => {
    const l = lancamentos({ "teste-99": teste(99), "teste-100": teste(100), "teste-101": { arquivos: { "a.exe": "x" } } });
    expect(await atualizarOCanal(l)).toBe(100);
    expect(JSON.parse(l.tudo["canal-de-teste"].arquivos["latest.json"]).version).toBe("0.1.100");
  });

  it("a montagem antiga que termina depois não faz o canal voltar", async () => {
    const l = lancamentos({ "teste-100": teste(100), "canal-de-teste": { arquivos: { "latest.json": montarLatest(105, "x") } } });
    expect(await atualizarOCanal(l)).toBe(105);
    expect(l.feito).toEqual([]);
  });
});

describe("liberar uma versão", () => {
  const conferir = (l: Lancamentos, campo: string) => liberar(l, campo, nossa.publica);

  it("vazio libera o último teste; com número, o pedido; nada é montado", async () => {
    const a = lancamentos({ "teste-99": teste(99), "teste-100": teste(100), "canal-de-teste": { arquivos: {} } });
    await conferir(a, "");
    expect(a.feito).toEqual(['liberar teste-100 "Apud PDF Reader 0.1.100"']);
    const b = lancamentos({ "teste-99": teste(99), "teste-100": teste(100) });
    await conferir(b, "99");
    expect(b.feito).toEqual(['liberar teste-99 "Apud PDF Reader 0.1.99"']);
  });

  it("o campo só aceita números", async () => {
    const l = lancamentos({ "teste-100": teste(100) });
    for (const ruim in { "canal-de-teste": 1, "teste-100": 1, "100; rm -rf /": 1, "$(id)": 1, "-1": 1, "1.0": 1 }) await expect(conferir(l, ruim), ruim).rejects.toThrow(/só o número/);
    expect(l.feito).toEqual([]);
  });

  it("para, diz o quê e não mexe em nada se algo faltar ou não conferir", async () => {
    const caso = async (nome: string, mudar: (a: Record<string, string>) => void, motivo: RegExp) => {
      const t = teste(100);
      mudar(t.arquivos);
      const l = lancamentos({ "teste-100": t });
      await expect(conferir(l, "100"), nome).rejects.toThrow(motivo);
      expect(l.feito, nome).toEqual([]);
    };
    const exe = nomeDoInstalador("0.1.100");
    await caso("sem assinatura", (a) => delete a[`${exe}.sig`], /falta.*\.sig/);
    await caso("sem latest.json", (a) => delete a["latest.json"], /falta.*latest\.json/);
    await caso("o de nome fixo é outro", (a) => (a[ARQUIVO_FIXO] += "!"), /não é igual/);
    await caso("o instalador mudou", (a) => (a[exe] = a[ARQUIVO_FIXO] = "outro"), /não confere/);
    await caso("o latest.json é de outra versão", (a) => (a["latest.json"] = montarLatest(101, a[`${exe}.sig`])), /latest\.json/);
    const l = lancamentos({ "teste-100": teste(100, outra) });
    await expect(conferir(l, "")).rejects.toThrow(/outra chave/);
    await expect(conferir(l, "55")).rejects.toThrow(/teste-55 não existe/);
    await expect(conferir(lancamentos({}), "")).rejects.toThrow(/nenhum/);
    expect(l.feito).toEqual([]);
  });

  it("não troca a versão das pessoas por uma mais antiga, nem libera a mesma de novo", async () => {
    const l = lancamentos({ "teste-99": teste(99), "teste-100": { ...teste(100), prerelease: false, latest: true } });
    await expect(conferir(l, "99")).rejects.toThrow(/mais antiga/);
    await expect(conferir(l, "100")).rejects.toThrow(/já é a versão liberada/);
    expect(l.feito).toEqual([]);
  });
});

describe("esperar os testes antes de publicar", () => {
  /** Os dois sinais, iguais. */
  const sinais = (status: string, conclusion: string | null = null): Sinal[] => SINAIS_DOS_TESTES.map((name) => ({ name, status, conclusion }));
  const correr = async (respostas: Array<Sinal[] | Error>, vezes = respostas.length) => {
    let i = 0;
    await esperarOsTestes(
      async () => {
        const r = respostas[Math.min(i++, respostas.length - 1)];
        if (r instanceof Error) throw r;
        return r;
      },
      async () => {},
      vezes,
    );
    return i;
  };

  it("espera eles começarem e terminarem, mesmo com a internet falhando no meio", async () => {
    const [linux, windows] = sinais("completed", "success") as [Sinal, Sinal];
    expect(await correr([[], sinais("queued"), new Error("502"), [linux], [linux, { ...windows, status: "in_progress", conclusion: null }], [linux, windows]])).toBe(6);
    // Um sinal só não basta, e outro sinal verde não vale por ele.
    await expect(correr([[linux]], 3)).rejects.toThrow("não terminaram a tempo");
    await expect(correr([[linux, { ...windows, name: "prova" }]], 3)).rejects.toThrow("não terminaram a tempo");
  });

  it("vermelhos, cancelados ou sem resposta: para, e nada se publica", async () => {
    for (const c of ["failure", "cancelled", "timed_out", "skipped"]) {
      await expect(correr([sinais("completed", c)], 5)).rejects.toThrow("não passaram");
      await expect(correr([[{ name: "testes", status: "completed", conclusion: "success" }, { name: "windows", status: "completed", conclusion: c }]], 5)).rejects.toThrow(/windows/);
    }
    await expect(correr([sinais("in_progress")], 4)).rejects.toThrow("não terminaram a tempo");
    await expect(correr([new Error("sem rede")], 2)).rejects.toThrow("sem rede");
  });
});

describe("depois de publicar", () => {
  it("confere a versão, o endereço e a assinatura do que está na internet", async () => {
    const t = teste(100);
    const exe = nomeDoInstalador("0.1.100");
    const buscar = (mais: Record<string, string> = {}) => vi.fn(async (url: string) => {
      const nome = url.split("/").pop()!;
      const corpo = { ...t.arquivos, ...mais }[nome];
      return corpo === undefined ? { ok: false, status: 404, bytes: Buffer.alloc(0) } : { ok: true, status: 200, bytes: Buffer.from(corpo) };
    });
    await expect(conferirAVersao(buscar(), "https://x/latest.json", 100, nossa.publica)).resolves.toBe(100);
    await expect(conferirAVersao(buscar(), "https://x/latest.json", 101, nossa.publica)).rejects.toThrow(/0\.1\.101/);
    await expect(conferirAVersao(buscar({ [exe]: "outro" }), "https://x/latest.json", 100, nossa.publica)).rejects.toThrow(/não confere/);
    await expect(conferirAVersao(buscar(), "https://x/nada.json", 100, nossa.publica)).rejects.toThrow(/404/);
  });
});

describe("a montagem", () => {
  it("põe o número nos três arquivos, sem mexer no resto", () => {
    const antes = { pacote: readFileSync(join(RAIZ, "package.json"), "utf8"), tauri: readFileSync(join(RAIZ, "src-tauri/tauri.conf.json"), "utf8"), cargo: readFileSync(join(RAIZ, "src-tauri/Cargo.toml"), "utf8") };
    const depois = porAVersao(antes, "0.1.612");
    expect(JSON.parse(depois.pacote)).toEqual({ ...JSON.parse(antes.pacote), version: "0.1.612" });
    expect(JSON.parse(depois.tauri)).toEqual({ ...JSON.parse(antes.tauri), version: "0.1.612" });
    expect(depois.cargo.split("\n").filter((l, i) => l !== antes.cargo.split("\n")[i])).toEqual(['version = "0.1.612"']);
    expect(() => porAVersao(antes, "0.1.x")).toThrow();
  });

  it("o assinador é só o @tauri-apps/cli do package-lock.json, com o mesmo código de conferência", () => {
    const inteiro = JSON.parse(readFileSync(join(RAIZ, "package-lock.json"), "utf8"));
    const so = lockSoDoAssinador(inteiro);
    const nomes = Object.keys(so.lock.packages).filter(Boolean);
    expect(nomes).toContain("node_modules/@tauri-apps/cli");
    expect(nomes.every((n) => /^node_modules\/@tauri-apps\/cli(-[\w-]+)?$/.test(n))).toBe(true);
    for (const n of nomes) expect(so.lock.packages[n]).toEqual(inteiro.packages[n]);
  });
});

// ---------------------------------------------------------------------------
// As receitas: a chave só existe no trabalho que assina, e só o main publica.

type Passo = { id?: string; if?: string; name?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type Trabalho = { needs?: string | string[]; steps: Passo[]; permissions?: Record<string, string>; environment?: string; if?: string; env?: Record<string, string>; "runs-on": string };
type Receita = { on: Record<string, unknown>; permissions?: Record<string, string>; jobs: Record<string, Trabalho>; env?: Record<string, string> };
const RECEITAS = readdirSync(join(RAIZ, ".github/workflows")).map((nome) => {
  const texto = readFileSync(join(RAIZ, ".github/workflows", nome), "utf8");
  return { nome, texto, r: load(texto) as Receita };
});
const semComentarios = (t: string) => t.replace(/(^|\s)#.*$/gm, "");
/** Os trabalhos que publicam ou liberam. Um novo só entra aqui de propósito. */
const PUBLICAM = ["instalador-windows.yml/publicar", "instalador-windows.yml/canal", "liberar-versao.yml/liberar"];
const SO_NO_MAIN = "github.ref == 'refs/heads/main'";

describe("a segurança das receitas", () => {
  it("são as quatro conhecidas", () => expect(RECEITAS.map((r) => r.nome).sort()).toEqual(["instalador-windows.yml", "liberar-versao.yml", "prova-da-atualizacao.yml", "testes.yml"]));

  it.each(RECEITAS)("$nome: toda ação de outros está presa a um commit, com a versão no comentário", ({ texto }) => {
    const usos = [...texto.matchAll(/^\s*(?:- )?uses:\s*(\S+)(.*)$/gm)];
    expect(usos.length).toBeGreaterThan(0);
    for (const [linha, uso, resto] of usos) {
      if (/^actions\/[\w/-]+@v\d+$/.test(uso)) continue; // as oficiais do GitHub
      expect(uso, linha).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/);
      expect(resto, linha).toMatch(/# \S+/);
    }
  });

  it.each(RECEITAS)("$nome: nunca pull_request_target nem workflow_run, e só leitura no alto", ({ texto, r }) => {
    expect(semComentarios(texto)).not.toMatch(/pull_request_target|workflow_run/);
    expect(r.permissions).toEqual({ contents: "read" });
  });

  it("só os trabalhos que publicam ou liberam escrevem, e só no main", () => {
    const escrevem = RECEITAS.flatMap(({ nome, r }) => Object.entries(r.jobs).filter(([, t]) => t.permissions && Object.values(t.permissions).some((v) => v !== "read")).map(([j, t]) => ({ qual: `${nome}/${j}`, t })));
    expect(escrevem.map((e) => e.qual).sort()).toEqual([...PUBLICAM].sort());
    for (const { qual, t } of escrevem) {
      expect(t.permissions, qual).toEqual({ contents: "write" });
      expect(t.if, qual).toContain(SO_NO_MAIN);
    }
    // A receita que publica nem roda num pull request.
    expect(RECEITAS.find((r) => r.nome === "instalador-windows.yml")!.r.on).toEqual({ push: { branches: ["main"], "paths-ignore": ["documentos/**"] }, workflow_dispatch: null });
  });

  it("só se publica depois de os testes daquele ponto passarem", () => {
    const { jobs } = RECEITAS.find((r) => r.nome === "instalador-windows.yml")!.r;
    expect(jobs.publicar.needs).toContain("esperar-os-testes");
    expect(jobs.canal.needs).toBe("publicar");
    expect(jobs["esperar-os-testes"].permissions).toEqual({ contents: "read", checks: "read" });
    expect(jobs["esperar-os-testes"].if).toBe(jobs.publicar.if);
    expect(jobs["esperar-os-testes"].steps.at(-1)!.run).toContain("esperar-os-testes");
    // O sinal esperado existe na receita dos testes, que também roda no main.
    const testes = RECEITAS.find((r) => r.nome === "testes.yml")!.r;
    expect(Object.keys(testes.jobs)).toEqual(SINAIS_DOS_TESTES);
    expect(testes.on.push).toEqual({ branches: ["main"] });
  });

  it("a chave só é citada no passo que assina, e o ambiente dela só existe naquele trabalho", () => {
    const citam: string[] = [];
    for (const { nome, r } of RECEITAS) {
      expect(JSON.stringify({ ...r, jobs: null })).not.toContain("secrets");
      for (const [j, t] of Object.entries(r.jobs)) {
        if (t.environment) expect(`${nome}/${j}`).toBe("instalador-windows.yml/publicar");
        expect(JSON.stringify({ ...t, steps: null })).not.toContain("secrets");
        for (const p of t.steps) if (/secrets|TAURI_SIGNING/.test(JSON.stringify(p))) citam.push(`${nome}/${j}/${p.name}`);
      }
    }
    expect(citam).toEqual(["instalador-windows.yml/publicar/Assinar"]);
    const publicar = RECEITAS.find((r) => r.nome === "instalador-windows.yml")!.r.jobs.publicar;
    expect(publicar.environment).toBe("atualizacoes");
    expect(publicar.steps.find((p) => p.name === "Assinar")!.env).toMatchObject({ TAURI_SIGNING_PRIVATE_KEY: "${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}", TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}" });
  });

  it("onde se publica, só ações oficiais e nada que rode scripts de instalação", () => {
    for (const qual of PUBLICAM) {
      const [nome, j] = qual.split("/");
      for (const p of RECEITAS.find((r) => r.nome === nome)!.r.jobs[j].steps) {
        if (p.uses) expect(p.uses, qual).toMatch(/^actions\/(checkout|setup-node|download-artifact)@v\d+$/);
        if (/npm (ci|i|install)\b/.test(p.run ?? "")) expect(p.run, qual).toMatch(/npm ci --ignore-scripts/);
        expect(p.run ?? "", qual).not.toMatch(/\bnpx\b/);
      }
    }
  });

  it("nenhum comando leva um campo ou um texto de fora colado dentro dele", () => {
    for (const { nome, r } of RECEITAS)
      for (const t of Object.values(r.jobs)) for (const p of t.steps) expect(p.run ?? "", `${nome}: ${p.name}`).not.toMatch(/\$\{\{/);
  });

  it("quem monta não recebe o token nem deixa as credenciais no disco", () => {
    for (const [nome, j] of [["instalador-windows.yml", "montar"], ["prova-da-atualizacao.yml", "prova"]] as const) {
      const montar = RECEITAS.find((r) => r.nome === nome)!.r.jobs[j]!;
      expect(JSON.stringify(montar), nome).not.toMatch(/token/i);
      expect(montar.steps.find((p) => p.uses?.startsWith("actions/checkout"))!.with, nome).toEqual({ "persist-credentials": false });
    }
  });

  it("o que se publica é montado na hora: o guardado de antes não entra, e o número é o da montagem", () => {
    const { montar } = RECEITAS.find((r) => r.nome === "instalador-windows.yml")!.r.jobs;
    const passo = (nome: string) => montar!.steps.find((p) => p.name === nome)!;
    expect(passo("Pôr o número da versão").run).toContain('versao "$GITHUB_RUN_NUMBER"');
    expect(passo("Montar o instalador").run).toMatch(/rm -rf src-tauri\/target\/release\/bundle\n\s*npm run tauri build/);
    expect(montar!.steps.every((p) => !p.if)).toBe(true);
  });

  it("“Liberar versão” só roda à mão e não monta nada", () => {
    const { r, texto } = RECEITAS.find((x) => x.nome === "liberar-versao.yml")!;
    expect(Object.keys(r.on)).toEqual(["workflow_dispatch"]);
    expect(semComentarios(texto)).not.toMatch(/tauri|cargo|npm/);
  });
});

describe("nada da pessoa sai do computador (regra 2 do CLAUDE.md)", () => {
  const conf = JSON.parse(readFileSync(join(RAIZ, "src-tauri/tauri.conf.json"), "utf8"));
  const codigo = (pasta: string, final: RegExp): { nome: string; texto: string }[] =>
    readdirSync(join(RAIZ, pasta), { recursive: true, encoding: "utf8" })
      .filter((n) => final.test(n) && !/(^|[\\/])target[\\/]/.test(n))
      .map((n) => ({ nome: `${pasta}/${n.replaceAll("\\", "/")}`, texto: readFileSync(join(RAIZ, pasta, n), "utf8") }));

  it("a página não fala com a internet: a CSP só aceita o próprio programa", () => {
    const regras = Object.fromEntries((conf.app.security.csp as string).split(";").map((r) => [r.trim().split(" ")[0], r.trim().split(" ").slice(1)]));
    expect(regras["default-src"]).toEqual(["'self'"]);
    expect(regras["connect-src"]).toEqual(["'self'", "ipc:", "http://ipc.localhost"]);
    for (const [regra, fontes] of Object.entries(regras)) for (const f of fontes as string[]) if (regra !== "connect-src") expect(f, regra).toMatch(/^('self'|'unsafe-inline'|'wasm-unsafe-eval'|blob:|data:)$/);
    expect(regras["script-src"]).not.toContain("'unsafe-inline'");
    // Nada a afrouxa em outro lugar.
    expect(Object.keys(conf.app.security)).toEqual(["csp"]);
    for (const outro of readdirSync(join(RAIZ, "src-tauri")).filter((n) => /^tauri\..+\.conf/.test(n))) expect(Object.keys(JSON.parse(readFileSync(join(RAIZ, "src-tauri", outro), "utf8"))), outro).toEqual(["$schema", "bundle"]);
  });

  it("a página não fala direto com o plugin de atualização, nem pede a internet ao programa", () => {
    for (const { nome, texto } of codigo("src-tauri/capabilities", /./)) expect(texto, nome).not.toMatch(/updater|http:default|http:allow|shell:|remote/);
    for (const { nome, texto } of codigo("src", /\.tsx?$/)) if (!/\.test\.tsx?$/.test(nome)) expect(texto, nome).not.toMatch(/plugin-updater|plugin-http|new WebSocket|sendBeacon|XMLHttpRequest/);
  });

  it("no programa, só a atualização fala com a internet, e só com o GitHub", () => {
    const rust = [...codigo("src-tauri/src", /\.rs$/), ...codigo("src-tauri/caixas", /\.rs$/)];
    const falam = rust.filter(({ texto }) => /reqwest|tauri_plugin_updater|TcpStream|UdpSocket|ureq|hyper::|WinHttp|URLDownload/.test(texto)).map((r) => r.nome);
    expect(falam.sort()).toEqual(["src-tauri/src/atualizacao.rs", "src-tauri/src/lib.rs"]);
    const { texto } = rust.find((r) => r.nome === "src-tauri/src/atualizacao.rs")!;
    // Só pergunta e baixa: não manda corpo, nem cabeçalho nosso, nem parâmetro.
    expect(texto).not.toMatch(/\.(post|put|patch|body|json|form|query|header|headers|multipart)\(|https?:\/\//);
    const enderecos = rust.find((r) => r.nome === "src-tauri/caixas/atualizacao/src/lib.rs")!.texto.match(/https?:\/\/[^"]+/g)!;
    expect(enderecos).toHaveLength(3);
    // Sem `{{target}}` nem outro dado do computador no endereço.
    for (const e of enderecos) expect(e).toMatch(/^https:\/\/github\.com\/apud-editor\/apud-pdf-reader\/releases\/[\w./-]*$/);
  });
});
