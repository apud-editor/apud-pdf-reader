import { motorDeTela } from "../../leitura/motor/index.ts";
import { senhas } from "../../ponte/senhas.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { tirarSenha } from "./tirar-senha.tsx";

export default ferramenta(FICHAS["tirar-senha"], tirarSenha(senhas, motorDeTela));
