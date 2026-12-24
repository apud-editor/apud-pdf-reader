// A página de prova: abre os PDFs de testes/pdfs nas folhas de verdade, com o mínimo de botões em volta.
// Não vai no programa. No endereço: ?pdf=horta.pdf, &senha=vaso, &tema=escuro.
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { LojaNaMemoria } from "../anotacoes/loja-na-memoria.ts";
import { ErroAoAbrir } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { abrirLeitura } from "./abrir.ts";
import { comandosDe, useSoTexto, useVista } from "./comandos.ts";
import { Folhas } from "./Folhas.tsx";
import { medir } from "./medidor.ts";
import { motorDeTela } from "./motor/index.ts";
import { pdfGrande } from "./pdf-grande.ts";
import NoPrograma from "./so-texto/no-programa.tsx";
import { selecaoDe } from "./texto/selecao.ts";
import "../tema/tema.css";
import css from "./prova.module.css";

const DE_PROVA = Object.keys(import.meta.glob("/testes/pdfs/**/*.pdf", { query: "?url" })).map((c) => c.replace("/testes/pdfs/", ""));
const GRANDE = "700 páginas (montado na hora)";
const pedido = new URLSearchParams(location.search);

async function lerDados(nome: string) {
  if (nome === GRANDE) return pdfGrande({ paginas: 700 });
  const r = await fetch(`/testes/pdfs/${nome}`);
  if (!r.ok) throw new Error(`Não achei ${nome}`);
  return r.arrayBuffer();
}

function Prova() {
  const [nome, setNome] = useState(pedido.get("pdf") ?? "horta.pdf");
  const [senha, setSenha] = useState(pedido.get("senha") ?? "");
  const [tema, setTema] = useState(pedido.get("tema") ?? "claro");
  const [painel, setPainel] = useState(false);
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const [erro, setErro] = useState("");
  const [medida, setMedida] = useState<string | null>(null);
  const medidor = useRef<HTMLDivElement>(null);

  useEffect(() => void (document.documentElement.dataset.tema = tema), [tema]);
  useEffect(() => {
    let vale = true;
    let aberta: Leitura | null = null;
    setLeitura(null);
    setErro("");
    void (async () => {
      try {
        aberta = await abrirLeitura(motorDeTela, { caminho: nome, nome, dados: await lerDados(nome), senha: senha || undefined, anotacoes: new LojaNaMemoria() });
        if (vale) setLeitura(aberta);
        else await aberta.pdf.fechar();
      } catch (e) {
        if (vale) setErro(e instanceof ErroAoAbrir ? `Não abriu. Motivo: ${e.motivo}` : String(e));
      }
    })();
    return () => {
      vale = false;
      void aberta?.pdf.fechar();
    };
  }, [nome, senha]);

  const mede = async () => {
    setMedida("Medindo…");
    await new Promise(requestAnimationFrame);
    try {
      const m = await medir({ motor: motorDeTela, nome, dados: await lerDados(nome), senha: senha || undefined, lugar: medidor.current!, aoAndar: setMedida });
      setMedida(m.texto);
    } catch (e) {
      setMedida(String(e));
    }
  };

  return (
    <div className={css.prova}>
      <header className={css.barra}>
        <select aria-label="PDF" value={nome} onChange={(e) => setNome(e.target.value)}>
          {[...DE_PROVA, GRANDE].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <input aria-label="Senha" placeholder="Senha" value={senha} onChange={(e) => setSenha(e.target.value)} />
        {leitura && <Botoes leitura={leitura} />}
        <span className={css.vao} />
        <button onClick={() => setPainel(!painel)}>Painel</button>
        <button onClick={() => setTema(tema === "claro" ? "escuro" : "claro")}>Tema</button>
        <button onClick={() => void mede()}>Medir</button>
      </header>
      <div className={css.area}>
        {erro ? <p className={css.erro}>{erro}</p> : leitura && medida === null && <PaginaOuTexto key={leitura.nome} leitura={leitura} senha={senha || undefined} />}
        {medida !== null && (
          <>
            <div ref={medidor} className={css.medidor} />
            <div className={css.resultado}>
              <pre>{medida}</pre>
              <button onClick={() => void navigator.clipboard.writeText(medida)}>Copiar</button>
              <button onClick={() => setMedida(null)}>Fechar</button>
            </div>
          </>
        )}
        {painel && <aside className={css.painel} />}
      </div>
    </div>
  );
}

function PaginaOuTexto({ leitura, senha }: { leitura: Leitura; senha?: string }) {
  return useSoTexto(leitura) ? <NoPrograma leitura={leitura} ler={() => lerDados(leitura.nome)} senha={senha} /> : <Folhas leitura={leitura} />;
}

function Botoes({ leitura }: { leitura: Leitura }) {
  const c = comandosDe(leitura);
  const pagina = useVista(leitura, (v) => v.pagina);
  const zoom = useVista(leitura, (v) => Math.round(v.zoom * 100));
  const falhas = useVista(leitura, (v) => v.falhas.join(", "));
  // Para os testes de tela acharem a leitura aberta.
  useEffect(() => void Object.assign(window, { prova: { leitura, comandos: c, selecao: selecaoDe(leitura.pdf) } }), [leitura, c]);
  return (
    <>
      <button onClick={() => c.irPara({ pagina: pagina - 1 })} aria-label="Página anterior">
        ‹
      </button>
      <input
        key={pagina}
        className={css.pagina}
        aria-label="Página"
        defaultValue={pagina}
        onKeyDown={(e) => e.key === "Enter" && c.irPara({ pagina: Number(e.currentTarget.value) || 1 })}
      />
      <span>de {leitura.pdf.paginas}</span>
      <button onClick={() => c.irPara({ pagina: pagina + 1 })} aria-label="Próxima página">
        ›
      </button>
      <button onClick={c.diminuir} aria-label="Diminuir">
        −
      </button>
      <span className={css.zoom}>{zoom}%</span>
      <button onClick={c.aumentar} aria-label="Aumentar">
        +
      </button>
      <button onClick={c.ajustarLargura}>Ajustar à largura</button>
      <button onClick={c.paginaInteira}>Página inteira</button>
      <button onClick={() => void (c.vista().letra ? c.voltarAPagina() : c.verSoTexto())}>Só o texto</button>
      {falhas && <span>Não abriu: p. {falhas}</span>}
    </>
  );
}

createRoot(document.getElementById("raiz")!).render(
  <StrictMode>
    <Prova />
  </StrictMode>,
);
