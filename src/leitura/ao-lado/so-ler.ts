// NA COMPARAÇÃO SÓ SE LÊ. As folhas de um lado mostram o que há no PDF, e nada ali se faz nem se muda. Quem desenha em
// cima da folha e também deixa mexer pergunta aqui.
import { createContext } from "react";

export const SoLer = createContext(false);

/** As camadas da folha que aparecem no lado a lado. Uma camada nova fica de fora até ser posta aqui. */
export const CAMADAS_DE_LER: readonly string[] = ["grifos", "mudancas", "achados", "texto", "links", "marcas", "formulario", "escrita"];
