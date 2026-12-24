import type { Leitura } from "../../encaixes/index.ts";
import { comandosDe, useSoTexto } from "../../leitura/comandos.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { BotaoDeBarra } from "../../pecas/Botao.tsx";
import type { NomeDoIcone } from "../../pecas/icones.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { fecharCartao } from "./gestos.ts";
import { ligar, sessaoDe, type Ferramenta } from "./sessao.ts";

interface Props {
  leitura: Leitura;
  ferramenta: Ferramenta;
  nome: string;
  icone: NomeDoIcone;
}

/** Um botão da barra que muda o que o mouse faz na folha. Só existe na página: do "Só o texto", volta a ela. */
export function BotaoDaFerramenta({ leitura, ferramenta, nome, icone }: Props) {
  const soTexto = useSoTexto(leitura);
  const ligado = usarLoja(sessaoDe(leitura)).ferramenta === ferramenta && !soTexto;
  return (
    <BotaoDeBarra
      nome={nome}
      icone={icone}
      ligado={ligado}
      onMouseDown={(e) => e.preventDefault()}
      onClick={async (e) => {
        // `detail` zero: veio do teclado ou do leitor de tela, e não há mouse para arrastar.
        const peloTeclado = e.detail === 0;
        await comandosDe(leitura).voltarAPagina();
        selecaoDe(leitura.pdf).limpar();
        fecharCartao(leitura);
        ligar(leitura, ligado ? null : ferramenta, peloTeclado);
      }}
    />
  );
}
