// NO PAINEL, em "Na página": as duas assinaturas da pessoa, e a rubrica nas outras páginas.
import { useState } from "react";
import { Botao, BotaoDeBarra } from "../../pecas/Botao.tsx";
import { CaixaDeMarcar } from "../../pecas/Escolher.tsx";
import { Icone } from "../../pecas/icones.tsx";
import type { DasOpcoes } from "../index.ts";
import { usarSessao } from "../molde/contexto.ts";
import { comOutras, marcarAsOutras, trocarNasOutras, type Escolhas } from "./escolhas.ts";
import { apagar, trocar, usarMinhas } from "./guardadas.ts";
import { enderecoDe, type Imagem, type Qual } from "./imagem.ts";
import { NovaAssinatura } from "./NovaAssinatura.tsx";
import css from "./Painel.module.css";

const NOMES: Record<Qual, { vazia: string; por: string; nova: string; apagar: string }> = {
  assinatura: { vazia: "Assinatura…", por: "Pôr a assinatura na página", nova: "Nova assinatura…", apagar: "Apagar a assinatura" },
  rubrica: { vazia: "Rubrica…", por: "Pôr a rubrica na página", nova: "Nova rubrica…", apagar: "Apagar a rubrica" },
};

export function SuaAssinatura({ arquivos: [arquivo], opcoes, mudar, desligada }: DasOpcoes<Escolhas>) {
  const minhas = usarMinhas();
  const sessao = usarSessao();
  const [fazendo, setFazendo] = useState<Qual | null>(null);
  const { nasPaginas } = opcoes;
  const outra: Qual = opcoes.lugar === "assinatura" ? "rubrica" : "assinatura";
  /** Nulo com os dois lugares vazios. */
  const escolhido = minhas[opcoes.lugar] ? opcoes.lugar : minhas[outra] ? outra : null;
  const semPagina = desligada || !arquivo;

  const usar = (qual: Qual) => (imagem: Imagem, noComputador: boolean) => {
    trocar(qual, imagem, noComputador);
    // Com o PDF ainda abrindo, ela espera por ele. Sem nenhum PDF, só se guarda.
    const temPdf = sessao.estado.arquivos.length > 0;
    mudar({ ...(qual === "rubrica" && comOutras(opcoes, trocarNasOutras(nasPaginas, imagem))), lugar: qual, pedida: temPdf ? { qual, imagem } : null });
    setFazendo(null);
  };
  const lugar = (qual: Qual) => {
    const imagem = minhas[qual];
    if (!imagem)
      return (
        <button type="button" className={css.vazio} disabled={desligada} onClick={() => setFazendo(qual)}>
          <Icone nome="adicionar" tamanho={18} />
          {NOMES[qual].vazia}
        </button>
      );
    return (
      <button type="button" className={css.cheio} aria-label={NOMES[qual].por} aria-current={qual === escolhido || undefined} disabled={semPagina} onClick={() => mudar({ lugar: qual, pedida: { qual, imagem } })}>
        <img src={enderecoDe(imagem)} alt="" draggable={false} />
      </button>
    );
  };

  return (
    <>
      <section aria-label="Sua assinatura" className={css.sua}>
        <div className={css.alto}>
          <h2>Sua assinatura</h2>
          {escolhido && <BotaoDeBarra nome="Apagar" title={NOMES[escolhido].apagar} disabled={desligada} onClick={() => apagar(escolhido)} />}
        </div>
        <div className={css.lugares}>
          {lugar("assinatura")}
          {lugar("rubrica")}
        </div>
        {escolhido && (
          <Botao className={css.nova} disabled={desligada} onClick={() => setFazendo(escolhido)}>
            {NOMES[escolhido].nova}
          </Botao>
        )}
      </section>
      <div className={css.outras}>
        <CaixaDeMarcar
          nome="Rubricar as outras páginas"
          marcada={!!nasPaginas.nasOutras}
          aoMudar={(sim) => mudar(comOutras(opcoes, marcarAsOutras(nasPaginas, sim ? minhas.rubrica : null)))}
          desligada={semPagina || arquivo.paginas < 2 || (!minhas.rubrica && !nasPaginas.nasOutras)}
        />
      </div>
      {fazendo && <NovaAssinatura qual={fazendo} aoFechar={() => setFazendo(null)} aoUsar={usar(fazendo)} />}
    </>
  );
}
