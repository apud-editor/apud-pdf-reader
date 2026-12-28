// COLOCAR SENHA: uma cópia do PDF que só abre com a senha.
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { Campo } from "../../pecas/Campo.tsx";
import { CaixaDeMarcar } from "../../pecas/Escolher.tsx";
import type { Senhas } from "../../ponte/senhas.ts";
import { semFinal, type DasOpcoes, type Molde } from "../index.ts";
import { conferirPdf } from "../molde/conferir.ts";
import { usarSessao } from "../molde/contexto.ts";
import { seFaltouAnotacao } from "../montagem.ts";
import { comporSenha, problemaDaSenha } from "./problema.ts";
import css from "./colocar-senha.module.css";

interface Opcoes {
  senha: string;
  repetida: string;
  ver: boolean;
}

const VAZIAS: Opcoes = { senha: "", repetida: "", ver: false };

export const colocarSenha = (senhas: Senhas, motor: MotorDeTela): Molde<Opcoes> => ({
  aceita: { tipo: "pdf" },
  inteiro: true,
  opcoes: VAZIAS,
  esquecer: VAZIAS,
  Opcoes: OpcoesDaSenha,
  podeIr: ({ opcoes: { senha, repetida } }) => senha !== "" && senha === repetida && !problemaDaSenha(senha),
  frases: { botao: "Colocar senha", espera: "Colocando a senha…", falha: "Não deu para colocar a senha", abrir: "Abrir o PDF" },
  selo: "senha",
  saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)} (com senha).pdf`) }),

  async trabalho({ arquivos: [arquivo], opcoes, parar }) {
    const { caminho, senha = "", total } = arquivo!;
    const nova = comporSenha(opcoes.senha);
    const { pdf, comAnotacoes } = await senhas.colocar(caminho, senha, nova, parar);
    await conferirPdf(motor, pdf, total, { senha: nova, parar });
    return { arquivos: [pdf], conferir: seFaltouAnotacao(comAnotacoes), legenda: () => (senha ? "O original continua com a senha dele" : "O original continua sem senha") };
  },
});

function OpcoesDaSenha({ opcoes: { senha, repetida, ver }, mudar, desligada }: DasOpcoes<Opcoes>) {
  const sessao = usarSessao();
  const type = ver ? "text" : "password";
  const problema = problemaDaSenha(senha);
  // Só reclama quando já não dá mais para ficar igual.
  const diferentes = !problema && !senha.startsWith(repetida);
  const comum = { type, disabled: desligada, onKeyDown: (e: { key: string }) => void (e.key === "Enter" && sessao.comecar()) };
  return (
    <>
      <Campo rotulo="Senha" valor={senha} aoMudar={(v) => mudar({ senha: v })} erro={problema} data-foco="" {...comum} />
      <Campo
        rotulo="Repita a senha"
        valor={repetida}
        aoMudar={(v) => mudar({ repetida: v })}
        erro={diferentes ? "As duas estão diferentes" : undefined}
        className={css.repetida}
        {...comum}
      />
      <CaixaDeMarcar nome="Mostrar a senha" marcada={ver} aoMudar={(v) => mudar({ ver: v })} desligada={desligada} />
      <p className={css.guarde}>Guarde bem a senha. Sem ela, ninguém abre este PDF, nem este programa.</p>
    </>
  );
}
