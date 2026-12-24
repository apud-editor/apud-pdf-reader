import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import { comandosDe } from "../leitura/comandos.ts";
import type { FonteDeRecado } from "../leitura/Recados.tsx";
import { pedirCopia } from "../nada-se-perde/pedido.ts";
import { irAoCampo, sessaoDoFormulario } from "./ir.ts";
import { entradaDe, osQueContam, osQueFaltam, proximoQueFalta } from "./ordem.ts";

const recado: FonteDeRecado = {
  id: "formulario",
  ordem: 10,
  quandoMudar: (leitura, aviso) => leitura.anotacoes.ouvir(aviso),
  de(leitura) {
    const loja = leitura.anotacoes;
    const campos = loja.campos?.() ?? [];
    if (!osQueContam(campos).length) return null;
    const faltam = osQueFaltam(campos).length;
    if (faltam)
      return {
        texto: faltam === 1 ? "Falta 1 campo" : `Faltam ${faltam} campos`,
        acao: {
          nome: "Próximo campo",
          aoClicar: () => {
            const vai = proximoQueFalta(loja.campos!(), sessaoDoFormulario(leitura).ultimo, comandosDe(leitura).vista().pagina);
            if (vai) irAoCampo(leitura, entradaDe(vai));
          },
        },
      };
    // Um PDF que já veio todo preenchido, e em que ninguém mexeu, não tem o que dizer.
    const aoAbrir = loja instanceof LojaDaAba ? loja.formulario().campos : campos;
    if (aoAbrir === campos) return null;
    return { texto: "Tudo preenchido", acao: { nome: "Salvar uma cópia…", aoClicar: () => pedirCopia(leitura) } };
  },
};
export default recado;
