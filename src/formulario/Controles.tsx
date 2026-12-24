// OS CAMPOS EM QUE SE ESCREVE OU SE ESCOLHE, cada um com a peça do próprio navegador: o teclado, o leitor de tela e o
// desfazer do texto já vêm certos.
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Campo, LugarDoCampo } from "../contratos/formulario.ts";
import { Icone } from "../pecas/icones.tsx";
import { Menu } from "../pecas/Menu.tsx";
import { ENTRELINHA, emVariasLinhas, naLista, nasCasas, numaLinha, semTexto, type Dentro } from "./letra.ts";
import css from "./Campos.module.css";

export interface DoControle {
  lugar: LugarDoCampo;
  /** Pixels por ponto. */
  porPonto: number;
  /** O tamanho do campo, em pontos, com o texto em pé. */
  dentro: Dentro;
}
interface Props extends DoControle {
  campo: Campo;
  poe: (valor: readonly string[]) => void;
}

/** O espaço entre a beirada e o texto, como no desenho aprovado: menor nos campos baixos. */
const margemDe = ({ alto }: Dentro) => Math.min(7.5, alto * 0.28);
const LADO: Record<LugarDoCampo["alinhar"], CSSProperties["textAlign"]> = { inicio: "left", meio: "center", fim: "right" };
/** A letra acentuada de um Mac vem em duas partes, que os leitores de PDF não juntam. */
const comoValor = (texto: string) => (texto ? [texto.normalize("NFC")] : []);
const DE_TEXTO = { autoComplete: "off", spellCheck: false } as const;

export function Texto({ campo, poe, lugar, porPonto, dentro }: Props) {
  const texto = campo.valor[0] ?? "";
  const margem = margemDe(dentro);
  const letra = campo.senha ? semTexto(dentro, lugar.letra) : numaLinha(texto, dentro, margem, lugar.letra);
  return (
    <input
      {...DE_TEXTO}
      type={campo.senha ? "password" : "text"}
      aria-label={campo.nome}
      maxLength={campo.limite ?? undefined}
      value={texto}
      style={{ fontSize: letra * porPonto, padding: `0 ${margem * porPonto}px`, textAlign: LADO[lugar.alinhar] }}
      onChange={(e) => poe(comoValor(e.target.value))}
    />
  );
}

export function VariasLinhas({ campo, poe, lugar, porPonto, dentro }: Props) {
  const texto = campo.valor[0] ?? "";
  const margem = { dosLados: margemDe(dentro), doAlto: Math.min(6, dentro.alto * 0.12) };
  const letra = emVariasLinhas(texto, dentro, margem, lugar.letra);
  return (
    <textarea
      {...DE_TEXTO}
      aria-label={campo.nome}
      maxLength={campo.limite ?? undefined}
      value={texto}
      style={{ fontSize: letra * porPonto, lineHeight: ENTRELINHA, padding: `${margem.doAlto * porPonto}px ${margem.dosLados * porPonto}px`, textAlign: LADO[lugar.alinhar] }}
      onChange={(e) => poe(comoValor(e.target.value))}
    />
  );
}

/**
 * Uma casa para cada letra. O que se vê são as letras no meio das casas; o campo de verdade fica por cima, invisível, com
 * uma letra de largura fixa espaçada para o cursor parar no começo de cada casa.
 */
export function Casas({ campo, poe, lugar, porPonto, dentro }: Props) {
  const texto = campo.valor[0] ?? "";
  const quantas = campo.limite!;
  const casa = (dentro.largo / quantas) * porPonto;
  const letra = nasCasas(dentro, quantas, lugar.letra) * porPonto;
  return (
    <>
      <span className={css.casas} style={{ fontSize: letra }} aria-hidden="true">
        {Array.from({ length: quantas }, (_, i) => (
          <i key={i}>{texto[i]}</i>
        ))}
      </span>
      <input
        {...DE_TEXTO}
        type="text"
        className={css.nasCasas}
        aria-label={campo.nome}
        maxLength={quantas}
        value={texto}
        style={{ fontSize: letra, letterSpacing: `calc(${casa}px - 1ch)`, textIndent: casa * 0.12 }}
        onChange={(e) => poe(comoValor(e.target.value))}
      />
    </>
  );
}

const Seta = () => <Icone nome="seta-baixo" tamanho={18} />;
const lugarDaSeta = (dentro: Dentro, porPonto: number) => Math.min(30, dentro.alto * porPonto);

