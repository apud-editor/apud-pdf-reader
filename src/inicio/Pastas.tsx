import { INICIO, irPara, usarAbas } from "../moldura/abas.ts";
import { LinhaDaLateral } from "../moldura/Lateral.tsx";
import { avisar } from "../pecas/Aviso.tsx";
import { Icone } from "../pecas/icones.tsx";
import { usarLoja } from "../pecas/loja.ts";
import { MenuDeContexto } from "../pecas/Menu.tsx";
import type { PastaNoInicio } from "./estante.ts";
import { usarMenuDeContexto } from "./MenuDoPdf.tsx";
import { escolherPasta, usarServico, type Servico } from "./servico.ts";
import css from "./Pastas.module.css";

/** As pastas da pessoa, na barra lateral. */
export function Pastas({ fina }: { fina: boolean }) {
  const s = usarServico();
  const pastas = usarLoja(s.estante.pastas);
  const { inicio } = usarAbas();
  const menu = usarMenuDeContexto<PastaNoInicio>();
  const aberta = "tela" in inicio && inicio.tela === INICIO ? inicio.parametro : undefined;
  return (
    <>
      {fina ? <hr className={css.fio} /> : <h2 className={css.titulo}>Pastas</h2>}
      {pastas?.map((p) => (
        <div key={p.caminho} className={css.pasta} onContextMenu={(e) => menu.pedir(e, p)}>
          <LinhaDaLateral nome={p.nome} icone="pasta" fina={fina} ativa={aberta === p.caminho} aoClicar={() => irPara(INICIO, p.caminho)} />
          {!fina && p.estado === "sumiu" && <span className={css.sumiu}>sumiu</span>}
        </div>
      ))}
      <LinhaDaLateral
        nome="Adicionar pasta…"
        icone="adicionar"
        fina={fina}
        aoClicar={() => void adicionarPasta(s)}
      />
      {menu.aberto && (
        <MenuDeContexto
          {...menu.aberto}
          nome={menu.aberto.de.nome}
          itens={[{ rotulo: "Tirar do Início", icone: <Icone nome="fechar" tamanho={18} />, aoClicar: () => void tirarPasta(s, menu.aberto!.de, aberta) }]}
          aoFechar={menu.fechar}
        />
      )}
    </>
  );
}

/** "Adicionar pasta…": a janela do Windows e, escolhida, a tela da pasta. */
export async function adicionarPasta(s: Servico) {
  const caminho = await escolherPasta(s);
  if (caminho) irPara(INICIO, caminho);
}

/** Nada se apaga: a pasta e o que há nela continuam no computador. */
export async function tirarPasta(s: Servico, { caminho, nome }: PastaNoInicio, aberta?: string) {
  try {
    await s.estante.tirar(caminho);
  } catch (erro) {
    console.error("tirar a pasta:", erro);
    avisar({ id: "pastas-do-inicio", texto: `Não consegui tirar ${nome} do Início`, naoGravou: true });
    return;
  }
  if (aberta === caminho) irPara(INICIO);
  avisar({ id: "tirou-do-inicio", texto: `${nome} saiu do Início` });
}
