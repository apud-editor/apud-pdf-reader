import type { Leitura } from "../../encaixes/index.ts";
import { usarPaineis } from "../../moldura/QuadroDaLeitura.tsx";
import { BotaoDeIcone, FioEmPe } from "../../pecas/Botao.tsx";
import { Escolha } from "../../pecas/Escolher.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { encaixesDe } from "../../encaixes/index.ts";
import { focarAsFolhas } from "./folhas.ts";
import { abaDe, painelDe, type AbaDoPainel } from "./painel.ts";
import { Paginas } from "./Paginas.tsx";
import { Sumario } from "./Sumario.tsx";
import css from "./Painel.module.css";

export const PAINEL = "paginas";

/** O primeiro botão da barra. O traço só existe quando há outro botão depois dele. */
export function BotaoDoPainel() {
  const paineis = usarPaineis();
  const alternar = () => {
    // Fechar o painel com o foco dentro dele deixaria o teclado sem lugar.
    const foco = document.activeElement;
    if (paineis.aberto(PAINEL) && foco?.closest(`[data-painel="${PAINEL}"]`)) focarAsFolhas(foco);
    paineis.alternar(PAINEL);
  };
  usarAtalhos({ F4: alternar });
  const temMais = encaixesDe("barra").some((b) => b.zona === "fazer" && b.ordem > 10);
  return (
    <>
      <BotaoDeIcone nome="Páginas e sumário" atalho="F4" icone="paginas-e-sumario" ligado={paineis.aberto(PAINEL)} onClick={alternar} />
      {temMais && <FioEmPe />}
    </>
  );
}

const ABAS: readonly { valor: AbaDoPainel; nome: string }[] = [
  { valor: "paginas", nome: "Páginas" },
  { valor: "sumario", nome: "Sumário" },
];

export function PaginasESumario({ leitura }: { leitura: Leitura }) {
  const loja = painelDe(leitura.pdf);
  const painel = usarLoja(loja);
  const aba = abaDe(painel);
  return (
    <div role="complementary" aria-label="Páginas e sumário" className={css.painel} data-painel={PAINEL}>
      {/* Um instante, na primeira vez: ainda não se sabe se o PDF tem sumário. */}
      {aba && (
        <>
          <div className={css.abas}>
            <Escolha nome="O que mostrar" opcoes={ABAS} valor={aba} aoMudar={(a) => loja.mudar((p) => ({ ...p, aba: a }))} />
          </div>
          {aba === "paginas" ? (
            <Paginas leitura={leitura} />
          ) : painel.sumario?.length ? (
            <Sumario leitura={leitura} itens={painel.sumario} />
          ) : (
            painel.sumario && <p className={css.vazio}>Este PDF não tem sumário</p>
          )}
        </>
      )}
    </div>
  );
}
