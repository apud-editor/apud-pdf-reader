import { useRef, useState } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { comandosDe, useSoTexto } from "../../leitura/comandos.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { BotaoDeBarra, BotaoDeIcone } from "../../pecas/Botao.tsx";
import { Icone } from "../../pecas/icones.tsx";
import { Janelinha } from "../../pecas/Janelinha.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { Cores } from "./Cores.tsx";
import { fecharCartao, grifar } from "./gestos.ts";
import { guardarMarca, usarMarcaAtual, type Marca } from "./marca.ts";
import { ligar, sessaoDe } from "./sessao.ts";
import { trechoSelecionado } from "./trecho.ts";
import css from "./Grifar.module.css";

/** "Grifar", com a cor de agora embaixo, e a seta que abre as cores. */
export function Grifar({ leitura }: { leitura: Leitura }) {
  const marca = usarMarcaAtual();
  const soTexto = useSoTexto(leitura);
  const grifando = usarLoja(sessaoDe(leitura)).ferramenta === "grifar" && !soTexto;
  const grupo = useRef<HTMLSpanElement>(null);
  const [escolhendo, setEscolhendo] = useState(false);

  /** Com um trecho selecionado, grifa e pronto. Sem, liga ou desliga. Só se grifa na página: do "Só o texto", volta a ela. */
  const usar = async (com: Marca, liga: boolean) => {
    setEscolhendo(false);
    await comandosDe(leitura).voltarAPagina();
    const partes = await trechoSelecionado(leitura);
    if (partes.length) {
      grifar(leitura, partes, com);
      selecaoDe(leitura.pdf).limpar();
    } else {
      fecharCartao(leitura);
      ligar(leitura, liga ? "grifar" : null);
    }
  };

  return (
    <span
      ref={grupo}
      className={css.grupo}
      data-ligado={grifando || undefined}
      tabIndex={-1}
      // As cores abrem embaixo dos dois botões; ao fechar, o foco volta para a seta.
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.querySelectorAll("button")[1]?.focus()}
    >
      <BotaoDeBarra
        nome="Grifar"
        icone={<Icone nome="grifar" faixa={marca === "sublinhado" ? "currentColor" : `var(--traco-${marca})`} />}
        ligado={grifando}
        importante
        className={css.grifar}
        // O clique não pode desfazer a seleção.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void usar(marca, !grifando)}
      />
      <BotaoDeIcone
        nome="Cor do grifo"
        icone={<Icone nome="seta-baixo" tamanho={14} />}
        className={css.seta}
        aria-haspopup="dialog"
        aria-expanded={escolhendo}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setEscolhendo(!escolhendo)}
      />
      {escolhendo && (
        <Janelinha ancora={grupo.current!} aoFechar={() => setEscolhendo(false)} role="dialog" aria-label="Cor do grifo" onMouseDown={(e) => e.preventDefault()}>
          <div className={css.cores}>
            <Cores
              grandes
              atual={marca}
              aoEscolher={(nova) => {
                guardarMarca(nova);
                void usar(nova, true);
              }}
            />
          </div>
        </Janelinha>
      )}
    </span>
  );
}
