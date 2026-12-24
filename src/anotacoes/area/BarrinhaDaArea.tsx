import { useMemo, useState } from "react";
import type { Cor } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { BotaoDeIcone, FioEmPe } from "../../pecas/Botao.tsx";
import { BotaoComNome } from "../pagina/BotaoComNome.tsx";
import { Cores } from "../pagina/Cores.tsx";
import { Fila } from "../pagina/Fila.tsx";
import { comentarArea, marcarArea } from "../pagina/gestos.ts";
import { ligar, type AreaNova } from "../pagina/sessao.ts";
import { copiarComoImagem } from "./copiar-imagem.ts";

interface Props {
  leitura: Leitura;
  area: AreaNova;
  /** Devolve o foco às folhas. */
  aoSair: () => void;
}

/** O que dá para fazer com o pedaço marcado. Cada coisa termina o "Selecionar área". */
export function BarrinhaDaArea({ leitura, area, aoSair }: Props) {
  const { pagina, quadro } = area;
  const onde = useMemo(() => [{ pagina, quadros: [quadro] }], [pagina, quadro]);
  const [copiando, setCopiando] = useState(false);
  const pronto = () => {
    aoSair();
    ligar(leitura, null);
  };
  return (
    <Fila leitura={leitura} partes={onde} passa="do-comeco" semLugar="dentro" aria-label="Área selecionada" aoDesistir={pronto}>
      <Cores
        semSublinhar
        aoEscolher={(cor) => {
          marcarArea(leitura, area, cor as Cor);
          pronto();
        }}
      />
      <FioEmPe />
      <BotaoComNome
        nome="Comentar"
        icone="comentario"
        forte
        onClick={() => {
          pronto();
          comentarArea(leitura, area);
        }}
      />
      <BotaoComNome
        nome="Copiar como imagem"
        icone="imagem"
        forte
        aria-busy={copiando || undefined}
        onClick={async () => {
          if (copiando) return;
          setCopiando(true);
          const copiou = await copiarComoImagem(leitura, area);
          setCopiando(false);
          // Se não copiou, a área fica para tentar de novo.
          if (copiou) pronto();
        }}
      />
      <BotaoDeIcone nome="Cancelar" icone="fechar" tamanho={28} onClick={pronto} />
    </Fila>
  );
}