export function Escolha({ campo, poe, lugar, porPonto, dentro }: Props) {
  const valor = campo.valor[0] ?? "";
  const margem = margemDe(dentro);
  const seta = lugarDaSeta(dentro, porPonto);
  // O PDF pode guardar um valor que não está na lista dele. Ele aparece, e só sai se a pessoa escolher outro.
  const opcoes = valor === "" || campo.opcoes.some((o) => o.valor === valor) ? campo.opcoes : [{ valor, nome: valor }, ...campo.opcoes];
  const mostra = opcoes.find((o) => o.valor === valor)?.nome ?? "";
  return (
    <>
      <select
        aria-label={campo.nome}
        value={valor}
        style={{ fontSize: numaLinha(mostra, { ...dentro, largo: dentro.largo - (seta / porPonto - margem) }, margem, lugar.letra) * porPonto, paddingLeft: margem * porPonto, paddingRight: seta }}
        onChange={(e) => poe(e.target.value ? [e.target.value] : [])}
      >
        {!opcoes.some((o) => o.valor === "") && <option value="" aria-label="Nada escolhido" />}
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.nome}
          </option>
        ))}
      </select>
      <span className={css.seta} style={{ width: seta }}>
        <Seta />
      </span>
    </>
  );
}

export function EscolhaQueEscreve({ campo, poe, lugar, porPonto, dentro }: Props) {
  const campoDeTexto = useRef<HTMLInputElement>(null);
  const valor = campo.valor[0] ?? "";
  // Enquanto ela escreve, vale letra por letra: um "1" a caminho de "12" não vira o nome da opção cujo valor é "1".
  const [escrevendo, setEscrevendo] = useState<string | null>(null);
  const texto = escrevendo ?? campo.opcoes.find((o) => o.valor === valor)?.nome ?? valor;
  const margem = margemDe(dentro);
  const seta = lugarDaSeta(dentro, porPonto);
  const escolher = (qual: string) => {
    setEscrevendo(null);
    poe([qual]);
  };
  const poeOTexto = (t: string) => poe(comoValor(campo.opcoes.find((o) => o.nome === t)?.valor ?? t));
  return (
    <>
      <input
        ref={campoDeTexto}
        {...DE_TEXTO}
        type="text"
        role="combobox"
        aria-expanded={false}
        aria-label={campo.nome}
        maxLength={campo.limite ?? undefined}
        value={texto}
        style={{ fontSize: numaLinha(texto, { ...dentro, largo: dentro.largo - (seta / porPonto - margem) }, margem, lugar.letra) * porPonto, paddingLeft: margem * porPonto, paddingRight: seta, textAlign: LADO[lugar.alinhar] }}
        onChange={(e) => {
          setEscrevendo(e.target.value);
          poeOTexto(e.target.value);
        }}
        onBlur={() => setEscrevendo(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown") return;
          e.preventDefault();
          // A mesma tecla no botão da lista a abre já na primeira linha.
          e.currentTarget.parentElement!.querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        }}
      />
      <Menu
        nome={campo.nome}
        alinhar="fim"
        largura={Math.max(160, dentro.largo * porPonto)}
        itens={campo.opcoes.map((o) => ({ rotulo: o.nome, marcado: o.valor === valor, aoClicar: () => escolher(o.valor) }))}
        botao={(ligacao) => (
          // Pelo teclado, a lista abre do próprio campo, com a seta para baixo. Quando ela fecha, o foco volta a ele.
          <button {...ligacao} type="button" tabIndex={-1} className={css.seta} style={{ width: seta }} aria-label={`Escolher: ${campo.nome}`} onFocus={() => campoDeTexto.current?.focus({ preventScroll: true })}>
            <Seta />
          </button>
        )}
      />
    </>
  );
}

export function ListaAberta({ campo, poe, lugar, porPonto }: Props): ReactNode {
  return (
    <select
      multiple={campo.varias}
      size={Math.max(2, campo.opcoes.length)}
      aria-label={campo.nome}
      value={campo.varias ? [...campo.valor] : (campo.valor[0] ?? "")}
      style={{ fontSize: naLista(lugar.letra) * porPonto, lineHeight: ENTRELINHA }}
      onChange={(e) => poe([...e.target.selectedOptions].map((o) => o.value))}
    >
      {campo.opcoes.map((o) => (
        <option key={o.valor} value={o.valor}>
          {o.nome}
        </option>
      ))}
    </select>
  );
}
