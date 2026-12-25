// A PROVA DA JANELA, com o programa instalado num Windows de verdade (.github/workflows/prova-da-atualizacao.yml): ao sair do
// maximizado, ela cabe na área livre da tela (sem a barra de tarefas) em qualquer tamanho de tela e qualquer escala.
//
//   node scripts/prova-da-janela.ts <pasta>    a pasta com as versões já montadas
//
// ATENÇÃO: ela instala o programa e muda a resolução e a escala da tela. Só roda no GitHub.

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EXE, PORTA, ate, botao, conferir, entrar, espera, instalado, powershell, semFalhas } from "./programa-instalado.ts";

type Retangulo = [esquerda: number, topo: number, direita: number, pe: number];
interface Medida {
  janela: Retangulo;
  /** O conteúdo, sem a borda invisível que o Windows deixa em volta para puxar. */
  dentro: Retangulo;
  /** A tela sem a barra de tarefas. */
  area: Retangulo;
  tela: Retangulo;
  /** O menor tamanho que o Windows deixa a pessoa dar à janela, com as bordas. */
  minimo: [largura: number, altura: number];
  escala: number;
  maximizada: boolean;
}

const EM_CSHARP = String.raw`
using System; using System.Runtime.InteropServices;
public static class Prova {
  [StructLayout(LayoutKind.Sequential)] public struct Ret { public int e, t, d, p; }
  [StructLayout(LayoutKind.Sequential)] struct Ponto { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct Monitor { public int cb; public Ret tela, area; public int flags; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Modo {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string aparelho; public short versao, driver, tamanho, extra; public int campos;
    public int x, y, giro, saida; public short cor, duplex, yres, tt, collate; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string papel;
    public short log; public int bits, largura, altura, flags, frequencia, a, b, c, d, e, f, g, h; }
  [DllImport("user32")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out Ret r);
  [DllImport("user32")] static extern bool GetClientRect(IntPtr h, out Ret r);
  [DllImport("user32")] static extern bool ClientToScreen(IntPtr h, ref Ponto p);
  [DllImport("user32")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32")] static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32")] static extern IntPtr MonitorFromWindow(IntPtr h, int f);
  [DllImport("user32")] static extern bool GetMonitorInfoW(IntPtr m, ref Monitor i);
  [StructLayout(LayoutKind.Sequential)] struct Medidas { public Ponto a, b, c, menor, maior; }
  [DllImport("user32")] static extern IntPtr SendMessageW(IntPtr h, uint r, IntPtr w, ref Medidas m);
  [DllImport("user32")] static extern bool SetWindowPos(IntPtr h, IntPtr d, int x, int y, int l, int a, uint f);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettingsW(string n, int i, ref Modo m);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsW(ref Modo m, int f);
  [DllImport("user32")] static extern int GetDisplayConfigBufferSizes(uint f, out uint c, out uint m);
  [DllImport("user32")] static extern int QueryDisplayConfig(uint f, ref uint nc, byte[] c, ref uint nm, byte[] m, IntPtr t);
  [DllImport("user32")] static extern int DisplayConfigGetDeviceInfo(byte[] p);
  [DllImport("user32")] static extern int DisplayConfigSetDeviceInfo(byte[] p);
  [DllImport("user32")] static extern bool SystemParametersInfoW(uint a, uint b, IntPtr c, uint d);
  static void EmPixels() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
  static string J(Ret r) { return "[" + r.e + "," + r.t + "," + r.d + "," + r.p + "]"; }
  public static string Medir(IntPtr h) {
    EmPixels(); Ret j, c; GetWindowRect(h, out j); GetClientRect(h, out c); Ponto o = new Ponto(); ClientToScreen(h, ref o);
    c.e += o.x; c.d += o.x; c.t += o.y; c.p += o.y;
    Medidas x = new Medidas(); SendMessageW(h, 0x24, IntPtr.Zero, ref x);
    Monitor m = new Monitor(); m.cb = Marshal.SizeOf(m); GetMonitorInfoW(MonitorFromWindow(h, 2), ref m);
    return "{\"janela\":" + J(j) + ",\"dentro\":" + J(c) + ",\"area\":" + J(m.area) + ",\"tela\":" + J(m.tela) + ",\"minimo\":[" + x.menor.x + "," + x.menor.y + "],\"escala\":" + GetDpiForWindow(h) * 100 / 96 + ",\"maximizada\":" + (IsZoomed(h) ? "true" : "false") + "}";
  }
  public static void ComoEmCasa() { SystemParametersInfoW(0x25, 1, IntPtr.Zero, 0); }
  public static void Levar(IntPtr h, int x, int y) { EmPixels(); SetWindowPos(h, IntPtr.Zero, x, y, 0, 0, 0x15); }
  public static string Tela(int largura, int altura) {
    Modo m = new Modo(); m.tamanho = (short)Marshal.SizeOf(m); EnumDisplaySettingsW(null, -1, ref m);
    m.largura = largura; m.altura = altura; m.campos = 0x180000; return "tela: " + ChangeDisplaySettingsW(ref m, 0);
  }
  // A escala da tela, na hora, como em Configurações > Sistema > Tela. O Windows conta em passos a partir da recomendada.
  public static string Escala(int porcento) {
    uint nc, nm; GetDisplayConfigBufferSizes(2, out nc, out nm); byte[] c = new byte[nc * 72], m = new byte[nm * 64];
    int r = QueryDisplayConfig(2, ref nc, c, ref nm, m, IntPtr.Zero); if (r != 0) return "QueryDisplayConfig: " + r;
    byte[] p = new byte[32]; BitConverter.GetBytes(-3).CopyTo(p, 0); BitConverter.GetBytes(32).CopyTo(p, 4); Array.Copy(c, 0, p, 8, 12);
    r = DisplayConfigGetDeviceInfo(p); if (r != 0) return "ler a escala: " + r;
    int menor = BitConverter.ToInt32(p, 20), maior = BitConverter.ToInt32(p, 28); int[] todas = { 100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500 };
    byte[] q = new byte[24]; BitConverter.GetBytes(-4).CopyTo(q, 0); BitConverter.GetBytes(24).CopyTo(q, 4); Array.Copy(c, 0, q, 8, 12);
    BitConverter.GetBytes(Array.IndexOf(todas, porcento) + menor).CopyTo(q, 20);
    return "escala: " + DisplayConfigSetDeviceInfo(q) + " (de " + menor + " a " + maior + ")";
  }
}`;

