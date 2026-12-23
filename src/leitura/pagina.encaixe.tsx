// O meio da barra, por enquanto: a página atual e o tamanho. A página de ir e voltar é da parte 2a.
import type { Encaixe, Leitura } from "../encaixes/index.ts";
import { BotaoDeIcone, Grupo } from "../pecas/Botao.tsx";
import { usarDica } from "../pecas/Dica.tsx";
import { comandosDe, useVista } from "./comandos.ts";
import css from "./pagina.module.css";

function PaginaETamanho({ leitura }: { leitura: Leitura }) {
  const comandos = comandosDe(leitura);
  const pagina = useVista(leitura, (v) => v.pagina);
  const zoom = useVista(leitura, (v) => Math.round(v.zoom * 100));
  const { dono, dica } = usarDica({ nome: "Ajustar à largura" });
  return (
    <>
      <Grupo nome="Página">
        <span className={css.pagina}>
          <span className={css.numero}>{pagina}</span> de {leitura.pdf.paginas}
        </span>
      </Grupo>
      <Grupo nome="Tamanho">
        <BotaoDeIcone nome="Diminuir" atalho="Ctrl+-" icone="menos" tamanho={30} onClick={comandos.diminuir} />
        <button type="button" className={css.zoom} aria-label={`Ajustar à largura (agora ${zoom}%)`} onClick={comandos.ajustarLargura} {...dono}>
          {zoom}%
        </button>
        {dica}
        <BotaoDeIcone nome="Aumentar" atalho="Ctrl++" icone="adicionar" tamanho={30} onClick={comandos.aumentar} />
      </Grupo>
    </>
  );
}

export default { onde: "barra", id: "pagina-e-tamanho", ordem: 10, zona: "pagina", Componente: PaginaETamanho } satisfies Encaixe;
