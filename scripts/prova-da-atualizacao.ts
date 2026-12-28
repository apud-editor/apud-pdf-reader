// A PROVA DA ATUALIZAÇÃO, com o programa instalado num Windows de verdade (.github/workflows/prova-da-atualizacao.yml):
// instala uma versão, ela se atualiza sozinha para a seguinte, e se confere que sobrou um programa só, que as escolhas da
// pessoa continuam e que nenhum PDF mudou, a não ser no que ela mandou salvar. Confere também, no Windows, que uma queda não
// leva o que faltava salvar e que fechar a janela pergunta antes.
//
//   node scripts/prova-da-atualizacao.ts montar <pasta>    duas versões, com uma chave de mentira criada na hora
//   node scripts/prova-da-atualizacao.ts provar <pasta>    instala, atualiza e confere
//   node scripts/prova-da-atualizacao.ts guia <pasta>      as linhas do guia que criam a chave funcionam num Windows sem o Node
//
// O GitHub também é de mentira: um servidor no próprio computador responde no lugar dele e anota tudo o que o programa pediu.
// ATENÇÃO: ela instala programas, muda o registro e os endereços da internet do computador. Só roda no GitHub.

import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { basename, join, resolve } from "node:path";
import type { Page } from "playwright-core";
import { montarLatest, nomeDoInstalador, verificarAssinatura } from "./atualizacoes.ts";
import { EXE, NOME, PORTA, ate, botao, conferir, derrubar, entrar, espera, instalado, powershell, semFalhas } from "./programa-instalado.ts";

const RAIZ = join(import.meta.dirname, "..");
const [ANTIGA, NOVA] = [101, 102];

const rodar = (comando: string, argumentos: string[], mais: Record<string, unknown> = {}) => execFileSync(comando, argumentos, { cwd: RAIZ, stdio: "inherit", ...mais });

// ---------------------------------------------------------------------------
// Montar

const tauri = join(RAIZ, "node_modules/@tauri-apps/cli/tauri.js");

function criarChave(onde: string): void {
  rodar("node", [tauri, "signer", "generate", "--ci", "-p", "de-mentira", "-w", onde, "-f"], { stdio: "pipe" });
}
function assinar(arquivo: string, versao: string, chave: string): string {
  const env = { ...process.env, TAURI_SIGNING_PRIVATE_KEY: readFileSync(chave, "utf8"), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "de-mentira" };
  rodar("node", [tauri, "signer", "sign", "--app-version", versao, arquivo], { stdio: "pipe", env });
  return readFileSync(`${arquivo}.sig`, "utf8");
}

function montar(pasta: string): void {
  mkdirSync(pasta, { recursive: true });
  const [chave, outra] = ["chave", "outra"].map((n) => join(pasta, n));
  criarChave(chave);
  criarChave(outra);
  const conf = join(RAIZ, "src-tauri/tauri.conf.json");
  const lida = JSON.parse(readFileSync(conf, "utf8")) as { plugins: { updater: { pubkey: string } } };
  lida.plugins.updater.pubkey = readFileSync(`${chave}.pub`, "utf8");
  writeFileSync(conf, `${JSON.stringify(lida, null, 2)}\n`);

  const saida = join(RAIZ, "src-tauri/target/release/bundle");
  for (const n of [ANTIGA, NOVA]) {
    rodar("node", ["scripts/atualizacoes.ts", "versao", String(n)]);
    rmSync(saida, { recursive: true, force: true });
    rodar("npm run tauri build", [], { shell: true });
    const feitos = readdirSync(join(saida, "nsis")).filter((a) => a.endsWith(".exe"));
    if (feitos.length !== 1 || !feitos[0]!.includes(`_0.1.${n}_`)) throw new Error(`esperava um instalador da 0.1.${n}, achei: ${feitos.join(", ")}`);
    copyFileSync(join(saida, "nsis", feitos[0]!), join(pasta, `${n}.exe`));
  }
  const nova = join(pasta, `${NOVA}.exe`);
  writeFileSync(join(pasta, "errada.sig"), assinar(nova, `0.1.${NOVA}`, outra!));
  writeFileSync(join(pasta, "certa.sig"), assinar(nova, `0.1.${NOVA}`, chave!));
}

