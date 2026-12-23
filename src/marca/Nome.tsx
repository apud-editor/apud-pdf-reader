import nome from "./desenhos/nome.svg?raw";
import { CORES_DA_ABELHA } from "./Abelha.tsx";
import { cor, Desenho, vestir } from "./desenho.tsx";

const vestido = vestir(nome, [...CORES_DA_ABELHA, cor("marca"), cor("marca-2")]);

/** O nome do programa, com a abelha: na barra lateral e na primeira vez. */
export const Nome = ({ altura = 58 }: { altura?: number }) => <Desenho desenho={vestido} altura={altura} titulo="Apud PDF Reader" />;
