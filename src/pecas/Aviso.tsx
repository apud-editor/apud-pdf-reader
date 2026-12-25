import { useEffect, useRef, useState, type ReactNode } from "react";
import { BotaoDeBarra, BotaoDeIcone } from "./Botao.tsx";
import type { NomeDoIcone } from "./icones.tsx";
import { criarLoja, usarLoja } from "./loja.ts";
import css from "./Aviso.module.css";

export interface Aviso {
  /** Um aviso novo com o mesmo código troca o texto do antigo. */
  id?: string;
  texto?: ReactNode;
  /** No máximo duas. A primeira é o próximo passo mais provável. */
  acoes?: { nome: string; icone?: NomeDoIcone; aoClicar: () => void }[];
  /** Algo da pessoa não foi gravado. É lido na hora pelo leitor de tela, e volta se outro aviso passar na frente. */
  naoGravou?: boolean;
  /** Conta o que acabou de acontecer, e só vale onde apareceu: some quando a pessoa vai a outra aba, tela ou ferramenta. */
  passa?: boolean;
  /** Espera a pessoa fechar, mesmo sem nada a oferecer. */
  fica?: boolean;
  /** O nome do ✕, quando "Fechar" não diz bastante ("Ficar aqui"). */
  nomeDoFechar?: string;
}
type NaTela = Aviso & { id: string };

const loja = criarLoja<readonly NaTela[]>([]);
let contador = 0;

/** Diz o que aconteceu e oferece o próximo passo. Devolve como tirá-lo antes da hora. */
export function avisar(aviso: Aviso): () => void {
  const novo: NaTela = { ...aviso, id: aviso.id ?? `aviso-${++contador}` };
  // Um de cada vez: o novo toma o lugar do antigo. Só o que não foi gravado espera a vez de voltar.
  loja.mudar((agora) => [...agora.filter((a) => a.naoGravou && a.id !== novo.id), novo]);
  return () => tirarAviso(novo.id);
}

export const tirarAviso = (id: string) => loja.mudar((agora) => (agora.some((a) => a.id === id) ? agora.filter((a) => a.id !== id) : agora));

/** A pessoa foi a outro lugar: quem só contava o que deu certo no anterior sai. A moldura chama, e a tela que abre por cima da leitura. */
export const mudouDeLugar = () => loja.mudar((agora) => (agora.some((a) => a.passa) ? agora.filter((a) => !a.passa) : agora));

/** O aviso ainda está na tela, ou espera a vez de voltar a ela. */
export const estaAvisando = (id: string) => loja.ler().some((a) => a.id === id);

/** Para quem espera a vez, em vez de tomar o lugar do aviso que está na tela. */
export const haAviso = () => loja.ler().length > 0;
export const ouvirAvisos = loja.ouvir;

/** Quem oferece uma escolha, diz que algo não foi gravado ou pede para ficar espera a pessoa. O resto some sozinho. */
export const someSozinho = (a: Aviso) => !a.naoGravou && !a.fica && !a.acoes?.length;

/** Se há um aviso agora. Quem mora no mesmo canto da tela, e dá lugar a ele, se refaz a cada aviso. */
export const usarAvisoNaTela = () => usarLoja(loja).length > 0;

const TEMPO = 4500;

/** O lugar dos avisos, embaixo, no meio. A moldura já põe um: as telas só chamam `avisar`. */
export function Avisos() {
  const agora = usarLoja(loja).at(-1);
  const peca = agora && <Peca key={agora.id} aviso={agora} />;
  // Os dois lugares existem sempre, vazios ou não: é assim que o leitor de tela percebe a novidade.
  return (
    <div className={css.lugar}>
      <div role="status">{!agora?.naoGravou && peca}</div>
      <div role="alert">{agora?.naoGravou && peca}</div>
    </div>
  );
}

function Peca({ aviso }: { aviso: NaTela }) {
  const some = someSozinho(aviso);
  /** Com o mouse ou o foco em cima, o tempo para. */
  const [parado, setParado] = useState(false);
  const veioDe = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!some || parado) return;
    const relogio = setTimeout(() => tirarAviso(aviso.id), TEMPO);
    return () => clearTimeout(relogio);
  }, [aviso, some, parado]);

  const fecha = () => {
    if (veioDe.current?.isConnected) veioDe.current.focus({ preventScroll: true });
    tirarAviso(aviso.id);
  };

  return (
    <div
      className={css.aviso}
      data-aviso=""
      onPointerEnter={() => setParado(true)}
      onPointerLeave={() => setParado(false)}
      onFocus={(e) => {
        if (e.relatedTarget instanceof HTMLElement && !e.currentTarget.contains(e.relatedTarget)) veioDe.current = e.relatedTarget;
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        fecha();
      }}
    >
      {aviso.texto && <span className={css.texto}>{aviso.texto}</span>}
      {aviso.acoes?.map((a, i) => (
        <BotaoDeBarra
          key={a.nome}
          nome={a.nome}
          icone={a.icone}
          forte={i === 0}
          onClick={() => {
            fecha();
            a.aoClicar();
          }}
        />
      ))}
      {!some && <BotaoDeIcone nome={aviso.nomeDoFechar ?? "Fechar"} icone="fechar" tamanho={28} onClick={fecha} />}
    </div>
  );
}
