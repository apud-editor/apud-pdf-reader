// A LUPA DA BARRA E A JANELINHA DE PROCURAR (Ctrl+F).
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { BotaoDeBarra, BotaoDeIcone } from "../../pecas/Botao.tsx";
import { Falado } from "../../pecas/Falado.tsx";
import { Janelinha } from "../../pecas/Janelinha.tsx";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { comandosDe } from "../comandos.ts";
import { usarReconhecimento } from "../escaneado/usar.ts";
import { saltar, voltaDe } from "../saltar.ts";
import { selecaoDe } from "../texto/selecao.ts";
import { aoFecharAAba } from "./ao-fechar.ts";
import { buscaDe, type Escolhido, type Estado } from "./busca.ts";
import { arrumarPedido } from "./indice.ts";
import { lugarDoAchado } from "./lugar.ts";
import css from "./Procurar.module.css";

/** Selecionado maior que isto é um parágrafo, e não uma coisa a procurar. */
const TRECHO_CURTO = 80;
/** A que distância do alto da janela o achado fica. */
const FOLGA = 160;

const SAO_IMAGENS = "As páginas são imagens";
const quantos = (e: Estado) => (!e.pedido ? "" : e.total ? `${e.atual} de ${e.total}` : e.procurando ? "" : e.semTexto ? SAO_IMAGENS : "Nada");

