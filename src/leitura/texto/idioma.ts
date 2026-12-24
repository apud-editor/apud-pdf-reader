import { useEffect, useState } from "react";
import type { PdfAberto } from "../../contratos/pdf.ts";

const perguntados = new WeakMap<PdfAberto, Promise<string | undefined>>();

/** O idioma do PDF, se ele diz: o leitor de tela lê um texto em inglês com a voz de inglês. */
export function usarIdioma(pdf: PdfAberto): string | undefined {
  const [idioma, setIdioma] = useState<string>();
  useEffect(() => {
    let vale = true;
    let pedido = perguntados.get(pdf);
    if (!pedido) {
      const diz = async () => (await pdf.informacoes()).idioma ?? undefined;
      perguntados.set(pdf, (pedido = diz().then((i) => (i && /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(i) ? i : undefined)).catch(() => undefined)));
    }
    void pedido.then((i) => vale && setIdioma(i));
    return () => void (vale = false);
  }, [pdf]);
  return idioma;
}
