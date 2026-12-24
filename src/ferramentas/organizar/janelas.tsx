// AS DUAS PERGUNTAS DESTA TELA: a senha de um PDF que entra, e o que fazer com o que não foi salvo.
import { useLayoutEffect, useRef, useState } from "react";
import { Botao } from "../../pecas/Botao.tsx";
import { Campo } from "../../pecas/Campo.tsx";
import { CaixaDeMarcar } from "../../pecas/Escolher.tsx";
import { Janela } from "../../pecas/Janela.tsx";
import css from "./Organizar.module.css";

export function SenhaParaJuntar({ nome, aoFechar, aoAbrir }: { nome: string; aoFechar: () => void; aoAbrir: (senha: string) => Promise<boolean> }) {
  const [senha, setSenha] = useState("");
  const [ver, setVer] = useState(false);
  const [errada, setErrada] = useState(false);
  const [conferindo, setConferindo] = useState(false);
  const abrir = async () => {
    if (!senha || conferindo) return;
    setConferindo(true);
    // Se abriu, a janela já se foi.
    if (await aoAbrir(senha)) return;
    setConferindo(false);
    setErrada(true);
  };
  return (
    <Janela
      titulo={`${nome} tem senha`}
      aoFechar={aoFechar}
      aoConfirmar={() => void abrir()}
      pe={
        <>
          <Botao tamanho="medio" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao tipo="principal" tamanho="medio" type="submit" disabled={!senha || conferindo}>
            Juntar
          </Botao>
        </>
      }
    >
      <Campo
        rotulo="Senha"
        type={ver ? "text" : "password"}
        valor={senha}
        aoMudar={(v) => {
          setSenha(v);
          setErrada(false);
        }}
        erro={errada ? "Senha errada. Confira as maiúsculas." : undefined}
        className={css.senha}
      />
      <CaixaDeMarcar nome="Mostrar a senha" marcada={ver} aoMudar={setVer} />
    </Janela>
  );
}

export function SairSemSalvar({ aoFicar, aoSair, aoSalvar }: { aoFicar: () => void; aoSair: () => void; aoSalvar: () => void }) {
  const seguro = useRef<HTMLButtonElement>(null);
  // A janela põe o foco no primeiro botão, que aqui joga fora o que a pessoa fez: um Enter distraído não pode bastar.
  useLayoutEffect(() => seguro.current?.focus({ preventScroll: true }), []);
  return (
    <Janela
      titulo="Sair sem salvar?"
      aoFechar={aoFicar}
      aoConfirmar={aoSalvar}
      pe={
        <>
          <Botao tamanho="medio" onClick={aoSair}>
            Sair sem salvar
          </Botao>
          <Botao ref={seguro} tipo="principal" tamanho="medio" type="submit">
            Salvar uma cópia…
          </Botao>
        </>
      }
    >
      <p className={css.pergunta}>As páginas que você organizou ainda não estão em nenhum arquivo.</p>
    </Janela>
  );
}