/** `atalhos`: o Ctrl+F e o F3 são deste (no lado a lado há dois, e valem os do lado em que a pessoa está). */
export function ProcurarNaBarra({ leitura, atalhos = true }: { leitura: Leitura; atalhos?: boolean }) {
  const busca = buscaDe(leitura.pdf);
  const estado = useSyncExternalStore(busca.ouvir, busca.estado);
  const { fase, comecar } = usarReconhecimento(leitura);
  const nenhum = !!estado.pedido && !estado.total && !estado.procurando;
  /** Embaixo do campo: por que não se acha nada, e o que fazer. */
  const recado = !nenhum ? "" : fase === "lendo" ? "Reconhecendo o texto…" : estado.semTexto ? SAO_IMAGENS : "";
  const [aberta, setAberta] = useState(false);
  const [consulta, setConsulta] = useState("");
  /** O que o leitor de tela anuncia: só quando o achado atual muda ou a busca acaba, e não a cada número que sobe. */
  const [anuncio, setAnuncio] = useState("");
  const [escolhas, setEscolhas] = useState(0);
  const botao = useRef<HTMLButtonElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const focoDeAntes = useRef<HTMLElement | null>(null);
  /** Se esta busca já saiu da página de onde começou: o "Voltar" leva para lá. */
  const saiu = useRef(false);
  const ida = useRef(0);

  useEffect(() => {
    const vai = async (achado: Escolhido) => {
      const vez = ++ida.current;
      setEscolhas((n) => n + 1);
      const lugar = await lugarDoAchado(leitura, achado);
      if (vez !== ida.current) return;
      const comandos = comandosDe(leitura);
      const como = { folga: FOLGA, manso: true };
      if (saiu.current && voltaDe(leitura).ler()) return comandos.irPara(lugar, como);
      saiu.current = lugar.pagina !== comandos.vista().pagina;
      saltar(leitura, lugar, como);
    };
    const antes = busca.aoEscolher;
    busca.aoEscolher = (achado) => void vai(achado).catch(console.error);
    // No lado a lado, ao sair, a busca volta a ser de quem a tinha.
    return () => void (busca.aoEscolher = antes);
  }, [busca, leitura]);

  useEffect(() => aoFecharAAba(leitura.caminho, () => busca.fechar()), [busca, leitura.caminho]);

  useEffect(() => setAnuncio(quantos(busca.estado())), [busca, escolhas, estado.procurando, estado.pedido]);

  // Fechada com Esc ou pelo ✕, o foco volta para onde estava (as folhas rolam de novo pelas setas).
  useEffect(() => {
    const antes = focoDeAntes.current;
    if (!aberta && antes?.isConnected && document.activeElement === botao.current) antes.focus({ preventScroll: true });
  }, [aberta]);

  const pagina = () => comandosDe(leitura).vista().pagina;
  const procurar = (texto: string) => void busca.procurar(texto, pagina());

  /** `jaVai`: a pessoa pediu o próximo (F3) com a janelinha fechada. */
  const abrir = (jaVai = false) => {
    if (aberta) return campo.current?.select();
    focoDeAntes.current = document.activeElement instanceof HTMLElement && document.activeElement !== botao.current ? document.activeElement : null;
    saiu.current = false;
    // Lido agora: pôr o foco no campo desfaz a seleção.
    const selecao = selecaoDe(leitura.pdf);
    const marcado = selecao.atual();
    const copia = marcado && marcado.de.pagina === marcado.ate.pagina && marcado.ate.letra - marcado.de.letra <= TRECHO_CURTO ? selecao.copiar() : null;
    // No "Só o texto" não há onde marcar os achados: procura-se na página, no mesmo ponto.
    void comandosDe(leitura).voltarAPagina();
    setAberta(true);
    const oDeAntes = () => void busca.procurar(consulta, pagina(), { esperar: !jaVai });
    if (!copia) return oDeAntes();
    void copia.then((texto) => {
      const t = texto.trim();
      if (t.includes("\n") || arrumarPedido(t).length < 2) return oDeAntes();
      setConsulta(t);
      // O campo recebe o texto depois: o Ctrl+F seguido de digitar troca tudo.
      requestAnimationFrame(() => campo.current?.select());
      void busca.procurar(t, marcado!.de.pagina, { selecionado: marcado!.de.letra });
    });
  };

  const fechar = () => {
    setAberta(false);
    setAnuncio("");
    const achado = busca.escolhido();
    selecaoDe(leitura.pdf).olhava = achado && { pagina: achado.pagina, letra: achado.de };
    busca.limpar();
  };

  const andar = (passo: 1 | -1) => {
    // Enter num texto que ainda não foi procurado procura; no que já foi, anda.
    if (busca.estado().pedido !== arrumarPedido(consulta)) procurar(consulta);
    else busca.andar(passo);
  };

  const atalho = (passo: 1 | -1) => () => (aberta ? andar(passo) : abrir(true));
  usarAtalhos({ "Ctrl+F": () => void abrir(), F3: atalho(1), "Shift+F3": atalho(-1) }, atalhos);

  const tecla = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    andar(e.shiftKey ? -1 : 1);
  };

  return (
    <>
      <BotaoDeIcone
        ref={botao}
        nome="Procurar no PDF"
        atalho="Ctrl+F"
        icone="procurar"
        aria-haspopup="dialog"
        aria-expanded={aberta}
        onClick={() => (aberta ? fechar() : abrir())}
      />
      {aberta && botao.current && (
        <Janelinha ancora={botao.current} aoFechar={fechar} alinhar="fim" className={css.janela} role="dialog" aria-label="Procurar no PDF">
          <div className={css.linha}>
            <input
              ref={campo}
              className={css.campo}
              type="text"
              spellCheck={false}
              autoComplete="off"
              aria-label="Procurar no PDF"
              placeholder="Procurar no PDF"
              value={consulta}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                setConsulta(e.target.value);
                procurar(e.target.value);
              }}
              onKeyDown={tecla}
            />
            <span className={css.conta} aria-hidden="true">
              {!recado && quantos(estado)}
            </span>
            <Falado role="status">{anuncio}</Falado>
            <BotaoDeIcone nome="Anterior" atalho="Shift+Enter" icone="seta-cima" onClick={() => andar(-1)} />
            <BotaoDeIcone nome="Próxima" atalho="Enter" icone="seta-baixo" onClick={() => andar(1)} />
            <BotaoDeIcone nome="Fechar a busca" atalho="Esc" icone="fechar" onClick={fechar} />
          </div>
          {recado && (
            <div className={css.recado}>
              <span>{recado}</span>
              {(fase === "oferece" || fase === "erro") && (
                <BotaoDeBarra
                  nome="Reconhecer o texto"
                  forte
                  onClick={() => {
                    comecar();
                    // O botão some: o foco volta para o que se procura.
                    campo.current?.focus();
                  }}
                />
              )}
            </div>
          )}
        </Janelinha>
      )}
    </>
  );
}
