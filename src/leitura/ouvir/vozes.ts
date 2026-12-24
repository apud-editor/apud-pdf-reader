// AS VOZES. Só as instaladas no computador: uma voz "online" (as do Edge) manda o texto para a internet, e nada sai do
// computador (CLAUDE.md, regra 2).

/** O idioma de quem não diz o seu. */
export const PADRAO = "pt-BR";
/** Quanto se espera o navegador listar as vozes. */
export const ESPERA_DAS_VOZES = 2000;

const igual = (idioma: string) => idioma.replaceAll("_", "-").toLowerCase();
const lingua = (idioma: string) => igual(idioma).split("-")[0]!;

/** A voz do computador para aquele idioma, ou nenhuma. Nunca devolve uma voz de fora. */
export function escolherVoz(vozes: readonly SpeechSynthesisVoice[], idioma: string): SpeechSynthesisVoice | null {
  const pedido = igual(idioma);
  const daLingua = vozes.filter((v) => v.localService === true && lingua(v.lang) === lingua(pedido));
  const melhor = (quais: SpeechSynthesisVoice[]) => quais.find((v) => v.default) ?? quais[0];
  const exata = (qual: string) => melhor(daLingua.filter((v) => igual(v.lang) === qual));
  return exata(pedido) ?? (lingua(pedido) === "pt" ? exata("pt-br") : undefined) ?? melhor(daLingua) ?? null;
}

/** As vozes chegam um pouco depois de o programa abrir: se ainda não há uma que sirva, espera a lista mudar. */
export function acharVoz(voz: SpeechSynthesis, idioma: string): Promise<SpeechSynthesisVoice | null> {
  const agora = escolherVoz(voz.getVoices(), idioma);
  if (agora) return Promise.resolve(agora);
  return new Promise((resolve) => {
    const acaba = () => {
      clearTimeout(relogio);
      voz.removeEventListener("voiceschanged", mudou);
      resolve(escolherVoz(voz.getVoices(), idioma));
    };
    const mudou = () => escolherVoz(voz.getVoices(), idioma) && acaba();
    const relogio = setTimeout(acaba, ESPERA_DAS_VOZES);
    voz.addEventListener("voiceschanged", mudou);
  });
}
