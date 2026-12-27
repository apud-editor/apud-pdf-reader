import { useId, useLayoutEffect, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BotaoDeIcone } from "./Botao.tsx";
import { Camada, usarCamada } from "./Camada.tsx";
import { focaveis } from "./teclado.ts";
import css from "./Janela.module.css";

interface Props {
  titulo: string;
  /** Esc e o ✕: fecham sem mudar nada. */
  aoFechar: () => void;
  /** Quando é sobre um PDF, a capa dele, ao lado do título. */
  capa?: ReactNode;
  /** Quando se faz algo dentro dela, e não só se responde (desenhar a assinatura). */
  larga?: boolean;
  children?: ReactNode;
  /** Os botões, à direita: o neutro e, por último, o principal. */
  pe?: ReactNode;
  /** O Enter num campo e o botão `type="submit"` do pé. */
  aoConfirmar?: () => void;
}

/**
 * Pede algo antes de continuar. Cobre só a área de trabalho da aba: a moldura continua valendo. Enquanto está aberta, o
 * que ficou atrás não recebe foco nem clique. Mostre com `{aberta && <Janela …/>}`.
 */
export function Janela({ titulo, aoFechar, capa, larga, children, pe, aoConfirmar }: Props) {
  const camada = usarCamada();
  const janela = useRef<HTMLDivElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const peca = janela.current!;
    const veu = peca.closest("[data-veu]")!;
    const voltar = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const atras = [...camada.children].filter((x) => x !== veu && !x.hasAttribute("inert"));
    for (const x of atras) x.setAttribute("inert", "");
    if (!peca.contains(document.activeElement)) {
      const primeiro = peca.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled]), select:not([disabled])");
      (primeiro ?? peca.querySelector<HTMLElement>("[data-pe] button:not([disabled])") ?? peca).focus({ preventScroll: true });
      // Sem campo, a janela é uma pergunta: o leitor de tela diz a frase dela junto com o título.
      const frase = primeiro ? null : peca.querySelector("p");
      if (frase) {
        frase.id ||= `${id}-frase`;
        peca.setAttribute("aria-describedby", frase.id);
      }
    }
    return () => {
      for (const x of atras) x.removeAttribute("inert");
      // Quem a abriu pode ter saído da tela junto com o que ela mudou.
      const paraOnde = voltar?.isConnected && voltar !== document.body ? voltar : camada.querySelector<HTMLElement>("[data-foco]");
      paraOnde?.focus({ preventScroll: true });
    };
  }, [camada, id]);

  const tecla = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !e.nativeEvent.isComposing) {
      e.stopPropagation();
      aoFechar();
    } else if (e.key === "Tab") {
      const todos = focaveis(janela.current!);
      const [de, para] = e.shiftKey ? [todos[0], todos.at(-1)] : [todos.at(-1), todos[0]];
      if (document.activeElement !== de && document.activeElement !== janela.current) return;
      if (document.activeElement === janela.current && !e.shiftKey) return;
      e.preventDefault();
      para?.focus();
    }
  };

  const confirma = (e: FormEvent) => {
    e.preventDefault();
    aoConfirmar?.();
  };

  return createPortal(
    <Camada
      data-veu=""
      className={`${css.veu} ${camada === document.body ? css.tudo : ""}`}
      // Um clique no véu não tira o foco da janela.
      onPointerDown={(e) => e.target === e.currentTarget && e.preventDefault()}
      onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}
    >
      <div ref={janela} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} className={`${css.janela} ${larga ? css.larga : ""}`} onKeyDown={tecla}>
        <form noValidate onSubmit={confirma}>
          <div className={css.alto}>
            {capa}
            <h2 id={id}>{titulo}</h2>
          </div>
          {children}
          {pe && (
            <div data-pe="" className={css.pe}>
              {pe}
            </div>
          )}
          <span className={css.fechar}>
            <BotaoDeIcone nome="Fechar" atalho="Esc" icone="fechar" onClick={aoFechar} />
          </span>
        </form>
      </div>
    </Camada>,
    camada,
  );
}
