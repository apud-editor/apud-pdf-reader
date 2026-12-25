// O que as receitas do GitHub fazem para o programa se atualizar (guia em documentos/consulta/atualizacoes.md):
//
//   node scripts/atualizacoes.ts versao <N>                  põe 0.1.N nos arquivos, antes de montar (sem commit)
//   node scripts/atualizacoes.ts assinador <pasta>           separa só o @tauri-apps/cli do package-lock.json
//   node scripts/atualizacoes.ts preparar <N> <de> <para>    os dois nomes do instalador
//   node scripts/atualizacoes.ts esperar-os-testes <commit>  só segue se o check "Testes" deste ponto passou
//   node scripts/atualizacoes.ts publicar <N> <pasta>        o latest.json e o lançamento "teste-N"
//   node scripts/atualizacoes.ts canal <N>                   o canal de teste passa a apontar para a mais nova
//   NUMERO=<N ou vazio> node scripts/atualizacoes.ts liberar o teste N passa a ser a versão das pessoas
//
// Roda no Node puro (22 ou mais novo, que lê TypeScript sozinho): no trabalho que tem a chave não entra peça de outros.
// A assinatura é conferida aqui com a chave pública do código, a mesma que vai dentro do programa.

import { execFileSync } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const REPOSITORIO = "apud-editor/apud-pdf-reader";
const RAIZ = join(import.meta.dirname, "..");
const LANCAMENTOS = `https://github.com/${REPOSITORIO}/releases`;
export const CANAL_DE_TESTE = "canal-de-teste";
/** O instalador com o nome que não muda: é o que a pessoa baixa. */
export const ARQUIVO_FIXO = "Apud-PDF-Reader-instalador.exe";
const ENDERECO_DO_CANAL = `${LANCAMENTOS}/download/${CANAL_DE_TESTE}/latest.json`;
const ENDERECO_DAS_PESSOAS = `${LANCAMENTOS}/latest/download/latest.json`;

const versaoDe = (n: number) => `0.1.${n}`;
const tagDe = (n: number) => `teste-${n}`;
/** O número de uma tag "teste-N"; nulo para as outras (o canal de teste). */
const numeroDaTag = (tag: string) => (/^teste-\d+$/.test(tag) ? Number(tag.slice(6)) : null);
export const nomeDoInstalador = (versao: string) => `Apud.PDF.Reader_${versao}_x64-setup.exe`;
const enderecoDoInstalador = (n: number) => `${LANCAMENTOS}/download/${tagDe(n)}/${nomeDoInstalador(versaoDe(n))}`;
const osQuatro = (n: number) => [nomeDoInstalador(versaoDe(n)), `${nomeDoInstalador(versaoDe(n))}.sig`, "latest.json", ARQUIVO_FIXO];

function lerNumero(texto: string | undefined): number {
  if (!texto || !/^[1-9]\d{0,8}$/.test(texto)) throw new Error("o número da montagem tem de ser só o número (por exemplo, 612)");
  return Number(texto);
}

// ---------------------------------------------------------------------------
// A assinatura (minisign, como o Tauri a escreve: o arquivo .sig em base64).

function linhas(emBase64: string): string[] {
  return Buffer.from(emBase64.trim(), "base64").toString("utf8").split("\n");
}

/** A assinatura vale para este instalador, com a nossa chave e para esta versão? Nulo se vale; senão, o motivo. */
export function verificarAssinatura(instalador: Buffer, assinatura: string, chavePublica: string, versao: string): string | null {
  const chave = Buffer.from(linhas(chavePublica)[1] ?? "", "base64");
  if (chave.length !== 42) throw new Error("a chave pública do código está ilegível");
  const [, umaLinha = "", comentarioInteiro = "", outraLinha = ""] = linhas(assinatura);
  const uma = Buffer.from(umaLinha, "base64");
  const global = Buffer.from(outraLinha, "base64");
  const PREFIXO = "trusted comment: ";
  if (uma.length !== 74 || global.length !== 64 || !comentarioInteiro.startsWith(PREFIXO) || uma.subarray(0, 2).toString() !== "ED") return "a assinatura está ilegível";
  if (!uma.subarray(2, 10).equals(chave.subarray(2, 10))) return "a assinatura é de outra chave, e não da que está no código";
  const ed25519 = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), chave.subarray(10)]), format: "der", type: "spki" });
  const resumo = createHash("blake2b512").update(instalador).digest();
  const doArquivo = uma.subarray(10);
  const comentario = comentarioInteiro.slice(PREFIXO.length);
  if (!verify(null, resumo, ed25519, doArquivo) || !verify(null, Buffer.concat([doArquivo, Buffer.from(comentario)]), ed25519, global)) return "a assinatura não confere com o instalador";
  const assinada = comentario.split("\t").find((p) => p.startsWith("version:"))?.slice(8);
  if (!assinada) return "a assinatura não diz a versão";
  return assinada === versao ? null : `a assinatura é da versão ${assinada}, e não da ${versao}`;
}