// ---------------------------------------------------------------------------
// O GitHub de mentira

const GITHUB = "github.com";
/** O GitHub de verdade manda o programa buscar o arquivo em outro endereço dele. */
const ARQUIVOS = "release-assets.githubusercontent.com";

interface Pedido {
  metodo: string;
  endereco: string;
  cabecalhos: Record<string, unknown>;
  corpo: number;
}

async function githubDeMentira(pasta: string) {
  const [pfx, cer] = ["mentira.pfx", "mentira.cer"].map((n) => join(pasta, n));
  powershell(
    `$c = New-SelfSignedCertificate -DnsName ${GITHUB},${ARQUIVOS} -CertStoreLocation Cert:\\LocalMachine\\My -NotAfter (Get-Date).AddDays(2);` +
      `Export-PfxCertificate -Cert $c -FilePath '${pfx}' -Password (ConvertTo-SecureString mentira -AsPlainText -Force) -CryptoAlgorithmOption AES256_SHA256 | Out-Null;` +
      `Export-Certificate -Cert $c -FilePath '${cer}' | Out-Null;` +
      `Import-Certificate -FilePath '${cer}' -CertStoreLocation Cert:\\LocalMachine\\Root | Out-Null`,
  );
  const pedidos: Pedido[] = [];
  const raiz = "/apud-editor/apud-pdf-reader/releases";
  const instalador = readFileSync(join(pasta, `${NOVA}.exe`));
  // Com a assinatura certa, o instalador só chega quando a prova o solta: é o tempo de uma internet lenta.
  let soltar = () => {};
  const solto = new Promise<void>((r) => (soltar = r));
  const estado = { assinatura: readFileSync(join(pasta, "errada.sig"), "utf8"), segura: false, soltar };
  const servidor = createServer({ pfx: readFileSync(pfx!), passphrase: "mentira" }, (pedido, resposta) => {
    const anotado: Pedido = { metodo: pedido.method ?? "", endereco: `https://${pedido.headers.host}${pedido.url}`, cabecalhos: pedido.headers, corpo: 0 };
    pedidos.push(anotado);
    pedido.on("data", (d: Buffer) => (anotado.corpo += d.length));
    pedido.on("end", async () => {
      if (pedido.headers.host === GITHUB && pedido.url === `${raiz}/download/canal-de-teste/latest.json`) return resposta.writeHead(200, { "content-type": "application/octet-stream" }).end(montarLatest(NOVA, estado.assinatura));
      if (pedido.headers.host === GITHUB && pedido.url === `${raiz}/download/teste-${NOVA}/${nomeDoInstalador(`0.1.${NOVA}`)}`) return resposta.writeHead(302, { location: `https://${ARQUIVOS}/instalador` }).end();
      if (pedido.headers.host === ARQUIVOS && pedido.url === "/instalador" && estado.segura) await solto;
      if (pedido.headers.host === ARQUIVOS && pedido.url === "/instalador") return resposta.writeHead(200, { "content-type": "application/octet-stream", "content-length": instalador.length }).end(instalador);
      return resposta.writeHead(404).end("Not Found");
    });
  });
  await new Promise<void>((r) => servidor.listen(443, "127.0.0.1", r));
  appendFileSync("C:\\Windows\\System32\\drivers\\etc\\hosts", `\r\n127.0.0.1 ${GITHUB}\r\n127.0.0.1 ${ARQUIVOS}\r\n`);
  rodar("ipconfig", ["/flushdns"], { stdio: "ignore" });
  return { pedidos, estado, fechar: () => servidor.close() };
}

// ---------------------------------------------------------------------------
// O programa instalado, visto por dentro

