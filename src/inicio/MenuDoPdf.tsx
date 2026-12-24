import { useCallback, useState, type MouseEvent } from "react";
import { avisar } from "../pecas/Aviso.tsx";
import { Icone } from "../pecas/icones.tsx";
import { MenuDeContexto, type ItemDeMenu } from "../pecas/Menu.tsx";
import { ponte } from "../ponte/index.ts";
import type { PdfNoInicio } from "./estante.ts";

/** O botão direito em cima de uma capa, ou a tecla de menu com o foco nela. */
export type AoPedirMenu = (e: MouseEvent<HTMLElement>, pdf: PdfNoInicio) => void;

interface Aberto<T> {
  de: T;
  onde: { x: number; y: number };
  dono: HTMLElement;
  teclado: boolean;
}

/** Guarda de quem é o menu aberto e onde ele aparece. */
export function usarMenuDeContexto<T>() {
  const [aberto, setAberto] = useState<Aberto<T> | null>(null);
  const pedir = useCallback((e: MouseEvent<HTMLElement>, de: T) => {
    e.preventDefault();
    const teclado = e.button !== 2;
    const dono = e.currentTarget.querySelector<HTMLElement>("button:focus") ?? e.currentTarget.querySelector<HTMLElement>("button")!;
    const caixa = dono.getBoundingClientRect();
    // Pela tecla, o menu sai do canto da peça que tem o foco.
    setAberto({ de, dono, teclado, onde: teclado ? { x: caixa.left + 12, y: Math.min(caixa.bottom, window.innerHeight) - 12 } : { x: e.clientX, y: e.clientY } });
  }, []);
  return { aberto, pedir, fechar: useCallback(() => setAberto(null), []) };
}

interface Props {
  aberto: Aberto<PdfNoInicio>;
  favorito: boolean;
  aoFavoritar: (pdf: PdfNoInicio) => void;
  /** Só no Início: numa pasta, o que está nela está nela. */
  aoTirar?: (pdf: PdfNoInicio) => void;
  aoFechar: () => void;
}

export function MenuDoPdf({ aberto: { de: pdf, ...lugar }, favorito, aoFavoritar, aoTirar, aoFechar }: Props) {
  const itens: ItemDeMenu[] = [
    { rotulo: favorito ? "Tirar dos favoritos" : "Favoritar", icone: <Icone nome="favorito" tamanho={18} />, aoClicar: () => aoFavoritar(pdf) },
    { rotulo: "Mostrar na pasta", icone: <Icone nome="pasta" tamanho={18} />, aoClicar: () => mostrarNaPasta(pdf) },
  ];
  if (aoTirar) itens.push("fio", { rotulo: "Tirar do Início", icone: <Icone nome="fechar" tamanho={18} />, aoClicar: () => aoTirar(pdf) });
  return <MenuDeContexto {...lugar} nome={pdf.nome} itens={itens} aoFechar={aoFechar} />;
}

const mostrarNaPasta = ({ caminho, nome }: PdfNoInicio) =>
  void ponte.mostrarNaPasta(caminho).catch((erro) => {
    console.warn("mostrar na pasta:", erro);
    avisar({ texto: `Não encontrei ${nome}` });
  });
