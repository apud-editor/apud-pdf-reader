import { useEffect, useState } from "react";
import type { PdfAberto } from "../../contratos/pdf.ts";
import { idiomaDoPdf } from "../../reconhecer/idiomas.ts";

const perguntados = new WeakMap<PdfAberto, Promise<string | undefined>>();
/** O palpite lê até oito páginas. Junto com a primeira, ele a faria demorar mais a aparecer. */
const DEPOIS = 500;
/** Num PDF quase todo de imagens, o palpite olharia as páginas uma a uma. Passado isto, vale o idioma do programa. */
const PRAZO = 3000;

async function palpite(pdf: PdfAberto): Promise<string | undefined> {
  await new Promise((r) => setTimeout(r, DEPOIS));
  const idioma = await idiomaDoPdf(pdf, AbortSignal.timeout(PRAZO));
  // O que o PDF diz ter pode ser qualquer coisa: só vale o que tem a forma de um idioma ("pt", "pt-BR").
  return /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(idioma) ? idioma : undefined;
}

/** O idioma em que o PDF está escrito: o leitor de tela lê um texto em inglês com a voz de inglês. */
export function usarIdioma(pdf: PdfAberto, temTexto: boolean): string | undefined {
  const [idioma, setIdioma] = useState<string>();
  useEffect(() => {
    if (!temTexto) return;
    let vale = true;
    let pedido = perguntados.get(pdf);
    if (!pedido) {
      perguntados.set(pdf, (pedido = palpite(pdf).catch(() => undefined)));
    }
    void pedido.then((i) => vale && setIdioma(i));
    return () => void (vale = false);
  }, [pdf, temTexto]);
  return idioma;
}
