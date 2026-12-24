import type { FonteDeRecado } from "../../leitura/Recados.tsx";
import { abrirFerramenta } from "../../moldura/abas.ts";

const recado: FonteDeRecado = {
  id: "senha",
  ordem: 30,
  de: (leitura) =>
    leitura.pdf.temSenha
      ? { texto: "Este PDF pede senha toda vez", acao: { nome: "Tirar a senha…", aoClicar: () => abrirFerramenta("tirar-senha", leitura.caminho) } }
      : null,
};
export default recado;
