// "Exportar…", no alto do painel Anotações (tela Ler 2 do protótipo).
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { usarLoja } from "../../pecas/loja.ts";
import { Menu } from "../../pecas/Menu.tsx";
import { conversasDe } from "../conversas.ts";
import { passa, type Filtro } from "../painel/filtro.ts";
import { copiarTudo, exportarMarkdown, exportarPdf, exportarWord, salvando } from "./saidas.ts";
import css from "./Exportar.module.css";

interface Props {
  leitura: Leitura;
  todas: readonly Anotacao[];
  /** O que o painel está mostrando. */
  filtro: Filtro;
}

export function Exportar({ leitura, todas, filtro }: Props) {
  const ocupado = usarLoja(salvando);
  // As respostas não se contam: vão com o comentário delas.
  const conversas = conversasDe(todas);
  const vao = conversas.comecam.filter((a) => passa(a, filtro, conversas));
  const quais = filtro === "todas" ? "Todas" : vao.length === 1 ? "Só a que está aparecendo" : `Só as ${vao.length} que estão aparecendo`;
  return (
    <Menu
      nome="Exportar"
      topo={quais}
      alinhar="fim"
      largura={262}
      itens={[
        { rotulo: "PDF com as anotações…", desligado: ocupado, aoClicar: () => void exportarPdf(leitura, filtro === "todas" ? "todas" : vao.map((a) => a.id)) },
        { rotulo: "Só as anotações, em Word…", desligado: ocupado, aoClicar: () => void exportarWord(leitura) },
        { rotulo: "Só as anotações, em Markdown…", desligado: ocupado, aoClicar: () => void exportarMarkdown(leitura) },
        { rotulo: "Copiar tudo", aoClicar: () => void copiarTudo(leitura) },
      ]}
      botao={(ligacao) => (
        <button type="button" {...ligacao} className={css.botao}>
          Exportar…
        </button>
      )}
    />
  );
}
