// O QUE FICA DE GUARDA em cada PDF aberto: a janela "Salvar uma cópia…", o aviso das páginas que não abriram e a marca do
// arquivo, para achá-lo se ele mudar de pasta.
import { useEffect, useRef, useState } from "react";
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import type { Leitura } from "../encaixes/index.ts";
import { useVista } from "../leitura/comandos.ts";
import { identificar } from "../leitura/onde-parou.ts";
import { saltar } from "../leitura/saltar.ts";
import { avisar, tirarAviso } from "../pecas/Aviso.tsx";
import { usarLoja } from "../pecas/loja.ts";
import type { Salvo } from "../ponte/salvar.ts";
import { JanelaDaCopia } from "./JanelaDaCopia.tsx";
import { largarCopia, pedidoDeCopia } from "./pedido.ts";
import { foiRemontado, paginasPerdidas } from "./remontado.ts";

interface Props {
  leitura: Leitura;
  naFrente: boolean;
  /** A pessoa continua numa cópia, na mesma aba. */
  aoContinuar: (copia: Salvo) => void;
  /** As anotações demoraram a chegar, e só então se soube que faltam páginas na tela. */
  aoFaltarPaginas: () => void;
}

export function NadaSePerde({ leitura, naFrente, aoContinuar, aoFaltarPaginas }: Props) {
  useEffect(() => () => largarCopia(leitura), [leitura]);
  const copiando = usarLoja(pedidoDeCopia) === leitura;
  const faltaram = useRef(aoFaltarPaginas);
  useEffect(() => {
    faltaram.current = aoFaltarPaginas;
  });

  useEffect(() => {
    const { anotacoes: loja, pdf, caminho } = leitura;
    if (!(loja instanceof LojaDaAba) || foiRemontado(pdf)) return;
    let paginas = loja.paginas();
    const ver = () => {
      const marca = loja.marca();
      if (marca) identificar(caminho, marca);
      if (loja.paginas() === paginas) return;
      paginas = loja.paginas();
      if (paginas > pdf.paginas && !loja.falta()) faltaram.current();
    };
    ver();
    return loja.ouvir(ver);
  }, [leitura]);

  return (
    <>
      {naFrente && <PaginasQueNaoAbriram leitura={leitura} />}
      {copiando && <JanelaDaCopia leitura={leitura} aoFechar={() => largarCopia(leitura)} aoContinuar={aoContinuar} />}
    </>
  );
}

let quantos = 0;
const lista = new Intl.ListFormat("pt-BR");

/** "A página 4 não abriu", com "Ir até ela" (tela Ler 22). A que já está na tela diz isso no lugar dela. */
function PaginasQueNaoAbriram({ leitura }: { leitura: Leitura }) {
  const falhas = useVista(leitura, (v) => v.falhas);
  const pagina = useVista(leitura, (v) => v.pagina);
  const ate = useVista(leitura, (v) => v.ate);
  const jaDitas = useRef(new Set<number>());
  const [id] = useState(() => `paginas-que-nao-abriram-${++quantos}`);
  useEffect(() => () => tirarAviso(id), [id]);
  useEffect(() => {
    const todas = [...new Set([...paginasPerdidas(leitura.pdf), ...falhas])].sort((a, b) => a - b);
    const novas = todas.filter((n) => !jaDitas.current.has(n));
    if (!novas.length) return;
    for (const n of novas) jaDitas.current.add(n);
    if (novas.every((n) => n >= pagina && n <= ate)) return;
    const [primeira] = todas;
    const uma = todas.length === 1;
    const texto = uma ? `A página ${primeira} não abriu` : todas.length <= 5 ? `As páginas ${lista.format(todas.map(String))} não abriram` : `${todas.length} páginas não abriram`;
    avisar({ id, texto, acoes: [{ nome: uma ? "Ir até ela" : "Ir até a primeira", aoClicar: () => saltar(leitura, { pagina: primeira! }) }] });
  }, [falhas, leitura, pagina, ate, id]);
  return null;
}
