// Todas as peças, nos dois temas. Só existe no `npm run dev`, em /src/pecas/prova.html: não entra no programa.
import { StrictMode, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Abelha, AbelhaProcurando } from "../marca/Abelha.tsx";
import { Flor } from "../marca/Flor.tsx";
import { Nome } from "../marca/Nome.tsx";
import "../tema/tema.css";
import { Avisos, avisar } from "./Aviso.tsx";
import { Botao, BotaoDeBarra, BotaoDeIcone, FioEmPe, Grupo } from "./Botao.tsx";
import { Busca, Campo, Lista } from "./Campo.tsx";
import { Camada } from "./Camada.tsx";
import { Cartao } from "./Cartao.tsx";
import { CaixaDeMarcar, Chave, Escolha, Opcoes } from "./Escolher.tsx";
import { FioDeMel } from "./FioDeMel.tsx";
import { Icone, NOMES_DOS_ICONES } from "./icones.tsx";
import { Janela } from "./Janela.tsx";
import { Janelinha } from "./Janelinha.tsx";
import { Menu } from "./Menu.tsx";
import css from "./prova.module.css";

const Assunto = ({ nome, children }: { nome: string; children: ReactNode }) => (
  <section className={css.assunto}>
    <h2>{nome}</h2>
    <div>{children}</div>
  </section>
);

function Botoes() {
  const [ligado, setLigado] = useState(true);
  const [ancora, setAncora] = useState<HTMLElement | null>(null);
  return (
    <>
      <Assunto nome="Botão">
        <Botao tipo="principal">Exportar</Botao>
        <Botao>Cancelar</Botao>
        <Botao icone="pasta">Mostrar na pasta</Botao>
        <Botao tipo="quieto">Agora não</Botao>
        <Botao tipo="mesa" icone="voltar">
          Voltar para a p. 2
        </Botao>
        <Botao tipo="principal" tamanho="medio">
          Abrir PDF…
        </Botao>
        <Botao disabled>Desligado</Botao>
        <Botao tipo="principal" tamanho="grande">
          Juntar em um PDF
        </Botao>
      </Assunto>
      <Assunto nome="Só o ícone, e os da barra">
        <BotaoDeIcone nome="Procurar" atalho="Ctrl+F" icone="procurar" />
        <BotaoDeIcone nome="Páginas e sumário" atalho="F4" icone="paginas-e-sumario" ligado={ligado} onClick={() => setLigado(!ligado)} />
        <BotaoDeIcone nome="Imprimir" icone="imprimir" disabled />
        <FioEmPe />
        <BotaoDeBarra nome="Escrever" icone="escrever" />
        <BotaoDeBarra nome="Anotações" icone="anotacoes" conta={3} importante ligado={ligado} onClick={() => setLigado(!ligado)} />
        <FioEmPe />
        <Grupo nome="Tamanho">
          <BotaoDeIcone nome="Diminuir" atalho="Ctrl+-" icone="menos" tamanho={30} />
          <BotaoDeBarra nome="100%" />
          <BotaoDeIcone nome="Aumentar" atalho="Ctrl++" icone="adicionar" tamanho={30} />
        </Grupo>
      </Assunto>
      <Assunto nome="Menu e janelinha">
        <Menu
          nome="Mais"
          itens={[
            { rotulo: "Procurar", atalho: "Ctrl+F", icone: <Icone nome="procurar" /> },
            { rotulo: "Imprimir", atalho: "Ctrl+P", icone: <Icone nome="imprimir" /> },
            { rotulo: "Tela cheia", desligado: true },
            "fio",
            { rotulo: "Ferramentas", itens: [{ rotulo: "Dividir" }, { rotulo: "Colocar senha" }, "fio", { rotulo: "PDF em Word" }] },
            { rotulo: "Informações do PDF" },
          ]}
          botao={(l) => <BotaoDeIcone nome="Mais" icone="mais" {...l} />}
        />
        <Menu
          nome="Mostrar"
          itens={[
            { rotulo: "Tudo", conta: 12, marcado: true },
            { rotulo: "Grifos", conta: 9, marcado: false },
            { rotulo: "Comentários", conta: 3, marcado: false },
          ]}
          botao={(l) => <Botao {...l}>Mostrar</Botao>}
        />
        <Botao aria-expanded={!!ancora} onClick={(e) => setAncora(ancora ? null : e.currentTarget)}>
          Janelinha
        </Botao>
        {ancora && (
          <Janelinha ancora={ancora} aoFechar={() => setAncora(null)} role="dialog" aria-label="Exemplo" className={css.exemplo}>
            <Botao>Um botão</Botao>
          </Janelinha>
        )}
      </Assunto>
    </>
  );
}

