// "Salvar uma cópia…" (tela Ler 17 do protótipo).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import type { Leitura } from "../encaixes/index.ts";
import { Capa } from "../informacoes/Informacoes.tsx";
import { abrirPdf, semPdf } from "../moldura/abas.ts";
import { avisar } from "../pecas/Aviso.tsx";
import { Botao } from "../pecas/Botao.tsx";
import { Campo } from "../pecas/Campo.tsx";
import { CaixaDeMarcar } from "../pecas/Escolher.tsx";
import { Icone } from "../pecas/icones.tsx";
import { Janela } from "../pecas/Janela.tsx";
import { pastaDaCopia } from "../ponte/copia.ts";
import { ponte } from "../ponte/index.ts";
import { comFinal, salvador, type Salvo } from "../ponte/salvar.ts";
import { copiarDaLeitura } from "./copiar.ts";
import { porqueNaoSalvou } from "./frases.ts";
import { acabouDeCopiar } from "./pedido.ts";
import { foiRemontado } from "./remontado.ts";
import css from "./JanelaDaCopia.module.css";

interface Props {
  leitura: Leitura;
  aoFechar: () => void;
  /** O que a pessoa anotou só está na cópia: ela continua lendo por lá. */
  aoContinuar: (copia: Salvo) => void;
}

const FINAL = ".pdf";
const mostrarNaPasta = ({ caminho }: Salvo) => ({ nome: "Mostrar na pasta", aoClicar: () => void ponte.mostrarNaPasta(caminho).catch(console.error) });

export function JanelaDaCopia({ leitura, aoFechar, aoContinuar }: Props) {
  const loja = leitura.anotacoes instanceof LojaDaAba ? leitura.anotacoes : null;
  const [nome, setNome] = useState(`${semPdf(leitura.nome)} (cópia)`);
  const [pasta, setPasta] = useState("");
  const [escrita, setEscrita] = useState("");
  const [levar, setLevar] = useState(true);
  const [salvando, setSalvando] = useState<AbortController | null>(null);
  const [falha, setFalha] = useState<ReturnType<typeof porqueNaoSalvou> | null>(null);
  /** O nome que o programa sugeriu. Enquanto a pessoa não o troca, ele acompanha a pasta. */
  const sugerido = useRef(nome);
  const campo = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => campo.current?.select(), []);

  const usarPasta = async (nova: string) => {
    const [livre, escrita] = await Promise.all([salvador.prever(nova, [`${semPdf(leitura.nome)} (cópia)${FINAL}`]), salvador.escreverPasta(nova)]);
    setPasta(nova);
    setEscrita(escrita);
    const novo = semPdf(livre[0]!);
    if (campo.current?.value !== sugerido.current) return;
    sugerido.current = novo;
    const { selectionStart: a, selectionEnd: b, value } = campo.current;
    setNome(novo);
    // Quem já tinha o nome todo escolhido continua com ele.
    if (a === 0 && b === value.length) requestAnimationFrame(() => campo.current?.select());
  };
  useEffect(() => {
    void pastaDaCopia(leitura.caminho, loja?.motivo() === "sumiu").then(usarPasta).catch(console.error);
    // Só ao abrir a janela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => salvando?.abort(), [salvando]);

  const mudar = async () => {
    const nova = await salvador.escolherPasta(pasta).catch((e) => void console.error(e));
    if (!nova) return;
    setFalha(null);
    await usarPasta(nova);
  };

  const salvar = async () => {
    if (salvando || !nome.trim() || !pasta) return;
    const parar = new AbortController();
    setSalvando(parar);
    setFalha(null);
    // Só quando o PDF não aceitou. O que está por salvar continua por salvar, e a pessoa continua no original.
    const soAqui = !!loja?.falta() && (loja.estado() === "erro" || loja.estado() === "nao-aceita");
    // O que se preencheu num formulário vai sempre. Sem nenhuma anotação para deixar, a cópia tem tudo o que a pessoa vê.
    const vaiTudo = levar || !leitura.anotacoes.lista().length;
    try {
      const copia = await copiarDaLeitura(leitura, { pasta, nome: comFinal(nome.trim(), FINAL), anotacoes: levar ? "todas" : "nenhuma", parar: parar.signal });
      // A cópia era o jeito de fechar o PDF: levou tudo, e ele fecha.
      const foiTudo = vaiTudo && !copia.ficaram.length;
      // Também o que voltou de uma queda e não cabe no original.
      if (foiTudo) loja?.descartarSobra();
      const fechou = foiTudo && acabouDeCopiar(leitura, true);
      aoFechar();
      // O aviso do que não foi gravado volta quando a janela fecha. O da cópia vem depois dele.
      await Promise.resolve();
      if (copia.ficaram.length) {
        const n = copia.ficaram.length;
        avisar({ texto: `Salvo: ${copia.nome}. ${n === 1 ? "Uma anotação ficou" : `${n} anotações ficaram`} de fora, porque a página não existe mais.`, naoGravou: true, acoes: [mostrarNaPasta(copia)] });
      } else if (vaiTudo && soAqui && !fechou) {
        aoContinuar(copia);
        avisar({ texto: "Salvo. Agora você está na cópia.", passa: true, acoes: [mostrarNaPasta(copia)] });
      } else avisar({ texto: `Salvo: ${copia.nome}`, passa: true, acoes: [{ nome: "Abrir", aoClicar: () => abrirPdf(copia.caminho, copia.nome) }, mostrarNaPasta(copia)] });
    } catch (erro) {
      if (parar.signal.aborted) return;
      console.error("salvar uma cópia:", erro);
      setSalvando(null);
      setFalha(porqueNaoSalvou(erro, !!loja?.falta() && !loja.oQueFalta().anotou));
      campo.current?.focus();
    }
  };

  // Se nada muda, a cópia é igual ao original, e a assinatura continua valendo.
  const perdeAAssinatura = !!loja?.assinado() && !foiRemontado(leitura.pdf) && (!levar || loja.falta());

  return (
    <Janela
      titulo="Salvar uma cópia"
      capa={<Capa pdf={leitura.pdf} />}
      aoFechar={aoFechar}
      aoConfirmar={() => void salvar()}
      pe={
        <>
          <Botao tamanho="medio" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao tipo="principal" tamanho="medio" type="submit" disabled={!!salvando || !nome.trim() || !pasta}>
            {salvando ? "Salvando…" : "Salvar cópia"}
          </Botao>
        </>
      }
    >
      <Campo rotulo="Nome" valor={nome} aoMudar={setNome} final={FINAL} erro={falha?.noNome ? falha.texto : undefined} ref={campo} readOnly={!!salvando} className={css.bloco} />
      <div className={css.bloco} role="group" aria-label={`Pasta: ${escrita}`}>
        <span className={css.rotulo}>Pasta</span>
        <div className={css.pasta}>
          <Icone nome="pasta" />
          <span>{escrita}</span>
          <Botao tipo="quieto" aria-label="Mudar a pasta…" disabled={!!salvando} onClick={() => void mudar()}>
            Mudar…
          </Botao>
        </div>
      </div>
      <CaixaDeMarcar nome="Levar minhas anotações" marcada={levar} aoMudar={setLevar} desligada={!!salvando} />
      {perdeAAssinatura && <p className={css.nota}>A cópia fica sem a assinatura digital. O original continua assinado.</p>}
      {falha && !falha.noNome && (
        <p role="alert" className={css.erro}>
          {falha.texto}
        </p>
      )}
    </Janela>
  );
}