export function montarLatest(n: number, assinatura: string, quando = new Date()): string {
  const latest = { version: versaoDe(n), pub_date: quando.toISOString(), platforms: { "windows-x86_64": { signature: assinatura.trim(), url: enderecoDoInstalador(n) } } };
  return JSON.stringify(latest, null, 2) + "\n";
}

interface Latest {
  version: string;
  platforms: Record<string, { signature: string; url: string }>;
}

// ---------------------------------------------------------------------------
// A montagem.

export function porAVersao(a: { pacote: string; tauri: string; cargo: string }, versao: string): { pacote: string; tauri: string; cargo: string } {
  if (!/^\d+\.\d+\.\d+$/.test(versao)) throw new Error(`versão inválida: ${versao}`);
  const trocar = (texto: string, onde: RegExp) => {
    if (!onde.test(texto)) throw new Error("não achei a versão no arquivo");
    return texto.replace(onde, (_t, antes: string, depois: string) => antes + versao + depois);
  };
  const noJson = /^( {2}"version": ")[^"]+(")/m;
  return { pacote: trocar(a.pacote, noJson), tauri: trocar(a.tauri, noJson), cargo: trocar(a.cargo, /^(version = ")[^"]+(")/m) };
}

interface Lock {
  packages: Record<string, { version?: string; [k: string]: unknown }>;
  [k: string]: unknown;
}

/** Um package.json e um package-lock.json só com o @tauri-apps/cli: as mesmas versões e os mesmos códigos de conferência. */
export function lockSoDoAssinador(inteiro: Lock): { pacote: Record<string, unknown>; lock: Lock } {
  const CLI = "node_modules/@tauri-apps/cli";
  const versao = inteiro.packages[CLI]?.version;
  if (!versao) throw new Error("o package-lock.json não tem o @tauri-apps/cli");
  const pacote = { name: "assinador", version: "1.0.0", private: true, dependencies: { "@tauri-apps/cli": versao } };
  const dele = Object.fromEntries(Object.entries(inteiro.packages).filter(([nome]) => nome === CLI || nome.startsWith(`${CLI}-`)));
  return { pacote, lock: { name: pacote.name, version: pacote.version, lockfileVersion: inteiro.lockfileVersion, requires: true, packages: { "": pacote, ...dele } } };
}

// ---------------------------------------------------------------------------
// A aba Releases.

export interface Publicada {
  tag: string;
  prerelease: boolean;
  arquivos: string[];
}

export interface Lancamentos {
  listar(): Promise<Publicada[]>;
  /** A tag da versão das pessoas (a "Latest"), ou nulo. */
  maisRecente(): Promise<string | null>;
  baixar(tag: string, nome: string): Promise<Buffer>;
  porNoCanal(tag: string, nome: string, texto: string): Promise<void>;
  liberar(tag: string, titulo: string): Promise<void>;
}

const completa = (n: number, v: Publicada) => osQuatro(n).every((a) => v.arquivos.includes(a));

/**
 * O canal de teste passa a apontar para a versão completa de número maior, e não para a desta montagem: assim, duas
 * montagens juntas dão no mesmo, na ordem que for. Nunca volta para um número menor. Devolve o número do canal.
 */
export async function atualizarOCanal(l: Lancamentos): Promise<number> {
  const todas = await l.listar();
  const numeros = todas.flatMap((v) => {
    const n = numeroDaTag(v.tag);
    return n !== null && completa(n, v) ? [n] : [];
  });
  if (!numeros.length) throw new Error("nenhuma versão de teste está completa");
  const maior = Math.max(...numeros);
  if (todas.some((v) => v.tag === CANAL_DE_TESTE && v.arquivos.includes("latest.json"))) {
    const agora = Number((JSON.parse((await l.baixar(CANAL_DE_TESTE, "latest.json")).toString()) as Latest).version.split(".")[2]);
    if (agora >= maior) return agora;
  }
  await l.porNoCanal(CANAL_DE_TESTE, "latest.json", (await l.baixar(tagDe(maior), "latest.json")).toString());
  return maior;
}

/** Confere tudo o que a pessoa receberia e só então libera. Qualquer falta lança, sem mexer em nada. */
export async function liberar(l: Lancamentos, campo: string, chavePublica: string): Promise<number> {
  const pedido = campo.trim();
  if (pedido && !/^[1-9]\d{0,8}$/.test(pedido)) throw new Error("no campo vai só o número do teste (por exemplo, 612), ou nada para liberar o último");
  const todas = await l.listar();
  const numeros = todas.map((v) => numeroDaTag(v.tag)).filter((n) => n !== null);
  if (!pedido && !numeros.length) throw new Error("não há nenhum teste para liberar");
  const n = pedido ? Number(pedido) : Math.max(...numeros);
  const tag = tagDe(n);
  const versao = versaoDe(n);
  const v = todas.find((x) => x.tag === tag);
  if (!v) throw new Error(`o ${tag} não existe na aba Releases`);

  const latest = await l.maisRecente();
  const liberada = latest === null ? null : numeroDaTag(latest);
  if (liberada === n) throw new Error(`a ${versao} já é a versão liberada`);
  if (liberada !== null && n < liberada) throw new Error(`a ${versao} é mais antiga que a liberada (${versaoDe(liberada)}); quem já atualizou não voltaria para ela`);

  const faltam = osQuatro(n).filter((a) => !v.arquivos.includes(a));
  if (faltam.length) throw new Error(`no ${tag} falta: ${faltam.join(", ")}`);
  const [instalador, assinatura, latestJson, fixo] = await Promise.all(osQuatro(n).map((a) => l.baixar(tag, a)));
  const problema = verificarAssinatura(instalador, assinatura.toString(), chavePublica, versao);
  if (problema) throw new Error(`no ${tag}, ${problema}`);
  if (!fixo.equals(instalador)) throw new Error(`no ${tag}, o ${ARQUIVO_FIXO} não é igual ao instalador`);
  const lido = JSON.parse(latestJson.toString()) as Latest;
  const windows = lido.platforms["windows-x86_64"];
  if (lido.version !== versao || windows?.url !== enderecoDoInstalador(n) || windows.signature !== assinatura.toString().trim()) throw new Error(`no ${tag}, o latest.json não é o desta versão`);

  await l.liberar(tag, `Apud PDF Reader ${versao}`);
  return n;
}

/** Os dois trabalhos da receita testes.yml. Os dois precisam passar: o do Windows é o que abre e grava como no computador das pessoas. */
export const SINAIS_DOS_TESTES = ["testes", "windows"];

/** Um sinal do GitHub num ponto do código: `conclusion` só vem quando ele termina. */
export interface Sinal {
  name: string;
  status: string;
  conclusion: string | null;
}

/** Os testes deste ponto passaram? Nulo: ainda não terminaram (ou nem começaram). Lança se não passaram. */
export function testesPassaram(sinais: readonly Sinal[]): true | null {
  const testes = sinais.filter((s) => SINAIS_DOS_TESTES.includes(s.name));
  const ruim = testes.find((s) => s.status === "completed" && s.conclusion !== "success");
  if (ruim) throw new Error(`os testes deste ponto não passaram (${ruim.name}: ${ruim.conclusion ?? "sem resposta"}): nada foi publicado`);
  const passaram = testes.filter((s) => s.status === "completed").map((s) => s.name);
  return testes.length === passaram.length && SINAIS_DOS_TESTES.every((nome) => passaram.includes(nome)) ? true : null;
}

/** Olha os testes até eles terminarem. Uma falha da internet não conta: olha de novo. */
export async function esperarOsTestes(olhar: () => Promise<Sinal[]>, esperar: () => Promise<void>, vezes: number): Promise<void> {
  let ultimo = "";
  for (let i = 0; i < vezes; i++) {
    if (i) await esperar();
    let sinais: Sinal[];
    try {
      sinais = await olhar();
    } catch (e) {
      ultimo = `: ${(e as Error).message}`;
      continue;
    }
    ultimo = "";
    if (testesPassaram(sinais)) return;
  }
  throw new Error(`os testes deste ponto não terminaram a tempo${ultimo}: nada foi publicado`);
}

type Resposta = { ok: boolean; status: number; bytes: Buffer };
type Buscar = (url: string) => Promise<Resposta>;

/** Baixa o que o programa baixaria: o latest.json, da montagem `minimo` ou mais nova, e o instalador, com a assinatura certa. */
export async function conferirAVersao(buscar: Buscar, endereco: string, minimo: number, chavePublica: string): Promise<number> {
  const pegar = async (url: string) => {
    const r = await buscar(url);
    if (!r.ok) throw new Error(`${url} respondeu ${r.status}`);
    return r.bytes;
  };
  const latest = JSON.parse((await pegar(endereco)).toString()) as Latest;
  const n = Number(latest.version.split(".")[2]);
  if (latest.version !== versaoDe(n) || n < minimo) throw new Error(`${endereco} diz ${latest.version}, e não ${versaoDe(minimo)}`);
  const { url, signature } = latest.platforms["windows-x86_64"];
  const problema = verificarAssinatura(await pegar(url), signature, chavePublica, latest.version);
  if (problema) throw new Error(`${url}: ${problema}`);
  return n;
}

// ---------------------------------------------------------------------------
// De verdade: o gh, a internet e os arquivos.

const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const noRepositorio = ["--repo", REPOSITORIO];

const noGitHub: Lancamentos = {
  // Sem os rascunhos: eles não têm endereço público.
  listar: async () =>
    gh("api", "--paginate", `repos/${REPOSITORIO}/releases?per_page=100`, "--jq", ".[] | select(.draft | not) | {tag: .tag_name, prerelease, arquivos: [.assets[].name]} | tojson")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Publicada),
  maisRecente: async () => {
    const r = await buscarNaInternet(`https://api.github.com/repos/${REPOSITORIO}/releases/latest`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`não consegui ver qual é a versão liberada (${r.status})`);
    return (JSON.parse(r.bytes.toString()) as { tag_name: string }).tag_name;
  },
  baixar: async (tag, nome) => {
    const pasta = mkdtempSync(join(tmpdir(), "leitor-"));
    gh("release", "download", tag, "--pattern", nome, "--dir", pasta, ...noRepositorio);
    return readFileSync(join(pasta, nome));
  },
  porNoCanal: async (tag, nome, texto) => {
    const arquivo = join(mkdtempSync(join(tmpdir(), "leitor-")), nome);
    writeFileSync(arquivo, texto);
    if ((await noGitHub.listar()).some((v) => v.tag === tag)) {
      gh("release", "upload", tag, arquivo, "--clobber", ...noRepositorio);
      gh("release", "edit", tag, "--prerelease", "--latest=false", ...noRepositorio);
    } else gh("release", "create", tag, arquivo, "--prerelease", "--latest=false", "--title", "Canal de teste (não baixe por aqui)", "--notes", "O programa lê este arquivo para saber qual é a versão de teste mais nova. Para instalar, use a versão marcada como Latest.", ...noRepositorio);
  },
  liberar: async (tag, titulo) => void gh("release", "edit", tag, "--title", titulo, "--notes", `Instalador para Windows. Baixe o ${ARQUIVO_FIXO} abaixo.`, "--prerelease=false", "--latest", ...noRepositorio),
};

/** Só a API recebe o token (para não esbarrar no limite de pedidos); o resto é buscado como o programa busca. */
async function buscarNaInternet(url: string): Promise<Resposta> {
  const doToken = url.startsWith("https://api.github.com/") && process.env.GH_TOKEN ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : undefined;
  const r = await fetch(url, { headers: { "cache-control": "no-cache", ...doToken } });
  return { ok: r.ok, status: r.status, bytes: Buffer.from(await r.arrayBuffer()) };
}

/** O GitHub leva alguns segundos para servir o que acabou de ser publicado. */
async function insistir<T>(f: () => Promise<T>, vezes = 12, espera = 10_000): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i === vezes) throw e;
      console.log(`  ainda não (${(e as Error).message}); tento de novo`);
      await new Promise((r) => setTimeout(r, espera));
    }
  }
}

