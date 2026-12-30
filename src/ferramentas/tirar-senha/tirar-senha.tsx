// TIRAR A SENHA: uma cópia que abre sem pedir nada. Vale também para o PDF que abre sem senha mas não deixa mudar ou
// imprimir: a cópia sai livre (decisão do Francisco, 24/12/2026).
import { useEffect, useRef, useState } from "react";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { Campo } from "../../pecas/Campo.tsx";
import { CaixaDeMarcar } from "../../pecas/Escolher.tsx";
import type { Senhas } from "../../ponte/senhas.ts";
import { semFinal, type ArquivoDaLista, type DasOpcoes, type Molde } from "../index.ts";
import { conferirPdf } from "../molde/conferir.ts";
import { usarSessao } from "../molde/contexto.ts";
import { seFaltouAnotacao } from "../montagem.ts";
import css from "./tirar-senha.module.css";

interface Opcoes {
  /** O que a pessoa escreveu. Enquanto não escreve, vale a que o arquivo já trouxe da aba em que está aberto. */
  senha: string | undefined;
  ver: boolean;
}

const VAZIAS: Opcoes = { senha: undefined, ver: false };

export const tirarSenha = (senhas: Senhas, motor: MotorDeTela): Molde<Opcoes> => ({
  aceita: { tipo: "pdf" },
  inteiro: true,
  opcoes: VAZIAS,
  esquecer: VAZIAS,
  Opcoes: OpcoesDaSenha,
  senhaNoPainel: ({ senha }) => senha,
  podeIr: ({ arquivos: [a], opcoes }) => !a!.temSenha || !!(opcoes.senha ?? a!.senha),
  frases: { botao: "Tirar a senha", espera: "Tirando a senha…", falha: "Não deu para tirar a senha", abrir: "Abrir o PDF" },
  selo: "sem-senha",
  saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)} (sem senha).pdf`) }),

  async trabalho({ arquivos: [arquivo], parar }) {
    const { caminho, senha = "", total } = arquivo!;
    const { pdf, comAnotacoes } = await senhas.tirar(caminho, senha, parar);
    await conferirPdf(motor, pdf, total, { parar });
    return { arquivos: [pdf], conferir: seFaltouAnotacao(comAnotacoes) };
  },
});

function OpcoesDaSenha({ arquivos: [arquivo], ...resto }: DasOpcoes<Opcoes>) {
  return arquivo?.temSenha ? <CampoDaSenha arquivo={arquivo} {...resto} /> : null;
}

function CampoDaSenha({ arquivo: { estado, senha }, opcoes, mudar, desligada }: Omit<DasOpcoes<Opcoes>, "arquivos"> & { arquivo: ArquivoDaLista }) {
  const sessao = usarSessao();
  const [mexeu, setMexeu] = useState(false);
  const lugar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (estado === "lendo") setMexeu(false);
  }, [estado]);
  // Só se sabe que há senha depois de o arquivo ser lido, e a tela já deu o foco a quem estava lá.
  useEffect(() => {
    if (document.activeElement?.contains(lugar.current)) lugar.current!.querySelector("input")!.focus({ preventScroll: true });
  }, []);

  return (
    <div ref={lugar} className={css.senha}>
      <Campo
        rotulo="Senha do PDF"
        type={opcoes.ver ? "text" : "password"}
        valor={opcoes.senha ?? senha ?? ""}
        aoMudar={(escrita) => {
          setMexeu(true);
          mudar({ senha: escrita });
        }}
        erro={estado === "senha-errada" && !mexeu ? "Senha errada. Confira as maiúsculas." : undefined}
        disabled={desligada}
        data-foco=""
        onKeyDown={(e) => void (e.key === "Enter" && sessao.comecar())}
      />
      <CaixaDeMarcar nome="Mostrar a senha" marcada={opcoes.ver} aoMudar={(ver) => mudar({ ver })} desligada={desligada} />
    </div>
  );
}
