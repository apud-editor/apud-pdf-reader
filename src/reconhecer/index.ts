// Reconhecer o texto de uma página que é imagem. Quem usa chama `criarLeitor()` e, no fim, `fechar()`.
import type { LeitorDePaginas } from "../contratos/reconhecer.ts";
import { Fila } from "./fila.ts";
import { MotorDoNavegador, type PedidoDeLeitura } from "./motor.ts";

export { paraTrechos } from "./trechos.ts";

/** Os trabalhadores fecham depois deste tempo sem página para ler. */
const PARADO = 60_000;

/** Um por núcleo do computador, deixando um livre. O teto é pela memória: cada um gasta centenas de MB. */
export function quantosTrabalhadores(nucleos: number): number {
  return Math.max(1, Math.min(8, nucleos - 1));
}

export function criarLeitor(ajustes: { maximo?: number; parado?: number } = {}): LeitorDePaginas {
  const maximo = ajustes.maximo ?? quantosTrabalhadores(navigator.hardwareConcurrency || 2);
  const fila = new Fila<PedidoDeLeitura, Awaited<ReturnType<MotorDoNavegador["rodar"]>>>(() => new MotorDoNavegador(), {
    maximo,
    parado: ajustes.parado ?? PARADO,
  });
  const lerPagina: LeitorDePaginas["lerPagina"] = (imagem, idioma, parar) => fila.rodar({ imagem, idioma }, idioma, parar);
  return {
    trabalhadores: maximo,
    lerPagina,
    ler: async (imagem, idioma, parar) => (await lerPagina(imagem, idioma, parar)).blocos,
    fechar: async () => fila.fechar(),
  };
}