const chaveDoCodigo = () => (JSON.parse(readFileSync(join(RAIZ, "src-tauri/tauri.conf.json"), "utf8")) as { plugins: { updater: { pubkey: string } } }).plugins.updater.pubkey;

async function publicar(n: number, pasta: string): Promise<void> {
  const versao = versaoDe(n);
  const [exe, sig, json, fixo] = osQuatro(n).map((a) => join(pasta, a));
  const assinatura = readFileSync(sig, "utf8");
  const problema = verificarAssinatura(readFileSync(exe), assinatura, chaveDoCodigo(), versao);
  if (problema) throw new Error(`não publiquei: ${problema}`);
  writeFileSync(json, montarLatest(n, assinatura));
  const ja = (await noGitHub.listar()).find((v) => v.tag === tagDe(n));
  if (ja && (completa(n, ja) || !ja.prerelease)) {
    // A receita rodou de novo: o que já foi publicado (e talvez testado) não é trocado.
    console.log(`O ${tagDe(n)} já estava publicado; não mexi nele.`);
    return;
  }
  if (ja) gh("release", "upload", ja.tag, exe, sig, json, fixo, "--clobber", ...noRepositorio);
  else
    gh("release", "create", tagDe(n), exe, sig, json, fixo, "--prerelease", "--latest=false", "--target", process.env.GITHUB_SHA ?? "main", "--title", `Apud PDF Reader (teste ${n})`, "--notes", `Versão de teste para Windows. Para instalar à mão, baixe o ${ARQUIVO_FIXO} abaixo.`, ...noRepositorio);
  console.log(`Publiquei o ${tagDe(n)}.`);
}