const doRegistro = (chave: string) => (spawnSync("reg", ["query", chave, "/s"], { encoding: "utf8" }).stdout ?? "").trim();
/** Onde o Windows guarda o programa que a pessoa escolheu para os PDFs. */
const ESCOLHA = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.pdf";
const configuracao = () => join(process.env.APPDATA!, "app.apud.leitor");
/** Quantas vezes o programa está aberto. A oficina, que mexe nos PDFs num processo à parte, é o mesmo arquivo e não conta. */
const abertos = () => Number(powershell(`@(Get-CimInstance Win32_Process -Filter "Name='${EXE}'" | Where-Object { $_.CommandLine -notlike '*--oficina*' }).Count`));

/** O que o Windows sabe do leitor de PDF: "Abrir com", o ícone, os aplicativos padrão e os atalhos. */
function noWindows(): string {
  const chaves = ["HKCU\\Software\\Classes\\ApudPDFReader.pdf", "HKCU\\Software\\Classes\\.pdf", "HKCU\\Software\\RegisteredApplications", ESCOLHA, `HKCU\\Software\\Apud\\${NOME}\\Capabilities`];
  const atalhos = powershell(`Get-ChildItem ([Environment]::GetFolderPath('Programs')), ([Environment]::GetFolderPath('Desktop')) -Recurse -Filter '*Apud*' | ForEach-Object { $_.FullName }`);
  return [...chaves.map((c) => `${c}\n${doRegistro(c)}`), `atalhos\n${atalhos}`].join("\n\n");
}
function osInstalados(): { nome: string; versao: string }[] {
  const texto = powershell(
    `ConvertTo-Json -Compress @(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Apud*' } | ForEach-Object { @{ nome = $_.DisplayName; versao = $_.DisplayVersion } })`,
  );
  return JSON.parse(texto) as { nome: string; versao: string }[];
}
const versaoDoArquivo = () => powershell(`(Get-Item -LiteralPath '${instalado()}').VersionInfo.ProductVersion`);

/** O que falta salvar, guardado pelo programa para o caso de uma queda. */
function rascunhos(): Buffer[] {
  const pasta = join(process.env.LOCALAPPDATA!, "app.apud.leitor", "rascunhos");
  return existsSync(pasta) ? readdirSync(pasta).filter((a) => a.endsWith(".rascunho")).map((a) => readFileSync(join(pasta, a))) : [];
}
/** A janela do programa. Só com ela na tela: minimizada, o Windows dá no lugar dela uma que o Tauri mantém escondida. */
const aJanela = () => powershell(`(Get-Process ${basename(EXE, ".exe")} | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle`);
const noWindowsDela = (linha: string) =>
  powershell(`Add-Type -Namespace Prova -Name Janela -MemberDefinition '[DllImport("user32")] public static extern bool IsIconic(IntPtr j); [DllImport("user32")] public static extern bool PostMessageW(IntPtr j, uint r, IntPtr w, IntPtr l);'; ${linha}`);
const minimizada = (janela: string) => noWindowsDela(`[Prova.Janela]::IsIconic([IntPtr]${janela})`) === "True";
/** O pedido que a barra de tarefas e o Alt+F4 fazem (WM_SYSCOMMAND, SC_CLOSE): vem do Windows, e não do botão do programa. */
const fecharPeloWindows = (janela: string) => noWindowsDela(`[Prova.Janela]::PostMessageW([IntPtr]${janela}, 0x112, [IntPtr]0xF060, [IntPtr]0)`);

const pergunta = (p: Page, sobre: string) => p.getByRole("dialog", { name: `Salvar as alterações em ${sobre}?` });
const NA_FRENTE = "[role=tabpanel]:not([inert])";
const grifos = (p: Page) => p.locator(`${NA_FRENTE} [data-folha='1'] button[aria-label^='Grifo']`);
async function grifar(p: Page): Promise<void> {
  await p.locator(`${NA_FRENTE} [data-texto-da-pagina='1'] span`).first().dblclick();
  await p.getByRole("toolbar", { name: "Trecho selecionado" }).getByRole("button", { name: "Amarelo" }).click();
  await grifos(p).first().waitFor();
}
const abas = (p: Page) => p.getByRole("tab").allInnerTexts().then((t) => t.map((x) => x.trim()));

