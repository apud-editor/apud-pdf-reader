import { avisar } from "../pecas/Aviso.tsx";
import { ponte } from "../ponte/index.ts";

/** Abre a pasta no Windows, com o PDF escolhido. */
export const mostrarNaPasta = ({ caminho }: { caminho: string }): Promise<void> =>
  ponte.mostrarNaPasta(caminho).catch((erro: unknown) => {
    console.error(erro);
    avisar({ texto: "O PDF não está mais na pasta em que estava." });
  });
