// FAZER UMA FERRAMENTA: `export default ferramenta(FICHAS["…"], { … })` num arquivo `.encaixe.tsx`. É tudo o que precisa
// para ela aparecer na página Ferramentas e no menu "Mais" (veja documentos/estado/4a.md).
import { useEffect, useState } from "react";
import { impedeDeAtualizar } from "../atualizacao/impede.ts";
import type { EncaixeDe } from "../encaixes/index.ts";
import { motorDeTela } from "../leitura/motor/index.ts";
import { senhaDe } from "../leitura/senhas.ts";
import { abrirPdf, usarAbas, type Lugar } from "../moldura/abas.ts";
import { lerComoNaTela } from "../ponte/como-na-tela.ts";
import { nomeDo } from "../ponte/do-tauri.ts";
import { lerArquivoDoTipo } from "../ponte/escolher.ts";
import { ponte } from "../ponte/index.ts";
import { oficina } from "../ponte/oficina.ts";
import { salvador } from "../ponte/salvar.ts";
import type { Ficha } from "./fichas.ts";
import type { QualquerSessao } from "./molde/contexto.ts";
import { TelaDaFerramenta } from "./molde/Molde.tsx";
import { Sessao, type Apoio } from "./molde/sessao.ts";
import type { Molde } from "./molde/tipos.ts";

const doPrograma: Apoio = {
  motor: motorDeTela,
  // O PDF pode estar aberto numa aba, com algo que ainda não foi salvo: vale o que está na tela.
  ler: (tipo, caminho) => (tipo === "pdf" ? lerComoNaTela(caminho) : lerArquivoDoTipo(tipo, caminho)),
  salvador,
  oficina,
  abrirPdf,
  mostrarNaPasta: (caminho) => ponte.mostrarNaPasta(caminho),
  senhaDe,
  menorEspera: 700,
};

/** As que ficaram trabalhando depois que a pessoa saiu da tela, ou que terminaram sem ela ver. Uma por ferramenta. */
const andando = new Map<string, QualquerSessao>();
const naTela = new Set<QualquerSessao>();

/** Cada ida a uma tela cria um `Lugar` novo, ainda que igual ao de antes. */
const numeros = new WeakMap<Lugar, number>();
let contador = 0;
function numeroDo(lugar: Lugar) {
  if (!numeros.has(lugar)) numeros.set(lugar, ++contador);
  return numeros.get(lugar);
}

export function ferramenta<O extends object>(ficha: Ficha, molde: Molde<O>, apoio: Apoio = doPrograma): EncaixeDe<"ferramenta"> {
  impedeDeAtualizar(() => {
    const sessao = andando.get(ficha.id);
    if (!sessao || sessao.estado.fase === "pronto" || !sessao.estado.arquivos.length) return null;
    return sessao.estado.fase === "esperar" ? `“${ficha.nome}” ainda está trabalhando.` : `Falta terminar “${ficha.nome}”, ou sair dessa ferramenta.`;
  });

  function Uma({ arquivo }: { arquivo?: string }) {
    const [sessao] = useState<QualquerSessao>(() => {
      const outra = andando.get(ficha.id);
      // Voltou enquanto ela trabalha, ou para ver no que deu. Com outro PDF, o que já acabou dá lugar a ele.
      if (outra && (outra.estado.fase === "esperar" || !arquivo)) return outra;
      const nova = new Sessao(molde, apoio);
      if (arquivo) nova.receber([{ caminho: arquivo, nome: nomeDo(arquivo) }]);
      return nova;
    });
    useEffect(() => {
      andando.set(ficha.id, sessao);
      naTela.add(sessao);
      return () => {
        naTela.delete(sessao);
        // O React, em desenvolvimento, tira e põe a tela na mesma hora: só depois se sabe se ela saiu mesmo.
        setTimeout(() => {
          if (naTela.has(sessao) || sessao.estado.fase === "esperar") return;
          if (andando.get(ficha.id) === sessao) andando.delete(ficha.id);
          sessao.fechar();
        });
      };
    }, [sessao]);
    return <TelaDaFerramenta ficha={ficha} sessao={sessao} />;
  }
  /** Pedir a ferramenta outra vez pelo menu "Mais", com o mesmo PDF, começa de novo em vez de mostrar o que já acabou. */
  function Componente({ arquivo }: { arquivo?: string }) {
    const { inicio } = usarAbas();
    return <Uma key={numeroDo(inicio)} arquivo={arquivo} />;
  }
  return { onde: "ferramenta", ...ficha, Componente };
}
