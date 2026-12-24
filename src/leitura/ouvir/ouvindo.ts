// OUVIR O PDF: da página em que a pessoa está até o fim, ou até ela mandar parar, com a voz do computador.
import type { PdfAberto } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { avisar, tirarAviso } from "../../pecas/Aviso.tsx";
import { criarLoja } from "../../pecas/loja.ts";
import { idiomaDoPdf } from "../../reconhecer/idiomas.ts";
import { comandosDe } from "../comandos.ts";
import { aoFecharAAba } from "../procurar/ao-fechar.ts";
import { emendar } from "../texto/copiar.ts";
import { leitorDePaginas } from "./texto-para-ler.ts";
import { acharVoz } from "./vozes.ts";

/** O PDF que está sendo lido agora. A voz do computador é uma só: começar outro para o primeiro. */
export const lendo = criarLoja<PdfAberto | null>(null);

let vez = 0;
let deixaDeVigiar = () => {};
/** O pedaço que está na voz. Guardado aqui, senão o Chrome o joga fora e nunca avisa que acabou. */
let falando: SpeechSynthesisUtterance | null = null;
let soltar = () => {};

export function pararDeOuvir() {
  vez++;
  deixaDeVigiar();
  if (falando) globalThis.speechSynthesis?.cancel();
  falando = null;
  soltar();
  lendo.mudar(() => null);
}

const diz = (texto: string) => avisar({ id: "ouvir", texto });
const SEM_VOZ = "Não há voz instalada neste computador para ler este PDF";

/** Fala um pedaço e espera acabar. `false`: a voz falhou. */
function falar(voz: SpeechSynthesisVoice, texto: string): Promise<boolean> {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(texto);
    u.voice = voz;
    u.lang = voz.lang;
    u.onend = () => resolve(true);
    u.onerror = (e) => resolve(e.error === "interrupted" || e.error === "canceled");
    falando = u;
    soltar = () => resolve(true);
    speechSynthesis.speak(u);
  });
}

export async function ouvirDaqui(leitura: Leitura): Promise<void> {
  pararDeOuvir();
  // O aviso da tentativa de antes não vale mais.
  tirarAviso("ouvir");
  if (!globalThis.speechSynthesis) return void diz(SEM_VOZ);
  const minha = ++vez;
  const parou = () => minha !== vez;
  lendo.mudar(() => leitura.pdf);
  deixaDeVigiar = aoFecharAAba(leitura.caminho, pararDeOuvir);

  try {
    const idioma = await idiomaDoPdf(leitura.pdf);
    if (parou()) return;
    const voz = await acharVoz(speechSynthesis, idioma);
    if (parou()) return;
    if (!voz) {
      pararDeOuvir();
      return void diz(SEM_VOZ);
    }

    const pedacos = leitorDePaginas(leitura.pdf);
    let leu = false;
    /** A palavra cortada no fim de uma página continua na outra. */
    let sobra = "";
    for (let n = comandosDe(leitura).vista().pagina; n <= leitura.pdf.paginas; n++) {
      const daPagina = await pedacos(n);
      if (parou()) return;
      if (sobra) daPagina.splice(0, daPagina.length ? 1 : 0, daPagina.length ? emendar(sobra, daPagina[0]!) : sobra);
      sobra = "";
      if (n < leitura.pdf.paginas && /\p{L}[-\u2010]$/u.test(daPagina.at(-1) ?? "")) sobra = daPagina.pop()!;
      for (const pedaco of daPagina) {
        leu = true;
        const deu = await falar(voz, pedaco);
        if (parou()) return;
        if (!deu) {
          pararDeOuvir();
          return void diz("Não deu para ler em voz alta");
        }
      }
    }
    pararDeOuvir();
    if (!leu) diz(leitura.escaneado ? "As páginas são imagens: não há texto para ouvir" : "Não há texto para ouvir daqui em diante");
  } catch (erro) {
    if (parou()) return;
    console.error(erro);
    pararDeOuvir();
    diz("Não deu para ler em voz alta");
  }
}
