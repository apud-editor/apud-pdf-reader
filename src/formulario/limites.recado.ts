import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import type { FonteDeRecado } from "../leitura/Recados.tsx";

const FAZ_CONTAS = "Este formulário faz contas sozinho, mas não aqui. Os totais não mudam.";
const ARRUMA = "Aqui o formulário não arruma as datas e os números. Escreva como devem ficar.";
const SO_NO_ADOBE = "Este formulário só abre no Adobe Acrobat.";

/** O que o formulário faria sozinho com o programa de dentro dele, que aqui nunca roda. */
const recado: FonteDeRecado = {
  id: "limites-do-formulario",
  ordem: 9,
  quandoMudar: (leitura, aviso) => leitura.anotacoes.ouvir(aviso),
  de(leitura) {
    if (!(leitura.anotacoes instanceof LojaDaAba)) return null;
    const { contas, mascaras, soNoAdobe } = leitura.anotacoes.formulario();
    const texto = soNoAdobe ? SO_NO_ADOBE : contas ? FAZ_CONTAS : mascaras ? ARRUMA : null;
    return texto ? { texto } : null;
  },
};
export default recado;