const [pasta] = process.argv.slice(2);
if (!process.env.GITHUB_ACTIONS || process.platform !== "win32") throw new Error("esta prova só roda num Windows do GitHub: ela instala o programa e muda a tela");
if (!pasta) throw new Error("falta a pasta");
const fotos = resolve("fotos");
mkdirSync(fotos, { recursive: true });
const csharp = join(mkdtempSync(join(tmpdir(), "prova-da-janela-")), "prova");
writeFileSync(`${csharp}.cs`, EM_CSHARP);
powershell(`Add-Type -TypeDefinition ([IO.File]::ReadAllText('${csharp}.cs')) -OutputAssembly '${csharp}.dll'`);

const naProva = (linhas: string) => powershell(`Add-Type -Path '${csharp}.dll'; ${linhas}`);
const naJanela = (linha: string) => naProva(`$h = (Get-Process ${EXE.replace(".exe", "")} | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle; ${linha}`);
const medir = () => JSON.parse(naJanela("[Prova]::Medir($h)")) as Medida;
const tela = (nome: string) => powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $r = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $b = New-Object System.Drawing.Bitmap $r.Width, $r.Height; [System.Drawing.Graphics]::FromImage($b).CopyFromScreen(0, 0, 0, 0, $b.Size); $b.Save('${join(fotos, `${nome}.jpg`)}', [System.Drawing.Imaging.ImageFormat]::Jpeg)`);

const largura = (r: Retangulo) => r[2] - r[0];
const altura = (r: Retangulo) => r[3] - r[1];
const cabe = ({ janela: j, area: a }: Medida) => j[0] >= a[0] && j[1] >= a[1] && j[2] <= a[2] && j[3] <= a[3];
const dizer = (m: Medida) => `janela ${largura(m.janela)}×${altura(m.janela)} em ${m.janela[0]},${m.janela[1]}; conteúdo ${largura(m.dentro)}×${altura(m.dentro)}; área livre ${largura(m.area)}×${altura(m.area)} de ${largura(m.tela)}×${altura(m.tela)}; ${m.escala}%${m.maximizada ? "; maximizada" : ""}`;

/** Muda a tela e espera o Windows acabar de arrumar as janelas. */
async function porTela(l: number, a: number, escala: number): Promise<void> {
  console.log(`\n== Tela de ${l}×${a} a ${escala}%`);
  console.log(`  (${naProva(`[Prova]::Tela(${l}, ${a}); Start-Sleep 1; [Prova]::Escala(${escala})`).replace(/\s+/g, " ")})`);
  await espera(3000);
}
const fechar = async () => {
  powershell(`Get-Process ${EXE.replace(".exe", "")} -ErrorAction SilentlyContinue | Stop-Process -Force`);
  await espera(1500);
};
const abrir = async () => {
  spawn(instalado(), [], { stdio: "ignore", detached: true }).unref();
  const p = await entrar();
  await espera(1500);
  return p;
};
/** A tela pedida é a que está: sem isso, a prova diria "coube" sem ter provado nada. */
const mudou = (m: Medida, l: number, a: number, escala: number) => conferir("o Windows mudou mesmo a tela", largura(m.tela) === l && altura(m.tela) === a && m.escala === escala, dizer(m));

execFileSync("reg", ["add", "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments", "/v", EXE, "/d", `--remote-debugging-port=${PORTA} --remote-allow-origins=*`, "/f"], { stdio: "ignore" });
await fechar();
execFileSync(join(resolve(pasta), "102.exe"), ["/S"]);
// O Windows do GitHub vem com "Mostrar o conteúdo da janela ao arrastar" desligado, e aí ela não cresce com a escala.
naProva("[Prova]::ComoEmCasa()");

// Abrir em cada tela, e sair do maximizado pelo botão do programa. São as escalas que o Windows deixa em cada tamanho.
for (const [l, a, escala] of [[1920, 1080, 100], [1920, 1080, 150], [1920, 1080, 175], [1366, 768, 100], [1366, 768, 125], [1280, 720, 100], [1024, 768, 100]] as const) {
  await porTela(l, a, escala);
  const p = await abrir();
  try {
    const cheia = medir();
    mudou(cheia, l, a, escala);
    conferir("abre maximizada", cheia.maximizada, dizer(cheia));
    await botao(p, "Restaurar").click();
    await ate("a janela sair do maximizado", () => !medir().maximizada, 15_000);
    await espera(500);
    const m = medir();
    console.log(`  (${dizer(m)})`);
    conferir("restaurada, cabe inteira na área livre", cabe(m), dizer(m));
    if (l === 1920 && escala === 100) conferir("numa tela grande, continua com 1280×840", largura(m.dentro) === 1280 && altura(m.dentro) === 840, dizer(m));
    tela(`janela-${l}x${a}-${escala}`);
    console.log(`  (tamanho mínimo: ${m.minimo.join("×")})`);
    conferir("o tamanho mínimo também cabe", m.minimo[0] <= largura(m.area) && m.minimo[1] <= altura(m.area), dizer(m));
    const bordas = [largura(m.janela) - largura(m.dentro), altura(m.janela) - altura(m.dentro)] as const;
    if (l === 1920 && escala === 100) conferir("numa tela grande, o mínimo continua 800×600", m.minimo[0] === 800 + bordas[0] && m.minimo[1] === 600 + bordas[1], m.minimo.join("×"));
    await botao(p, "Maximizar").click();
    await ate("maximizar de novo", () => medir().maximizada, 15_000);
  } catch (e) {
    conferir(`parou: ${(e as Error).message}`, false);
  }
  await fechar();
}

// Mudar a tela com o programa aberto: maximizado, e depois já restaurado.
await porTela(1920, 1080, 100);
const p = await abrir();
await porTela(1366, 768, 125);
const cheia = medir();
mudou(cheia, 1366, 768, 125);
conferir("continua maximizada, do tamanho da área livre", cheia.maximizada && largura(cheia.dentro) >= largura(cheia.area) - 2 && altura(cheia.dentro) >= altura(cheia.area) - 2, dizer(cheia));
await botao(p, "Restaurar").click();
await ate("a janela sair do maximizado", () => !medir().maximizada, 15_000);
await espera(500);
conferir("a tela diminuiu com a janela maximizada: restaurada, cabe", cabe(medir()), dizer(medir()));
await fechar();
await porTela(1920, 1080, 100);
const outra = await abrir();
await botao(outra, "Restaurar").click();
await ate("a janela sair do maximizado", () => !medir().maximizada, 15_000);
await porTela(1920, 1080, 175);
mudou(medir(), 1920, 1080, 175);
conferir("a escala aumentou com a janela restaurada: ainda cabe", cabe(medir()), dizer(medir()));
await porTela(1280, 720, 100);
mudou(medir(), 1280, 720, 100);
conferir("a tela diminuiu com a janela restaurada: ainda cabe", cabe(medir()), dizer(medir()));

console.log("\n== O que não pode mudar");
await porTela(1920, 1080, 100);
naJanela("[Prova]::Levar($h, 1400, 300)");
const posta = medir();
await botao(outra, "Maximizar").click();
await ate("maximizar", () => medir().maximizada, 15_000);
await botao(outra, "Restaurar").click();
await ate("a janela sair do maximizado", () => !medir().maximizada, 15_000);
await espera(500);
conferir("uma janela que a pessoa pôs meio para fora volta para onde estava", posta.janela[0] === 1400 && JSON.stringify(medir().janela) === JSON.stringify(posta.janela), `${dizer(posta)} / ${dizer(medir())}`);

await fechar();
semFalhas();
console.log("\nTudo certo.");
process.exit(0);
