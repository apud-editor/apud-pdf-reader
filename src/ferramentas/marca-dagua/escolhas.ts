// O QUE A PESSOA ESCOLHEU: que marca é, e como ela fica.
import { useEffect, useMemo, useState } from "react";
import type { Posicao, Tipo } from "./conta.ts";
import { abrirLetra, CORES, escrever, type Figura, type Forca, type NomeDaCor } from "./figura.ts";

export type Escolhida = { estado: "nenhuma" | "olhando" } | { estado: "pronta"; nome: string; figura: Figura } | { estado: "nao-deu"; nome: string; frase: string };

export interface Escolhas {
  tipo: Tipo;
  texto: string;
  imagem: Escolhida;
  posicao: Posicao;
  cor: NomeDaCor;
  forca: Forca;
}

export const COMECO: Escolhas = { tipo: "texto", texto: "CÓPIA", imagem: { estado: "nenhuma" }, posicao: "atravessada", cor: "cinza", forca: "clara" };

export const temMarca = ({ tipo, texto, imagem }: Escolhas) => (tipo === "texto" ? texto.trim() !== "" : imagem.estado === "pronta");

const daImagem = ({ imagem }: Escolhas) => (imagem.estado === "pronta" ? imagem.figura : null);

/** O que vai para o PDF. */
export async function figuraDe(escolhas: Escolhas): Promise<Figura | null> {
  if (escolhas.tipo === "imagem") return daImagem(escolhas);
  const texto = escolhas.texto.trim();
  await abrirLetra(texto);
  return escrever(texto, CORES[escolhas.cor]);
}

/** O mesmo, para mostrar. Enquanto a letra não chega, fica o que se via: na letra errada, o texto teria outro tamanho. */
export function usarFigura(escolhas: Escolhas): Figura | null {
  const { tipo, cor } = escolhas;
  const texto = tipo === "texto" ? escolhas.texto.trim() : "";
  const [pronto, setPronto] = useState("");
  useEffect(() => {
    let vale = true;
    const chegou = () => vale && setPronto(texto);
    void abrirLetra(texto).then(chegou, chegou);
    return () => void (vale = false);
  }, [texto]);
  const escrito = useMemo(() => (texto && pronto ? escrever(pronto, CORES[cor]) : null), [!texto, pronto, cor]);
  return tipo === "texto" ? escrito : daImagem(escolhas);
}
