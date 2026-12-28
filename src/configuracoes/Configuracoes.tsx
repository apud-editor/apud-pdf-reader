// CONFIGURAÇÕES: uma tela só, e tudo vale na hora. Cada linha mexe na loja de quem usa a escolha; nada se copia para cá.
import { useId, useState, type ReactNode } from "react";
import { guardarMarca, usarMarcaAtual } from "../anotacoes/pagina/marca.ts";
import { Botao } from "../pecas/Botao.tsx";
import { Campo } from "../pecas/Campo.tsx";
import { Cartao } from "../pecas/Cartao.tsx";
import { Chave, Escolha } from "../pecas/Escolher.tsx";
import { usarLoja } from "../pecas/loja.ts";
import { mudarAparencia, mudarPrograma, usarAparencia } from "../tema/tema.ts";
import { CorDoGrifo } from "./CorDoGrifo.tsx";
import { escolhas, mudarEscolhas } from "./escolhas.ts";
import { LeitorPadrao } from "./LeitorPadrao.tsx";
import { Licencas } from "./Licencas.tsx";
import { Versao } from "./Versao.tsx";
import css from "./Configuracoes.module.css";

export function Configuracoes() {
  const { tema, pagina, juntas } = usarAparencia();
  const { comecar, reabrir, salvar, nome } = usarLoja(escolhas);
  const marca = usarMarcaAtual();
  const [licencas, setLicencas] = useState(false);
  return (
    <main className={css.tela}>
      <div className={css.dentro}>
        <h1>Configurações</h1>

        <Assunto nome="No Windows">
          <LeitorPadrao />
        </Assunto>

        <Assunto nome="Aparência">
          <Linha nome="Programa">
            <Escolha
              nome="Programa"
              opcoes={[
                { valor: "claro", nome: "Claro" },
                { valor: "escuro", nome: "Escuro" },
                { valor: "windows", nome: "Igual ao Windows" },
              ]}
              valor={tema}
              aoMudar={(v) => (v === "windows" ? mudarAparencia({ tema: v }) : mudarPrograma(v))}
            />
          </Linha>
          <Linha nome="Página">
            <Escolha
              nome="Página"
              opcoes={[
                { valor: "branca", nome: "Branca" },
                { valor: "papel", nome: "Papel" },
                { valor: "escura", nome: "Escura" },
              ]}
              valor={pagina}
              aoMudar={(v) => mudarAparencia({ pagina: v })}
            />
          </Linha>
        </Assunto>

        <Assunto nome="Ao abrir um PDF">
          <Linha nome="Começar">
            <Escolha
              nome="Começar"
              opcoes={[
                { valor: "onde-parei", nome: "Onde parei" },
                { valor: "primeira", nome: "Na primeira página" },
              ]}
              valor={comecar}
              aoMudar={(v) => mudarEscolhas({ comecar: v })}
            />
          </Linha>
          <Linha nome="Mostrar">
            <Escolha
              nome="Mostrar"
              opcoes={[
                { valor: "1", nome: "Uma página" },
                { valor: "2", nome: "Duas" },
              ]}
              valor={juntas === 2 ? "2" : "1"}
              aoMudar={(v) => mudarAparencia({ juntas: v === "2" ? 2 : 1 })}
            />
          </Linha>
          <Chave nome="Abrir de novo os PDFs da última vez" marcada={reabrir} aoMudar={(v) => mudarEscolhas({ reabrir: v })} />
        </Assunto>

        <Assunto nome="Ao fechar um PDF com alterações">
          <Linha nome="Salvar">
            <Escolha
              nome="Salvar"
              opcoes={[
                { valor: "perguntar", nome: "Perguntar" },
                { valor: "sempre", nome: "Sempre, sem perguntar" },
              ]}
              valor={salvar}
              aoMudar={(v) => mudarEscolhas({ salvar: v })}
            />
          </Linha>
        </Assunto>

        <Assunto nome="Grifos e comentários">
          <Linha nome="Cor ao grifar">
            <CorDoGrifo marca={marca} aoMudar={guardarMarca} />
          </Linha>
          <Campo rotulo="Nome nos comentários" valor={nome} aoMudar={(v) => mudarEscolhas({ nome: v })} maxLength={100} className={css.campo} />
        </Assunto>

        <Assunto nome="Sobre">
          <Versao />
          <Linha nome="Programas de código aberto usados aqui" semGrupo>
            <Botao aria-haspopup="dialog" onClick={() => setLicencas(true)}>
              Ver as licenças
            </Botao>
          </Linha>
        </Assunto>
      </div>
      {licencas && <Licencas aoFechar={() => setLicencas(false)} />}
    </main>
  );
}

function Assunto({ nome, children }: { nome: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className={css.assunto}>
      <h2 id={id}>{nome}</h2>
      <Cartao tipo="linhas" aria-labelledby={id}>
        {children}
      </Cartao>
    </div>
  );
}

/** O nome já é o do grupo de opções, para o leitor de tela: não se lê duas vezes. `semGrupo`: ao lado há só um botão. */
export const Linha = ({ nome, semGrupo, children }: { nome: string; semGrupo?: boolean; children: ReactNode }) => (
  <div>
    <span aria-hidden={semGrupo ? undefined : true}>{nome}</span>
    <div className={css.lado}>{children}</div>
  </div>
);