async function provar(pasta: string): Promise<void> {
  const fotos = resolve("fotos");
  mkdirSync(fotos, { recursive: true });
  /** A tela inteira do Windows: mostra também a janela do instalador e um aviso do próprio Windows. */
  const tela = (nome: string) => powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $r = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $b = New-Object System.Drawing.Bitmap $r.Width, $r.Height; [System.Drawing.Graphics]::FromImage($b).CopyFromScreen(0, 0, 0, 0, $b.Size); $b.Save('${join(fotos, `${nome}.jpg`)}', [System.Drawing.Imaging.ImageFormat]::Jpeg)`);
  const foto = (pagina: Page | undefined, nome: string) => pagina?.screenshot({ path: join(fotos, `${nome}.jpg`), type: "jpeg", quality: 70 });

  // Um nome com espaço e acento, como os das pessoas.
  const documentos = join(process.env.USERPROFILE!, "Documents", "Prova da atualização");
  mkdirSync(documentos, { recursive: true });
  const pdf = Object.fromEntries(["horta", "colunas", "ficha", "cores", "senha"].map((n) => [n, join(documentos, `${n}.pdf`)])) as Record<"horta" | "colunas" | "ficha" | "cores" | "senha", string>;
  for (const [n, onde] of Object.entries(pdf)) copyFileSync(join(RAIZ, "testes/pdfs", `${n}.pdf`), onde);
  const impressao = (arquivo: string) => createHash("sha256").update(readFileSync(arquivo)).digest("hex");
  const antes = Object.fromEntries(Object.entries(pdf).map(([n, a]) => [n, impressao(a)]));

  console.log("\n== Instalar a versão antiga");
  rodar(join(pasta, `${ANTIGA}.exe`), ["/S"]);
  conferir("o Windows, o arquivo e o instalador dizem o mesmo número", versaoDoArquivo() === `0.1.${ANTIGA}` && osInstalados()[0]?.versao === `0.1.${ANTIGA}`, `${versaoDoArquivo()} ${JSON.stringify(osInstalados())}`);
  // Uma escolha da pessoa, que a atualização não pode mudar. A do leitor padrão só ela faz, na tela do Windows: o computador
  // do GitHub vem com o Edge, e não deixa um programa trocar.
  rodar("reg", ["add", "HKCU\\Software\\Classes\\.pdf", "/ve", "/d", "ApudPDFReader.pdf", "/f"], { stdio: "ignore" });
  const windowsAntes = noWindows();
  rodar("reg", ["add", "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments", "/v", EXE, "/d", `--remote-debugging-port=${PORTA} --remote-allow-origins=*`, "/f"], { stdio: "ignore" });

  const github = await githubDeMentira(pasta);
  let p: Page | undefined;
  const processos: ChildProcess[] = [];
  const doisCliques = (arquivo: string) => {
    const c = spawn(instalado(), [arquivo], { stdio: "ignore" });
    processos.push(c);
    return c;
  };
  /** No instante em que o instalador escreve o arquivo do programa, é o Windows quem recusa abri-lo, e diz isso à pessoa. */
  const noMeioDaTroca = (arquivo: string) => {
    try {
      doisCliques(arquivo).on("error", (e) => console.log(`  (dois cliques: ${e.message})`));
      return true;
    } catch (e) {
      console.log(`  (dois cliques em ${basename(arquivo)}: o Windows recusou, ${(e as NodeJS.ErrnoException).code})`);
      return false;
    }
  };
  try {
    console.log("\n== Antes da primeira versão lançada, quem não recebe versões de teste");
    const programa = doisCliques(pdf.horta);
    let fechou = 0;
    programa.on("exit", () => (fechou = Date.now()));
    p = await entrar();
    await p.waitForSelector("[data-texto-da-pagina='1'] span");
    await p.getByRole("tab", { name: "Início" }).click();
    await botao(p, "Configurações").click();
    await botao(p, "Procurar atualização").click();
    await p.getByText("Você tem a versão mais nova").first().waitFor();
    conferir("a resposta 404 vira “Você tem a versão mais nova”, e nada fala de versões de teste", (await p.getByText("versões de teste").count()) === 0);
    conferir(`Sobre diz 0.1.${ANTIGA}`, (await p.getByText(/^Versão /).innerText()).trim() === `Versão 0.1.${ANTIGA}`);
    const padrao = () => p!.getByText("É o leitor padrão").or(botao(p!, "Tornar o leitor padrão…")).first().innerText();
    const padraoAntes = await padrao();
    await p.locator('input[value="escuro"]').first().check({ force: true });

    console.log("\n== Ligar o canal de teste com a linha do guia, e uma assinatura de outra chave");
    const guia = readFileSync(join(RAIZ, "documentos/consulta/atualizacoes.md"), "utf8");
    powershell(guia.match(/New-Item .*receber-testes.*/)![0]);
    conferir("a linha do guia cria o arquivo no lugar certo", existsSync(join(configuracao(), "receber-testes")));
    await p.getByRole("tab", { name: /horta/ }).click();
    await p.getByRole("tab", { name: "Início" }).click();
    await botao(p, "Início").click();
    await botao(p, "Configurações").click();
    await p.getByText("Recebe versões de teste").waitFor();
    await botao(p, "Procurar atualização").click();
    await botao(p, `Atualizar para a 0.1.${NOVA}`).click();
    await p.locator("[data-aviso]").getByText("Não deu para baixar a versão nova: o arquivo que veio não passou na conferência de segurança.").waitFor();
    conferir("o instalador assinado com outra chave é recusado, e o programa segue aberto", programa.exitCode === null && versaoDoArquivo() === `0.1.${ANTIGA}`);
    await foto(p, "1-recusada");
    github.estado.assinatura = readFileSync(join(pasta, "certa.sig"), "utf8");
    github.estado.segura = true;

    console.log("\n== Atualizar com um comentário pela metade, e dois cliques num PDF durante a instalação");
    doisCliques(pdf.colunas);
    await p.getByRole("tab", { name: /colunas/ }).waitFor();
    await p.getByRole("tab", { name: /horta/ }).click();
    await p.locator("[data-aviso]").getByRole("button", { name: "Tentar de novo" }).click();
    // A versão nova desce devagar, e a pessoa continua lendo e escrevendo.
    await p.locator("[role=tabpanel]:not([inert]) [data-texto-da-pagina='1'] span").first().dblclick();
    await p.getByRole("toolbar", { name: "Trecho selecionado" }).getByRole("button", { name: /Comentar/ }).click();
    await p.getByRole("dialog", { name: "Anotação" }).getByRole("textbox").fill("Regar às se");
    await foto(p, "2-antes");
    conferir("o comentário foi escrito antes de a versão nova chegar", !fechou && (await p.getByText("Baixando a versão nova…").count()) > 0);
    github.estado.soltar();
    const aPergunta = pergunta(p, "“horta”");
    await aPergunta.waitFor({ timeout: 60_000 });
    await foto(p, "2-pergunta");
    const nadaFoiFeito = () => !fechou && versaoDoArquivo() === `0.1.${ANTIGA}` && impressao(pdf.horta) === antes.horta;
    conferir("antes de instalar, pergunta; até a resposta, o PDF e o programa são os mesmos", nadaFoiFeito());
    await aPergunta.getByRole("button", { name: "Fechar" }).click();
    await aPergunta.waitFor({ state: "detached" });
    await espera(3000);
    conferir("fechar a pergunta cancela a atualização, e nada muda", nadaFoiFeito() && (await p.getByText("Regar às se").count()) > 0);

    await p.getByRole("tab", { name: "Início" }).click();
    await botao(p, "Configurações").click();
    await botao(p, `Atualizar para a 0.1.${NOVA}`).click();
    await aPergunta.waitFor({ timeout: 60_000 });
    const escrito = Date.now();
    await aPergunta.getByRole("button", { name: "Salvar", exact: true }).click();
    await ate("o programa se encerrar para instalar", () => fechou, 60_000);
    const entraram = new Set<string>();
    for (let i = 0; i < 12 && entraram.size < 2; i++) {
      const n = i % 2 ? "cores" : "ficha";
      if (noMeioDaTroca(pdf[n])) entraram.add(n);
      if (i === 1) tela("3-instalando");
      await espera(200);
    }
    console.log(`  (${((Date.now() - fechou) / 1000).toFixed(1)} s depois de o programa fechar)`);
    await ate("o arquivo do programa ser o novo", () => versaoDoArquivo() === `0.1.${NOVA}`, 120_000).catch((e: Error) => conferir(e.message, false));
    p = await entrar();
    console.log(`  (do “Salvar” até a tela voltar: ${((Date.now() - escrito) / 1000).toFixed(1)} s)`);
    await ate("os PDFs voltarem", async () => (await abas(p!)).length >= 4, 30_000).catch(() => {});
    await espera(2000);
    await foto(p, "4-depois");
    tela("4-depois-a-tela-inteira");

    console.log("\n== Depois");
    const agora = await abas(p);
    conferir("os PDFs da última vez voltaram, e o dos dois cliques abriu, uma vez cada", ["horta", "colunas", "ficha", "cores"].every((n) => agora.filter((a) => a === n).length === 1), agora.join(" | "));
    conferir("um programa só está aberto", abertos() === 1, String(abertos()));
    conferir("um programa só está instalado, com o número novo no Windows e no arquivo", JSON.stringify(osInstalados().map((i) => [i.nome, i.versao])) === JSON.stringify([[NOME, `0.1.${NOVA}`]]) && versaoDoArquivo() === `0.1.${NOVA}`, JSON.stringify(osInstalados()));
    const windowsDepois = noWindows();
    conferir("o leitor padrão, o ícone, “Abrir com” e os atalhos são os mesmos", windowsDepois === windowsAntes, `antes:\n${windowsAntes}\n\ndepois:\n${windowsDepois}`);
    conferir("o ícone do PDF está no lugar", existsSync(join(process.env.LOCALAPPDATA!, NOME, "pdf.ico")));
    conferir("o tema escolhido continua", (await p.evaluate(() => JSON.parse(localStorage.getItem("leitor:aparencia")!).tema)) === "escuro");
    for (const n of ["colunas", "ficha", "cores"] as const) conferir(`${n}.pdf não mudou nada`, impressao(pdf[n]) === antes[n]);
    conferir("horta.pdf mudou: tem o comentário", impressao(pdf.horta) !== antes.horta);
    await p.getByRole("tab", { name: /horta/ }).click();
    await p.locator("[role=tabpanel]:not([inert])").getByRole("button", { name: /^Anotações/ }).first().click();
    conferir("o comentário pela metade está lá", await p.getByText("Regar às se").filter({ visible: true }).first().waitFor().then(() => true, () => false));
    await foto(p, "5-o-comentario");
    await p.getByRole("tab", { name: "Início" }).click();
    await botao(p, "Configurações").click();
    await p.getByText("Recebe versões de teste").waitFor();
    conferir(`Sobre diz 0.1.${NOVA}, e o canal de teste continua ligado`, (await p.getByText(/^Versão /).innerText()).trim() === `Versão 0.1.${NOVA}`);
    conferir("a resposta sobre o leitor padrão é a mesma", (await padrao()) === padraoAntes, `${padraoAntes} / ${await padrao()}`);
    await botao(p, "Procurar atualização").click();
    conferir("a mesma versão não é novidade", await p.getByText("Você tem a versão mais nova").first().waitFor().then(() => true, () => false));
    await foto(p, "6-sobre");
    conferir("não sobrou nada da troca na pasta de configuração", !["instalando", "abrir-depois"].some((a) => existsSync(join(configuracao(), a))));

    console.log("\n== Uma queda com algo por salvar em dois PDFs, um deles com senha");
    const abrir = async (n: "colunas" | "senha") => {
      doisCliques(pdf[n]);
      await p!.getByRole("tab", { name: new RegExp(n), selected: true }).waitFor();
      if (n === "senha") {
        await p!.locator(NA_FRENTE).getByLabel("Senha", { exact: true }).fill("vaso");
        await p!.keyboard.press("Enter");
      }
      await p!.locator(`${NA_FRENTE} [data-texto-da-pagina='1'] span`).first().waitFor();
    };
    for (const n of ["colunas", "senha"] as const) {
      await abrir(n);
      await grifar(p);
    }
    await ate("os dois rascunhos chegarem ao disco", () => rascunhos().length === 2, 15_000);
    conferir("o rascunho fica cifrado para este usuário do Windows", rascunhos().every((r) => r[0] === "C".charCodeAt(0) && !r.includes("colunas") && !r.includes("senha")));
    const osDoisIguais = () => impressao(pdf.colunas) === antes.colunas && impressao(pdf.senha) === antes.senha;
    conferir("os PDFs não mudaram", osDoisIguais());
    await derrubar();
    spawn(instalado(), [], { stdio: "ignore", detached: true }).unref();
    p = await entrar();
    for (const n of ["colunas", "senha"] as const) {
      await abrir(n);
      const voltou = await p.locator("[data-aviso]", { hasText: "Recuperei o que você não tinha salvado neste PDF" }).waitFor().then(() => true, () => false);
      conferir(`${n}.pdf: o grifo voltou, com o aviso`, voltou && (await grifos(p).count()) > 0);
    }
    await foto(p, "7-depois-da-queda");
    conferir("os PDFs continuam iguais, e os rascunhos estão lá", osDoisIguais() && rascunhos().length === 2);

    console.log("\n== Fechar a janela pelo Windows, como a barra de tarefas e o Alt+F4");
    const janela = aJanela();
    await botao(p, "Minimizar").click();
    await ate("a janela se minimizar", () => minimizada(janela), 15_000);
    fecharPeloWindows(janela);
    const dosDois = pergunta(p, "2 PDFs");
    await dosDois.waitFor();
    await espera(500);
    tela("8-a-pergunta-ao-fechar");
    conferir("a janela minimizada volta para a tela, com a pergunta", !minimizada(janela));
    await dosDois.getByRole("button", { name: "Fechar" }).click();
    await dosDois.waitFor({ state: "detached" });
    await espera(1000);
    conferir("fechar a pergunta deixa o programa aberto, e nada muda", abertos() === 1 && osDoisIguais());
    fecharPeloWindows(janela);
    await dosDois.waitFor();
    await dosDois.getByRole("checkbox", { name: "senha" }).uncheck({ force: true });
    // O programa pode sair antes de responder ao clique.
    await dosDois.getByRole("button", { name: "Salvar", exact: true }).click().catch(() => {});
    await ate("o programa se encerrar", () => abertos() === 0, 30_000);
    conferir("o marcado ficou salvo, e o desmarcado não mudou nada", impressao(pdf.colunas) !== antes.colunas && impressao(pdf.senha) === antes.senha);
    conferir("os rascunhos saíram, e nada sobrou na pasta da pessoa", rascunhos().length === 0 && readdirSync(documentos).length === Object.keys(pdf).length, readdirSync(documentos).join(" | "));

    console.log("\n== O PDF aberto pelo Windows, como nos dois cliques");
    await derrubar();
    // A linha que o Windows usa quando o PDF é deste programa.
    powershell(`$c = (Get-ItemProperty 'HKCU:\\Software\\Classes\\ApudPDFReader.pdf\\shell\\open\\command').'(default)'; if ($c -notmatch '^"([^"]+)" "%1"$') { throw $c }; Start-Process -FilePath $Matches[1] -ArgumentList '"${pdf.cores}"'`);
    p = await entrar();
    conferir("abre neste programa, na frente das outras abas", await p.getByRole("tab", { name: /cores/, selected: true }).waitFor().then(() => true, () => false));
  } catch (e) {
    conferir(`a prova parou: ${(e as Error).message}`, false);
    await foto(p, "0-onde-parou")?.catch(() => {});
    try {
      tela("0-onde-parou-a-tela-inteira");
    } catch {
      // Sem a foto, fica o motivo.
    }
  } finally {
    github.fechar();
  }

  console.log("\n== O que o programa pediu à internet");
  const vistos = new Set(github.pedidos.map((x) => `${x.metodo} ${x.endereco}`));
  for (const v of vistos) console.log(`  ${v}`);
  const cabecalhos = [...new Set(github.pedidos.flatMap((x) => Object.entries(x.cabecalhos).map(([nome, valor]) => `${nome}: ${String(valor)}`)))];
  for (const c of cabecalhos) console.log(`  · ${c}`);
  conferir("só pediu coisas, sem mandar nada", github.pedidos.length > 0 && github.pedidos.every((x) => x.metodo === "GET" && !x.corpo));
  const raiz = `https://${GITHUB}/apud-editor/apud-pdf-reader/releases`;
  const podem = [`${raiz}/latest/download/latest.json`, `${raiz}/download/canal-de-teste/latest.json`, `${raiz}/download/teste-${NOVA}/${nomeDoInstalador(`0.1.${NOVA}`)}`, `https://${ARQUIVOS}/instalador`];
  conferir("só nos endereços da atualização", github.pedidos.every((x) => podem.includes(x.endereco)));
  const daPessoa = [process.env.USERNAME!, process.env.COMPUTERNAME!, "horta", "colunas", "ficha", "cores", "Prova"];
  conferir("sem o nome da pessoa, do computador nem de um PDF", !daPessoa.some((d) => cabecalhos.join("\n").toLowerCase().includes(d.toLowerCase())));
  // "referer" é o endereço de onde o GitHub mandou buscar o arquivo: o mesmo para todo mundo.
  const deTodos = (nome: string, valor: unknown) => ["accept", "accept-encoding", "host", "user-agent", "connection"].includes(nome) || (nome === "referer" && podem.includes(String(valor)));
  conferir("e sem nada que diga quem é: nenhum cookie, nenhum código", github.pedidos.every((x) => Object.entries(x.cabecalhos).every(([nome, valor]) => deTodos(nome, valor))));

  for (const c of processos) c.kill();
  semFalhas();
  console.log("\nTudo certo.");
}

