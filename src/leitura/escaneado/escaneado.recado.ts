import type { FonteDeRecado, Recado } from "../Recados.tsx";
import { reconhecimentoDe, type Fase, type Reconhecimento } from "./reconhecimento.ts";

const RECADOS: Record<Exclude<Fase, "nada">, (r: Reconhecimento) => Recado> = {
  oferece: (r) => ({ texto: r.misturado ? "Muitas páginas são imagens" : "As páginas são imagens", acao: { nome: "Reconhecer o texto", aoClicar: () => void r.comecar() } }),
  lendo: () => ({ texto: "Reconhecendo o texto…", andando: true }),
  pronto: () => ({ texto: "Agora dá para selecionar e procurar" }),
  vazio: () => ({ texto: "Nenhuma palavra foi encontrada nas páginas" }),
  erro: (r) => ({ texto: "Não deu para reconhecer o texto", acao: { nome: "Tentar de novo", aoClicar: () => void r.comecar() } }),
};

export default {
  id: "escaneado",
  ordem: 20,
  de(leitura) {
    const r = reconhecimentoDe(leitura);
    const fase = r?.fase.ler() ?? "nada";
    return fase === "nada" ? null : RECADOS[fase](r!);
  },
  quandoMudar: (leitura, aviso) => reconhecimentoDe(leitura)?.ouvir(aviso) ?? (() => {}),
} satisfies FonteDeRecado;
