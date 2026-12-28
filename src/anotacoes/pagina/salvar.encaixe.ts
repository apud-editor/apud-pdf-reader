import type { Encaixe, Leitura } from "../../encaixes/index.ts";
import { falar } from "../../pecas/falar.tsx";
import { entregarTudo } from "../entregar.ts";
import { mostrarPorqueNaoGravou } from "./gravacao.ts";
import { LojaDaAba } from "./loja-da-aba.ts";

const temOQueSalvar = ({ anotacoes }: Leitura) => anotacoes instanceof LojaDaAba && anotacoes.temOQueSalvar();

async function salvar({ anotacoes: loja }: Leitura) {
  if (!(loja instanceof LojaDaAba)) return;
  // O comentário que ela ainda escreve também vai.
  entregarTudo(false);
  const tem = loja.temOQueSalvar();
  if (!tem && !loja.falta()) return;
  if (tem && (await loja.salvar())) falar("Salvo");
  // O aviso pode ser o mesmo da outra vez, já fechado.
  else mostrarPorqueNaoGravou(loja);
}

export default {
  onde: "mais",
  id: "salvar",
  ordem: 100,
  rotulo: "Salvar",
  atalho: "Ctrl+S",
  desligado: (l) => !temOQueSalvar(l),
  aoClicar: (l) => void salvar(l),
  quandoMudar: (aviso, l) => {
    let antes = temOQueSalvar(l);
    return l.anotacoes.ouvir(() => {
      const agora = temOQueSalvar(l);
      if (agora !== antes) aviso();
      antes = agora;
    });
  },
} satisfies Encaixe;
