import { useEffect, useSyncExternalStore } from "react";
import type { Pagina, PdfAberto } from "../../contratos/pdf.ts";
import type { CorDaPagina } from "../../tema/tema.ts";
import { folhaInteira } from "../medidas.ts";
import { acharFiguras, figurasProntas, fotosDe, ouvirFiguras, type Fotos } from "./fotos.ts";

const NENHUMA: Fotos = { tipo: "nenhuma" };

/** O que fazer com as fotos desta página. `procura`: vale o trabalho de achar a figura inteira de cada uma. */
export function usarFotos(pdf: PdfAberto, folha: Pagina | null, tela: HTMLCanvasElement | null, cor: CorDaPagina, procura: boolean): Fotos {
  const fotos = cor === "branca" || !tela || !folha ? NENHUMA : fotosDe(tela, folhaInteira(folha), pdf.fotos?.(folha.numero) ?? null);
  const noMeio = cor === "escura" && fotos.tipo === "no-meio" ? folha!.numero : null;
  const inteiras = useSyncExternalStore(ouvirFiguras, () => (noMeio === null ? null : figurasProntas(pdf, noMeio)));
  useEffect(() => {
    if (procura && noMeio !== null) void acharFiguras(pdf, noMeio);
  }, [pdf, noMeio, procura]);
  return inteiras ?? fotos;
}