function Escolhas() {
  const [sim, setSim] = useState(true);
  const [tema, setTema] = useState<"claro" | "escuro" | "windows">("claro");
  const [parte, setParte] = useState<"tudo" | "atual">("tudo");
  const [nome, setNome] = useState("Horta em vasos");
  const [senha, setSenha] = useState("1234");
  const [busca, setBusca] = useState("");
  const [lingua, setLingua] = useState<"pt" | "en" | "es">("pt");
  return (
    <>
      <Assunto nome="Marcar e escolher">
        <div className={css.coluna}>
          <CaixaDeMarcar nome="Levar minhas anotações" marcada={sim} aoMudar={setSim} />
          <CaixaDeMarcar nome="Imprimir frente e verso" marcada={!sim} aoMudar={(v) => setSim(!v)} />
          <CaixaDeMarcar nome="Desligada" marcada aoMudar={() => {}} desligada />
        </div>
        <Opcoes
          nome="Páginas"
          valor={parte}
          aoMudar={setParte}
          opcoes={[
            { valor: "tudo", nome: "Todas as páginas" },
            { valor: "atual", nome: "Só a página atual" },
          ]}
        />
        <Cartao tipo="linhas" aria-label="Exemplo de Configurações">
          <Chave nome="Abrir na página onde parei" marcada={sim} aoMudar={setSim} />
          <div>
            <span>Tema do programa</span>
            <Escolha
              nome="Tema do programa"
              valor={tema}
              aoMudar={setTema}
              opcoes={[
                { valor: "claro", nome: "Claro" },
                { valor: "escuro", nome: "Escuro" },
                { valor: "windows", nome: "Igual ao Windows" },
              ]}
            />
          </div>
        </Cartao>
      </Assunto>
      <Assunto nome="Campos">
        <div className={css.coluna}>
          <Campo rotulo="Nome do arquivo" valor={nome} aoMudar={setNome} final=".pdf" />
          <Campo rotulo="Senha" type="password" valor={senha} aoMudar={setSenha} erro="Senha errada. Confira as maiúsculas." />
          <Lista
            rotulo="Idioma do texto"
            valor={lingua}
            aoMudar={setLingua}
            opcoes={[
              { valor: "pt", nome: "Português" },
              { valor: "en", nome: "Inglês" },
              { valor: "es", nome: "Espanhol" },
            ]}
          />
          <Busca nome="Buscar" placeholder="Buscar pelo nome ou pelo texto" valor={busca} aoMudar={setBusca} />
        </div>
      </Assunto>
    </>
  );
}

function PorCima() {
  const [aberta, setAberta] = useState(false);
  const [nome, setNome] = useState("Horta em vasos (cópia)");
  return (
    <Assunto nome="Janela e aviso (cada um no seu lugar, dentro deste quadro)">
      <Camada className={css.quadro}>
        <div className={css.botoes}>
          <Botao onClick={() => setAberta(true)}>Salvar uma cópia…</Botao>
          <Botao onClick={() => avisar({ texto: "Trecho copiado" })}>Aviso que some</Botao>
          <Botao onClick={() => avisar({ texto: "PDF em Word pronto", acoes: [{ nome: "Abrir", aoClicar: () => {} }, { nome: "Mostrar na pasta", aoClicar: () => {} }] })}>
            Aviso com ação
          </Botao>
          <Botao onClick={() => avisar({ id: "grava", naoGravou: true, texto: "Este PDF não aceita anotações", acoes: [{ nome: "Salvar uma cópia…", aoClicar: () => {} }] })}>
            Não gravou
          </Botao>
        </div>
        {aberta && (
          <Janela
            titulo="Salvar uma cópia"
            aoFechar={() => setAberta(false)}
            aoConfirmar={() => setAberta(false)}
            pe={
              <>
                <Botao tamanho="medio" onClick={() => setAberta(false)}>
                  Cancelar
                </Botao>
                <Botao tamanho="medio" tipo="principal" type="submit">
                  Salvar
                </Botao>
              </>
            }
          >
            <Campo rotulo="Nome do arquivo" valor={nome} aoMudar={setNome} final=".pdf" />
          </Janela>
        )}
        <Avisos />
      </Camada>
    </Assunto>
  );
}

function Marca() {
  const [vez, setVez] = useState(0);
  return (
    <>
      <Assunto nome="Marca">
        {[18, 26, 34, 72].map((t) => (
          <Abelha key={t} tamanho={t} />
        ))}
        <Abelha tamanho={34} umaCor />
        <Nome />
      </Assunto>
      <Assunto nome="A flor e a abelha procurando">
        <div className={css.area} data-area-da-flor="">
          <Flor estado="sem-arquivo" />
          Aponte para cá
        </div>
        <div className={css.cena}>
          <Flor estado="cena" />
        </div>
        <button type="button" className={css.area} onClick={() => setVez(vez + 1)}>
          <Flor key={vez} estado="nao-deu-certo" altura={150} />
          Ver de novo
        </button>
        <AbelhaProcurando />
      </Assunto>
      <Assunto nome="Fio de mel">
        <div className={css.coluna}>
          <FioDeMel onde={0.35} />
          <FioDeMel onde={0.6} solto />
        </div>
      </Assunto>
      <Assunto nome="Ícones">
        {NOMES_DOS_ICONES.map((n) => (
          <span key={n} title={n}>
            <Icone nome={n} />
          </span>
        ))}
      </Assunto>
    </>
  );
}

function Prova() {
  return (
    <div className={css.prova}>
      {(["claro", "escuro"] as const).map((tema) => (
        <Camada key={tema} data-tema={tema} className={css.tema}>
          <h1>{tema === "claro" ? "Tema claro" : "Tema escuro"}</h1>
          <Botoes />
          <Escolhas />
          <PorCima />
          <Marca />
        </Camada>
      ))}
    </div>
  );
}

createRoot(document.getElementById("raiz")!).render(
  <StrictMode>
    <Prova />
  </StrictMode>,
);
