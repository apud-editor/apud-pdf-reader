// O que uma ferramenta usa. O passo a passo está em documentos/estado/4a.md.
export { ferramenta } from "./ferramenta.tsx";
export { FICHAS } from "./fichas.ts";
export { Bloco } from "./molde/Bloco.tsx";
export { PaginaDoArquivo } from "./molde/Pagina.tsx";
export { ErroDaFerramenta, type ArquivoDaLista, type Conferir, type DasOpcoes, type Feito, type Molde, type Preparo, type Trabalho } from "./molde/tipos.ts";
export { semFinal } from "../ponte/salvar.ts";