async function principal([comando, ...args]: string[]): Promise<void> {
  if (comando === "versao") {
    const versao = versaoDe(lerNumero(args[0]));
    const onde = { pacote: join(RAIZ, "package.json"), tauri: join(RAIZ, "src-tauri/tauri.conf.json"), cargo: join(RAIZ, "src-tauri/Cargo.toml") };
    const depois = porAVersao({ pacote: readFileSync(onde.pacote, "utf8"), tauri: readFileSync(onde.tauri, "utf8"), cargo: readFileSync(onde.cargo, "utf8") }, versao);
    writeFileSync(onde.pacote, depois.pacote);
    writeFileSync(onde.tauri, depois.tauri);
    writeFileSync(onde.cargo, depois.cargo);
    console.log(`Versão ${versao}.`);
  } else if (comando === "assinador") {
    const { pacote, lock } = lockSoDoAssinador(JSON.parse(readFileSync(join(RAIZ, "package-lock.json"), "utf8")) as Lock);
    mkdirSync(args[0], { recursive: true });
    writeFileSync(join(args[0], "package.json"), JSON.stringify(pacote, null, 2));
    writeFileSync(join(args[0], "package-lock.json"), JSON.stringify(lock, null, 2));
  } else if (comando === "preparar") {
    const n = lerNumero(args[0]);
    const achados = readdirSync(args[1]).filter((a) => a.endsWith(".exe"));
    if (achados.length !== 1) throw new Error(`esperava um instalador, achei ${achados.length}`);
    mkdirSync(args[2], { recursive: true });
    for (const nome of [nomeDoInstalador(versaoDe(n)), ARQUIVO_FIXO]) copyFileSync(join(args[1], achados[0]), join(args[2], nome));
  } else if (comando === "esperar-os-testes") {
    if (!/^[0-9a-f]{40}$/.test(args[0] ?? "")) throw new Error("falta o ponto do código");
    const olhar = async () => JSON.parse(gh("api", `repos/${REPOSITORIO}/commits/${args[0]}/check-runs?filter=latest&per_page=100`, "--jq", "[.check_runs[] | {name, status, conclusion}]")) as Sinal[];
    // Os testes levam uns 15 minutos; 50 dão conta de um GitHub com fila.
    await esperarOsTestes(olhar, () => new Promise((r) => setTimeout(r, 20_000)), 150);
    console.log("Os testes deste ponto passaram.");
  } else if (comando === "publicar") await publicar(lerNumero(args[0]), args[1]);
  else if (comando === "canal") {
    const desta = lerNumero(args[0]);
    const canal = await atualizarOCanal(noGitHub);
    if (canal < desta) throw new Error(`o canal de teste ficou na ${versaoDe(canal)}, atrás desta montagem`);
    console.log(`O canal de teste está na ${versaoDe(canal)}. Conferindo como o programa vê...`);
    await insistir(() => conferirAVersao(buscarNaInternet, ENDERECO_DO_CANAL, desta, chaveDoCodigo()));
    console.log("Tudo confere.");
  } else if (comando === "liberar") {
    const n = await liberar(noGitHub, process.env.NUMERO ?? "", chaveDoCodigo());
    console.log(`Liberei a ${versaoDe(n)}. Conferindo como o programa das pessoas vê...`);
    await insistir(() => conferirAVersao(buscarNaInternet, ENDERECO_DAS_PESSOAS, n, chaveDoCodigo()));
    console.log("Tudo confere.");
  } else throw new Error(`não conheço o comando ${comando}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal(process.argv.slice(2)).catch((e: Error) => {
    console.error(`\n✗ ${e.message}`);
    // No GitHub, a frase aparece no alto da página da execução.
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${e.message.replace(/\n/g, " ")}`);
    process.exitCode = 1;
  });
}
