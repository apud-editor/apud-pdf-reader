import { useEffect, useId, useRef, useState } from "react";
import type { Leitura } from "../encaixes/index.ts";
import { Botao, BotaoDeBarra, FioEmPe } from "../pecas/Botao.tsx";
import { Icone } from "../pecas/icones.tsx";
import { Janelinha } from "../pecas/Janelinha.tsx";
import { usarLoja } from "../pecas/loja.ts";
import { SITE_QUE_CONFERE } from "../ponte/assinaturas.ts";
import { ponte } from "../ponte/index.ts";
import type { Linha, UmaAssinatura } from "./dizer.ts";
import { eParaMostrar, situacaoDe, vigiarAsAssinaturas } from "./verificadas.ts";
import css from "./NaBarra.module.css";

/** Só aparece com a resposta pronta, e num PDF assinado. */
export function NaBarra({ leitura }: { leitura: Leitura }) {
  useEffect(() => vigiarAsAssinaturas(leitura), [leitura]);
  const situacao = usarLoja(situacaoDe(leitura));
  const [aberta, setAberta] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const id = useId();
  const pronta = !!situacao;
  useEffect(() => {
    if (pronta && eParaMostrar(leitura.caminho)) setAberta(true);
  }, [pronta, leitura.caminho]);
  if (!situacao) return null;
  const { nome, valeConferir, doPdf, assinaturas } = situacao;

  const conferir = async () => {
    setAberta(false);
    // A pasta antes: é do navegador que a pessoa precisa na frente.
    await ponte.mostrarNaPasta(leitura.caminho).catch(console.error);
    await ponte.abrirEndereco(SITE_QUE_CONFERE).catch(console.error);
  };
  return (
    <>
      <BotaoDeBarra
        ref={botao}
        nome={nome}
        icone="assinar"
        className={`${css.botao} ${valeConferir ? css.vale : ""}`}
        aria-haspopup="dialog"
        aria-expanded={aberta}
        onClick={() => setAberta(!aberta)}
      />
      {aberta && botao.current && (
        <Janelinha ancora={botao.current} aoFechar={() => setAberta(false)} alinhar="fim" className={css.janela} role="dialog" aria-label={assinaturas.length > 1 ? "As assinaturas" : "A assinatura"} aria-describedby={id}>
          <div id={id}>
            {doPdf && <UmaLinha linha={doPdf} />}
            {assinaturas.map((a, i) => (
              <DeQuem key={i} assinatura={a} separada={assinaturas.length > 1 && (i > 0 || !!doPdf)} />
            ))}
          </div>
          <Botao className={css.site} onClick={() => void conferir()}>
            Conferir no site do governo…
          </Botao>
        </Janelinha>
      )}
      <FioEmPe />
    </>
  );
}

function DeQuem({ assinatura: { titulo, quando, linhas }, separada }: { assinatura: UmaAssinatura; separada: boolean }) {
  return (
    <section className={`${css.deQuem} ${separada ? css.separada : ""}`}>
      <h2>{titulo}</h2>
      {quando && (
        <p className={css.quando}>
          <SemPartir texto={quando} />
        </p>
      )}
      {linhas.map((l, i) => (
        <UmaLinha key={i} linha={l} />
      ))}
    </section>
  );
}

function UmaLinha({ linha }: { linha: Linha }) {
  if ("certo" in linha)
    return (
      <p className={css.certo}>
        <Icone nome="certo" tamanho={18} />
        <span>
          <SemPartir texto={linha.certo} />
        </span>
      </p>
    );
  return (
    <div className={css.conferir}>
      <strong>{linha.conferir}</strong>
      <p>
        <SemPartir texto={linha.porque} />
      </p>
    </div>
  );
}

/** Nem o hífen de "ICP-Brasil" nem o espaço de "pelo gov.br" são lugar de mudar de linha. */
const SemPartir = ({ texto }: { texto: string }) => texto.split(/(ICP-Brasil|pelo gov\.br)/).map((t, i) => (i % 2 ? <span key={i} className={css.inteiro}>{t}</span> : t));
