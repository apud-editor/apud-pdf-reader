// A BUSCA DO INÍCIO: pelo nome, na hora; pelo texto, o que já está no índice, e o que for entrando nele.
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { peloNome, type PdfNoInicio } from "./estante.ts";
import { palavrasDe } from "./procurar.ts";
import type { Servico } from "./servico.ts";
import type { ComTexto } from "./textos.ts";

export interface Resultado {
  pdfs: readonly PdfNoInicio[];
  /** Em que página o texto foi achado. Quem foi achado pelo nome não está aqui. */
  paginas: ReadonlyMap<string, number>;
  /** O índice ainda não respondeu: é cedo para dizer que não há nada. */
  procurando: boolean;
}

const ESPERA = 200;
const DE_NOVO = 3000;
const NENHUMA: ReadonlyMap<string, number> = new Map();

export function usarBusca({ registro, textos }: Servico, escopo: readonly PdfNoInicio[], escrito: string): Resultado {
  const busca = palavrasDe(useDeferredValue(escrito)).join(" ");
  const [achado, setAchado] = useState({ busca: "", paginas: NENHUMA, acabou: false });

  useEffect(() => {
    if (!busca) return;
    const numero = textos.nova();
    const vistos = new Set<string>();
    let paginas = NENHUMA;
    let vale = true;
    let faltando = 0;
    const procurar = () => {
      relogio = undefined;
      const novos: ComTexto[] = [];
      for (const p of escopo) {
        const f = registro.ler(p.chave, p.marca);
        if (!f?.texto || vistos.has(`${p.chave}|${f.marca}`)) continue;
        vistos.add(`${p.chave}|${f.marca}`);
        novos.push([p.chave, f.marca]);
      }
      if (!novos.length && !faltando) return setAchado({ busca, paginas, acabou: true });
      faltando++;
      textos.procurar(numero, busca.split(" "), novos, (achados, fim) => {
        if (!vale) return;
        if (fim) faltando--;
        if (achados.length) paginas = new Map([...paginas, ...achados.map((a) => [a.chave, a.pagina] as const)]);
        setAchado({ busca, paginas, acabou: !faltando });
      });
    };
    let relogio: ReturnType<typeof setTimeout> | undefined = setTimeout(procurar, ESPERA);
    const solta = registro.textos.ouvir(() => (relogio ??= setTimeout(procurar, DE_NOVO)));
    return () => {
      vale = false;
      clearTimeout(relogio);
      solta();
    };
  }, [busca, escopo, registro, textos]);

  return useMemo(() => {
    if (!busca) return { pdfs: escopo, paginas: NENHUMA, procurando: false };
    const deste = achado.busca === busca;
    const noNome = peloNome(escopo, busca);
    const ja = new Set(noNome);
    const paginas = new Map([...(deste ? achado.paginas : NENHUMA)]);
    for (const p of noNome) paginas.delete(p.chave);
    return { pdfs: [...noNome, ...escopo.filter((p) => !ja.has(p) && paginas.has(p.chave))], paginas, procurando: !deste || !achado.acabou };
  }, [busca, escopo, achado]);
}
