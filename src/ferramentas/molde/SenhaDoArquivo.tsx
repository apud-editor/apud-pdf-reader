// A SENHA DE UM ARQUIVO DA LISTA, no cartão dele. Vale para toda ferramenta: o trabalho recebe a senha já conferida.
import { useEffect, useId, useRef, useState } from "react";
import { Botao } from "../../pecas/Botao.tsx";
import { CaixaDeMarcar } from "../../pecas/Escolher.tsx";
import { semFinal } from "../../ponte/salvar.ts";
import type { ArquivoDaLista } from "./tipos.ts";
import css from "./SenhaDoArquivo.module.css";

interface Props {
  arquivo: ArquivoDaLista;
  /** Confere a senha e, se ela estiver certa, o arquivo passa a valer em toda ferramenta. */
  aoDar: (senha: string) => void;
}

export function SenhaDoArquivo({ arquivo, aoDar }: Props) {
  const [senha, setSenha] = useState("");
  const [ver, setVer] = useState(false);
  const [mexeu, setMexeu] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const erro = useId();
  const conferindo = arquivo.estado === "lendo";
  const errada = arquivo.estado === "senha-errada" && !mexeu;

  // Só se ninguém está com o foco: com vários trancados, fica no primeiro.
  useEffect(() => {
    if (document.activeElement?.contains(campo.current)) campo.current!.focus({ preventScroll: true });
  }, []);

  return (
    <form
      className={css.senha}
      onSubmit={(e) => {
        e.preventDefault();
        if (!senha || conferindo) return;
        setMexeu(false);
        aoDar(senha);
      }}
    >
      <span className={css.linha}>
        <input
          ref={campo}
          data-foco=""
          className={css.campo}
          type={ver ? "text" : "password"}
          aria-label={`Senha de ${semFinal(arquivo.nome)}`}
          placeholder="Senha"
          autoComplete="off"
          spellCheck={false}
          value={senha}
          aria-invalid={errada || undefined}
          aria-describedby={errada ? erro : undefined}
          onChange={(e) => {
            setSenha(e.target.value);
            setMexeu(true);
          }}
        />
        <Botao type="submit" disabled={!senha || conferindo}>
          Abrir
        </Botao>
      </span>
      {errada && (
        <span id={erro} role="alert" className={css.erro}>
          Senha errada. Confira as maiúsculas.
        </span>
      )}
      <CaixaDeMarcar nome="Mostrar a senha" marcada={ver} aoMudar={setVer} />
    </form>
  );
}