/** As linhas que o Francisco cola no Terminal, tiradas do guia. A senha, que ele digita, vai aqui no próprio comando. */
function provarOGuia(pasta: string): void {
  const guia = readFileSync(join(RAIZ, "documentos/consulta/atualizacoes.md"), "utf8").replace(/\r/g, "");
  const blocos = [...guia.matchAll(/^ {3}```\n([\s\S]*?)^ {3}```$/gm)].map((m) => m[1]!.replace(/^ {3}/gm, ""));
  const achar = (oQue: string) => blocos.find((b) => b.includes(oQue)) ?? "";
  const criar = achar("signer generate");
  console.log(powershell(criar.replace("signer generate", "signer generate --ci -p de-mentira")));
  const chave = join(process.env.USERPROFILE!, "chave-do-leitor", "leitor.key");
  const copiado = (bloco: string) => powershell(`${bloco}; Get-Clipboard -Raw`).trim();
  conferir("a secreta vai inteira para a área de transferência", copiado(achar("leitor.key\" -Raw")) === readFileSync(chave, "utf8").trim());
  const publica = copiado(achar("leitor.key.pub\" -Raw"));
  conferir("a pública também", publica === readFileSync(`${chave}.pub`, "utf8").trim());
  mkdirSync(pasta, { recursive: true });
  const arquivo = join(pasta, "qualquer.exe");
  writeFileSync(arquivo, "instalador");
  conferir("a chave assina, e a pública confere", verificarAssinatura(readFileSync(arquivo), assinar(arquivo, "0.1.7", chave), publica, "0.1.7") === null);
  semFalhas();
}

const [comando, pasta] = process.argv.slice(2);
if (!process.env.GITHUB_ACTIONS || process.platform !== "win32") throw new Error("esta prova só roda num Windows do GitHub: ela instala programas e muda o registro");
if (!pasta) throw new Error("falta a pasta");
if (comando === "montar") montar(resolve(pasta));
else if (comando === "guia") provarOGuia(resolve(pasta));
else if (comando === "provar") {
  await provar(resolve(pasta));
  process.exit(0);
} else throw new Error(`não conheço o comando ${comando}`);
