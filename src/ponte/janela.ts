// A janela do Windows: como a moldura é nossa, os botões dela também são.
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ponte } from "./index.ts";

export interface JanelaDoPrograma {
  minimizar(): void;
  alternarMaximizar(): void;
  fechar(): void;
  /** O monitor inteiro, sem a barra de tarefas do Windows. */
  telaCheia(sim: boolean): void;
  /** Há uma pergunta na tela, e a janela pode estar minimizada: a barra de tarefas do Windows também a fecha. */
  trazer(): void;
  /** O nome da janela, na barra de tarefas e no leitor de tela. A moldura é nossa, e não o mostra. */
  titulo(nome: string): void;
  /** Avisa na hora e a cada mudança, seja pelo botão, pelo teclado ou pelo Windows. Devolve como parar de ouvir. */
  ouvirMaximizada(aviso: (sim: boolean) => void): () => void;
}

const doTauri = (): JanelaDoPrograma => {
  const janela = getCurrentWindow();
  return {
    minimizar: () => void janela.minimize(),
    alternarMaximizar: () => void janela.toggleMaximize(),
    fechar: () => void janela.close(),
    telaCheia: (sim) => void janela.setFullscreen(sim),
    trazer: () => void invoke("trazer_a_janela").catch(console.error),
    titulo(nome) {
      document.title = nome;
      void janela.setTitle(nome);
    },
    ouvirMaximizada(aviso) {
      let ouvindo = true;
      const confere = () => void janela.isMaximized().then((sim) => ouvindo && aviso(sim));
      confere();
      const parar = janela.onResized(confere);
      return () => {
        ouvindo = false;
        void parar.then((para) => para());
      };
    },
  };
};

const nada = () => {};
const noNavegador: JanelaDoPrograma = { minimizar: nada, alternarMaximizar: nada, fechar: nada, telaCheia: nada, trazer: nada, titulo: (nome) => void (document.title = nome), ouvirMaximizada: () => nada };

export const janelaDoPrograma: JanelaDoPrograma = ponte.noPrograma ? doTauri() : noNavegador;
