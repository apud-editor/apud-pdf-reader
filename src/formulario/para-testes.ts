import exemplo from "../../testes/contratos/formulario.json";
import type { Campo, Formulario, LugarDoCampo } from "../contratos/formulario.ts";

/** A ficha de prova, como a oficina a lê. */
export const ficha = exemplo as Formulario & { recusa: null };

export const lugar = (l: Partial<LugarDoCampo> = {}): LugarDoCampo => ({
  pagina: 1, quadro: { x1: 100, y1: 700, x2: 300, y2: 727 }, noPdfJs: "1R", ordem: 0, giro: 0, letra: 11, alinhar: "inicio", estado: null, nome: null, ...l,
});

export const campo = (id: string, c: Partial<Campo> = {}): Campo => ({
  id, nome: id, tipo: "texto", valor: [], soLeitura: false, limite: null, casas: false, senha: false, varias: false, desmarca: false, escreve: false, opcoes: [], lugares: [lugar({ noPdfJs: `${id}R` })], ...c,
});

export const formularioDe = (...campos: Campo[]): Formulario & { recusa: null } => ({ campos, contas: false, mascaras: false, soNoAdobe: false, recusa: null });
