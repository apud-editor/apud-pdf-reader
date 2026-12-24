import type { Encaixe, Leitura } from "../encaixes/index.ts";
import { BotaoDeIcone } from "../pecas/Botao.tsx";
import { usarAtalhos } from "../pecas/teclado.ts";
import { abrirImprimir } from "./abertas.ts";

function Imprimir({ leitura }: { leitura: Leitura }) {
  const abrir = () => abrirImprimir(leitura);
  usarAtalhos({ "Ctrl+P": abrir });
  return <BotaoDeIcone nome="Imprimir" atalho="Ctrl+P" icone="imprimir" onClick={abrir} />;
}

export default { onde: "barra", id: "imprimir", ordem: 50, zona: "ver", Componente: Imprimir } satisfies Encaixe;
