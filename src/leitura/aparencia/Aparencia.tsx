import { useRef, useState, type ReactNode } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { telaCheia, usarTelaCheia } from "../../moldura/tela-cheia.ts";
import { BotaoDeBarra, BotaoDeIcone } from "../../pecas/Botao.tsx";
import { Escolha } from "../../pecas/Escolher.tsx";
import { Janelinha } from "../../pecas/Janelinha.tsx";
import { usarAtalhos } from "../../pecas/teclado.ts";
import { mudarAparencia, mudarPrograma, temaNaTela, usarAparencia } from "../../tema/tema.ts";
import { comandosDe, useSoTexto } from "../comandos.ts";
import { usarTemTexto } from "../escaneado/usar.ts";
import css from "./Aparencia.module.css";

interface NaBarra {
  leitura: Leitura;
}

export function NoAa({ leitura }: NaBarra) {
  const [aberta, setAberta] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const { pagina, margens, juntas, ...a } = usarAparencia();
  const soTexto = useSoTexto(leitura);
  const temTexto = usarTemTexto(leitura);
  const comandos = comandosDe(leitura);
  return (
    <>
      <BotaoDeIcone
        ref={botao}
        nome="Aparência"
        icone={
          <span className={css.aa} aria-hidden="true">
            Aa
          </span>
        }
        aria-haspopup="dialog"
        aria-expanded={aberta}
        onClick={() => setAberta(!aberta)}
      />
      {aberta && botao.current && (
        <Janelinha ancora={botao.current} aoFechar={() => setAberta(false)} alinhar="fim" className={css.janela} role="dialog" aria-label="Aparência">
          <Assunto nome="Ver">
            <Escolha
              nome="Ver"
              opcoes={[
                { valor: "pagina", nome: "A página" },
                // Numa página que é só imagem não há texto para mostrar.
                { valor: "texto", nome: "Só o texto", desligada: !temTexto },
              ]}
              valor={soTexto ? "texto" : "pagina"}
              aoMudar={(v) => void (v === "texto" ? comandos.verSoTexto() : comandos.voltarAPagina())}
            />
          </Assunto>
          <Assunto nome="Cor da página">
            <Escolha
              nome="Cor da página"
              opcoes={[
                { valor: "branca", nome: "Branca" },
                { valor: "papel", nome: "Papel" },
                { valor: "escura", nome: "Escura" },
              ]}
              valor={pagina}
              aoMudar={(v) => mudarAparencia({ pagina: v })}
            />
          </Assunto>
          {!soTexto && (
            <>
              <Assunto nome="Margens">
                <Escolha
                  nome="Margens"
                  opcoes={[
                    { valor: "inteiras", nome: "Inteiras" },
                    { valor: "cortadas", nome: "Cortadas" },
                  ]}
                  valor={margens}
                  aoMudar={(v) => mudarAparencia({ margens: v })}
                />
              </Assunto>
              <Assunto nome="Mostrar">
                <Escolha
                  nome="Mostrar"
                  opcoes={[
                    { valor: "1", nome: "Uma página" },
                    { valor: "2", nome: "Duas" },
                  ]}
                  valor={juntas === 2 ? "2" : "1"}
                  aoMudar={(v) => mudarAparencia({ juntas: v === "2" ? 2 : 1 })}
                />
              </Assunto>
            </>
          )}
          <Assunto nome="Programa">
            <Escolha
              nome="Programa"
              opcoes={[
                { valor: "claro", nome: "Claro" },
                { valor: "escuro", nome: "Escuro" },
              ]}
              valor={temaNaTela(a)}
              aoMudar={mudarPrograma}
            />
          </Assunto>
        </Janelinha>
      )}
    </>
  );
}

/** O leitor de tela já ouve o nome no grupo de opções. */
const Assunto = ({ nome, children }: { nome: string; children: ReactNode }) => (
  <div className={css.assunto}>
    <span aria-hidden="true">{nome}</span>
    {children}
  </div>
);

export function VoltarAPagina({ leitura }: NaBarra) {
  if (!useSoTexto(leitura)) return null;
  return <BotaoDeBarra nome="Voltar à página" icone="seta-esquerda" forte className={css.voltar} onClick={() => void comandosDe(leitura).voltarAPagina()} />;
}

/** Em tela cheia, a barra só aparece quando a pessoa a chama, e o que ela veio fazer ali quase sempre é sair. */
export function TelaCheia({ leitura }: NaBarra) {
  const cheia = usarTelaCheia();
  const soTexto = useSoTexto(leitura);
  const troca = () => telaCheia(!cheia);
  usarAtalhos({ F11: troca });
  if (!cheia) return <BotaoDeIcone nome="Tela cheia" atalho="F11" icone="tela-cheia" onClick={troca} />;
  // No "Só o texto" a barra já tem o "Voltar à página" por extenso: os dois juntos não cabem numa tela pequena.
  if (soTexto) return <BotaoDeIcone nome="Sair da tela cheia" atalho="Esc" icone="fechar" onClick={troca} />;
  return <BotaoDeBarra nome="Sair da tela cheia" atalho="Esc" icone="fechar" forte onClick={troca} />;
}
