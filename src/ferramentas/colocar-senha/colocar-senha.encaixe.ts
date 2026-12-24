import { motorDeTela } from "../../leitura/motor/index.ts";
import { senhas } from "../../ponte/senhas.ts";
import { FICHAS, ferramenta } from "../index.ts";
import { colocarSenha } from "./colocar-senha.tsx";

export default ferramenta(FICHAS["colocar-senha"], colocarSenha(senhas, motorDeTela));
