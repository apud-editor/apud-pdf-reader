import { comparar } from "../../comparar/index.ts";
import { mostrarMudancas } from "../../leitura/ao-lado/comparando.ts";
import { motorDeTela } from "../../leitura/motor/index.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { moldeDeComparar } from "./comparar.tsx";

export default ferramenta(FICHAS.comparar, moldeDeComparar({ comparar, motor: motorDeTela, criarLeitor: async () => (await import("../../reconhecer/index.ts")).criarLeitor(), mostrar: mostrarMudancas }));
