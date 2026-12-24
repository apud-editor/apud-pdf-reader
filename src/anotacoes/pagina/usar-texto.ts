import { useEffect, useState } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import type { TextoDaPagina } from "../../leitura/texto/linhas.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { usarVersaoDoTexto } from "../../leitura/texto/usar-versao.ts";

/** O texto de uma página, quando chega. `null` na página: ninguém precisa dele agora. */
export function usarTexto(leitura: Pick<Leitura, "pdf">, pagina: number | null): TextoDaPagina | null {
  const versao = usarVersaoDoTexto(leitura.pdf, pagina);
  const [texto, setTexto] = useState<TextoDaPagina | null>(null);
  useEffect(() => {
    if (pagina === null) return;
    let vale = true;
    selecaoDe(leitura.pdf).texto(pagina).then(
      (t) => vale && setTexto(t),
      () => {}, // Uma página que não abriu não tem texto; quem avisa é a folha.
    );
    return () => void (vale = false);
  }, [leitura.pdf, pagina, versao]);
  return texto;
}
