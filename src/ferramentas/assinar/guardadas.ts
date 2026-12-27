// A ASSINATURA E A RUBRICA DA PESSOA. As que ela manda guardar ficam neste computador; as outras, só na memória do programa.
import { useMemo } from "react";
import { avisar } from "../../pecas/Aviso.tsx";
import { guardado } from "../../pecas/guardado.ts";
import { criarLoja, usarLoja, type Loja } from "../../pecas/loja.ts";
import { lerGuardada, paraGuardar, type Guardada, type Imagem, type Qual } from "./imagem.ts";

/** Uma caixa em volta: guardada vazia, ela não se confunde com um arquivo estragado. */
interface NoDisco {
  imagem: Guardada | null;
}
interface Lugar {
  chave: string;
  disco: Loja<NoDisco>;
  /** A que não se guarda. Vale no lugar da outra até a pessoa sair do programa. */
  agora: Loja<Imagem | null>;
}

const ler = (lido: unknown): NoDisco | null => {
  const { imagem } = (lido ?? {}) as Partial<NoDisco>;
  return imagem === null || (imagem && lerGuardada(imagem)) ? { imagem } : null;
};
const lugar = (chave: string, naoGravou: string): Lugar => ({ chave, disco: guardado<NoDisco>(chave, { imagem: null }, ler, naoGravou), agora: criarLoja<Imagem | null>(null) });

const LUGARES: Record<Qual, Lugar> = {
  assinatura: lugar("leitor:assinatura", "A assinatura não ficou guardada"),
  rubrica: lugar("leitor:rubrica", "A rubrica não ficou guardada"),
};

export type Minhas = Readonly<Record<Qual, Imagem | null>>;

function usarUma({ disco, agora }: Lugar): Imagem | null {
  const naMemoria = usarLoja(agora);
  const { imagem } = usarLoja(disco);
  return useMemo(() => naMemoria ?? (imagem && lerGuardada(imagem)), [naMemoria, imagem]);
}

export function usarMinhas(): Minhas {
  const [assinatura, rubrica] = [usarUma(LUGARES.assinatura), usarUma(LUGARES.rubrica)];
  return { assinatura, rubrica };
}

/** `noComputador`: para usar de novo. Se não der para gravar, a pessoa fica sabendo, e a assinatura vale do mesmo jeito. */
export function trocar(qual: Qual, imagem: Imagem, noComputador: boolean) {
  const { disco, agora } = LUGARES[qual];
  agora.mudar(() => (noComputador ? null : imagem));
  if (noComputador) disco.mudar(() => ({ imagem: paraGuardar(imagem) }));
}

/** O que já está nas páginas continua lá. */
export function apagar(qual: Qual) {
  const { chave, disco, agora } = LUGARES[qual];
  const antes = { disco: disco.ler(), agora: agora.ler() };
  agora.mudar(() => null);
  disco.mudar(() => ({ imagem: null }));
  // O que `guardado` pôs de lado, por não conseguir ler, também é dela.
  localStorage.removeItem(`${chave}:estragado`);
  const desfazer = () => {
    agora.mudar(() => antes.agora);
    disco.mudar(() => antes.disco);
  };
  avisar({ id: `apagou-${qual}`, texto: `${qual === "rubrica" ? "Rubrica" : "Assinatura"} apagada`, passa: true, acoes: [{ nome: "Desfazer", icone: "desfazer", aoClicar: desfazer }] });
}
