// O lado de dentro do trabalhador: junta as páginas que chegam e, com o resto, faz o arquivo.
import type { Resto } from "./acabar.ts";
import type { PaginaSeparada } from "./entender/separar.ts";

export type ParaAcabar = { pagina: PaginaSeparada } | { resto: Resto };
export type Acabado<T> = { pronto: T } | { erro: string };

export function trabalhar<T>(acabar: (paginas: PaginaSeparada[], resto: Resto) => Promise<T>): void {
  const paginas: PaginaSeparada[] = [];
  const responder = (acabado: Acabado<T>) => postMessage(acabado);
  onmessage = ({ data }: MessageEvent<ParaAcabar>) => {
    if ("pagina" in data) paginas.push(data.pagina);
    else
      acabar(paginas, data.resto).then(
        (pronto) => responder({ pronto }),
        (erro: unknown) => responder({ erro: erro instanceof Error ? (erro.stack ?? erro.message) : String(erro) }),
      );
  };
}
