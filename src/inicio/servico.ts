// O QUE ANDA POR TRÁS DO INÍCIO, um só para o programa todo: a estante, as capas, o índice da busca e o que cada tela
// mostra. Começa na primeira vez que o Início aparece.
import { useEffect } from "react";
import { paradas } from "../leitura/onde-parou.ts";
import { abas, INICIO, usarAbas } from "../moldura/abas.ts";
import { avisar } from "../pecas/Aviso.tsx";
import { criarLoja, usarLoja } from "../pecas/loja.ts";
import { pastas as ponteDasPastas, type PonteDasPastas } from "../ponte/pastas.ts";
import { armarioDoComputador, type Armario } from "./armario.ts";
import { Capas } from "./capas.ts";
import { favoritos, tirados } from "./escolhas.ts";
import { criarEstante, criarMontagem, oQueFica } from "./estante.ts";
import { Indice } from "./indice.ts";
import { Registro } from "./registro.ts";
import { criarTextos } from "./textos.ts";
import { desenharCapa, desenharParada, lerTexto, visitar } from "./visita.ts";

/** Entre uma olhada no disco e outra. */
const DESCANSO = 2000;

export function criarServico(ponte: PonteDasPastas = ponteDasPastas, armario: Armario = armarioDoComputador()) {
  const registro = new Registro(armario);
  const capas = new Capas({
    registro,
    ficha: ponte.ficha,
    fazer: (caminho, sinal) => visitar(caminho, sinal, (pdf, cada) => cada(desenharCapa(pdf))),
    parada: (caminho, pagina, sinal) => visitar(caminho, sinal, (pdf, cada) => cada(desenharParada(pdf, pagina))),
  });
  const indice = new Indice({
    registro,
    ficha: ponte.ficha,
    ler: (caminho, comCapa, sinal) =>
      visitar(caminho, sinal, async (pdf, cada) => ({
        capa: comCapa ? await cada(desenharCapa(pdf)) : undefined,
        paginas: await lerTexto(pdf, cada),
        quantas: pdf.paginas,
      })),
    ocupado: () => capas.ocupadas || abas().ativa !== INICIO || "ferramenta" in abas().inicio,
  });
  const estante = criarEstante(ponte, () => avisar({ id: "pastas-do-inicio", texto: "Não consegui ler a lista das suas pastas", naoGravou: true }));

  const montar = criarMontagem();
  const montarAgora = () => montar(estante.pastas.ler(), paradas.ler(), favoritos.ler(), tirados.ler());
  const tudo = criarLoja(montarAgora());
  /** Mudou alguma coisa com o Início atrás de um PDF: a conta fica para a volta. */
  let velho = false;
  const refazer = () => {
    velho = abas().ativa !== INICIO;
    if (velho) return;
    tudo.mudar(montarAgora);
    indice.cuidarDe(tudo.ler().todos);
  };
  for (const loja of [estante.pastas, paradas, favoritos, tirados]) loja.ouvir(refazer);
  indice.cuidarDe(tudo.ler().todos);

  let ultima = 0;
  let marcado: ReturnType<typeof setTimeout> | undefined;
  /** Olha o disco, no máximo uma vez a cada dois segundos. */
  function olhar() {
    if (marcado) return;
    const falta = ultima + DESCANSO - Date.now();
    if (falta > 0) {
      marcado = setTimeout(() => {
        marcado = undefined;
        olhar();
      }, falta);
      return;
    }
    ultima = Date.now();
    void estante.atualizar().then((soube) => {
      const agora = estante.pastas.ler();
      if (soube && agora) void registro.podar(oQueFica(agora, tudo.ler().todos, paradas.ler()));
    });
  }
  ponte.aoVoltar(olhar);

  return {
    registro,
    capas,
    estante,
    tudo,
    textos: criarTextos(armario),
    naFrente(sim: boolean) {
      if (!sim) return indice.pausar();
      if (velho) refazer();
      olhar();
      indice.ligar();
    },
  };
}
export type Servico = ReturnType<typeof criarServico>;

let umSo: Servico | null = null;
const servico = () => (umSo ??= criarServico());
/** Só para os testes. */
export const trocarServico = (novo: Servico | null) => (umSo = novo);

/** Toda peça do Início o usa: ele sabe por ela se o Início está na frente. */
export function usarServico(): Servico {
  const s = servico();
  const naFrente = usarAbas().ativa === INICIO;
  useEffect(() => s.naFrente(naFrente), [s, naFrente]);
  return s;
}

export const usarTudo = (s: Servico) => usarLoja(s.tudo);

let escolhendo = false;
/** "Adicionar pasta…" e "Escolher pasta…": a janela do Windows. Devolve a que a pessoa escolheu. */
export async function escolherPasta(s: Servico): Promise<string | null> {
  if (escolhendo) return null;
  escolhendo = true;
  try {
    return await s.estante.escolher();
  } catch (erro) {
    console.error("escolher a pasta:", erro);
    avisar({ id: "pastas-do-inicio", texto: "A pasta não ficou guardada", naoGravou: true });
    return null;
  } finally {
    escolhendo = false;
  }
}
