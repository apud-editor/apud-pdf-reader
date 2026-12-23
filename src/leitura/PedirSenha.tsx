// "Este PDF tem senha" (tela Ler 12 do protótipo).
import { useEffect, useRef, useState } from "react";
import { Botao } from "../pecas/Botao.tsx";
import { CaixaDeMarcar } from "../pecas/Escolher.tsx";
import { Icone } from "../pecas/icones.tsx";
import css from "./PedirSenha.module.css";

/** A folha de enfeite: o PDF ainda está trancado, e não se sabe como ele é. */
const LINHAS = [100, 97, 62, 0, 100, 95, 44, 0, 100, 98, 100, 70, 0, 100, 52];

export function PedirSenha({ errada, conferindo, aoAbrir }: { errada: boolean; conferindo: boolean; aoAbrir: (senha: string) => void }) {
  const [senha, setSenha] = useState("");
  const [ver, setVer] = useState(false);
  const [mexeu, setMexeu] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const aviso = errada && !mexeu && !conferindo;

  useEffect(() => {
    if (document.activeElement?.contains(campo.current)) campo.current!.focus({ preventScroll: true });
  }, []);

  return (
    <main className={css.mesa}>
      <form
        className={css.cartao}
        onSubmit={(e) => {
          e.preventDefault();
          if (!senha || conferindo) return;
          setMexeu(false);
          aoAbrir(senha);
        }}
      >
        <span className={css.capa} aria-hidden="true">
          <span className={css.folha}>
            {LINHAS.map((largura, i) => (
              <span key={i} className={largura ? css.linha : css.vao} style={{ width: `${largura}%` }} />
            ))}
          </span>
          <span className={css.cadeado}>
            <Icone nome="senha" tamanho={24} />
          </span>
        </span>
        <h2 className={css.titulo}>Este PDF tem senha</h2>
        <input
          ref={campo}
          data-foco=""
          className={css.campo}
          type={ver ? "text" : "password"}
          aria-label="Senha"
          placeholder="Senha"
          autoComplete="off"
          spellCheck={false}
          value={senha}
          aria-invalid={aviso || undefined}
          aria-describedby={aviso ? "senha-errada" : undefined}
          onChange={(e) => {
            setSenha(e.target.value);
            setMexeu(true);
          }}
        />
        {aviso && (
          <p id="senha-errada" role="alert" className={css.erro}>
            Senha errada. Confira as maiúsculas.
          </p>
        )}
        <div className={css.ver}>
          <CaixaDeMarcar nome="Mostrar a senha" marcada={ver} aoMudar={setVer} />
        </div>
        <Botao type="submit" tipo="principal" tamanho="grande" disabled={!senha || conferindo}>
          Abrir
        </Botao>
      </form>
    </main>
  );
}
