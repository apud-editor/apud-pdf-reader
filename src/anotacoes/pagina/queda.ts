// DEPOIS DE UMA QUEDA: o que a pessoa não tinha salvado volta para a tela, ainda por salvar, e ela fica sabendo.
import { avisar, estaAvisando, tirarAviso } from "../../pecas/Aviso.tsx";
import { falar } from "../../pecas/falar.tsx";
import { porqueNaoCabe } from "./gravacao.ts";
import type { LojaDaAba } from "./loja-da-aba.ts";

interface Vigia {
  loja: LojaDaAba;
  /** Os avisos dizem "este PDF": só valem com a aba dele na frente. */
  naFrente(): boolean;
  /** Abre a janela "Salvar uma cópia". */
  salvarCopia(): void;
}

interface Dizer {
  id: string;
  /** Ainda há o que dizer. */
  vale(): boolean;
  avisa(id: string): void;
}

let quantos = 0;

export function vigiarAQueda({ loja, naFrente, salvarCopia }: Vigia): { esconder(): void; mostrar(): void; trocarDeAba(): void; parar(): void } {
  const id = `queda-${++quantos}`;
  /** Os que a pessoa ainda não viu, ou que saíram da tela por um momento. */
  const esperam = new Set<Dizer>();
  const avisos: Dizer[] = [
    {
      id: `${id}-voltou`,
      vale: () => loja.recuperou(),
      avisa(id: string) {
        const descartar = () => (loja.descartarRecuperadas(), falar("Descartado"));
        avisar({ id, naoGravou: true, texto: "Recuperei o que você não tinha salvado neste PDF", acoes: [{ nome: "Descartar", aoClicar: descartar }] });
      },
    },
    {
      id: `${id}-nao-coube`,
      vale: () => loja.sobra() !== null,
      avisa(id: string) {
        const { tirou, oQue } = loja.sobra()!;
        const descartar = () => (loja.descartarSobra(), falar("Descartado"));
        // Se ela desiste da cópia, o aviso volta: nada foi a lugar nenhum.
        const copiar = () => (esperam.add(this), salvarCopia());
        avisar({ id, naoGravou: true, texto: porqueNaoCabe(tirou, oQue), acoes: [{ nome: "Salvar uma cópia…", aoClicar: copiar }, { nome: "Descartar", aoClicar: descartar }] });
      },
    },
  ];
  for (const a of avisos) esperam.add(a);
  const ver = () => {
    for (const a of avisos) {
      if (!a.vale()) tirarAviso(a.id);
      else if (esperam.has(a) && naFrente()) {
        esperam.delete(a);
        a.avisa(a.id);
      }
    }
  };
  const esconder = () => {
    for (const a of avisos.filter((a) => estaAvisando(a.id))) {
      esperam.add(a);
      tirarAviso(a.id);
    }
  };
  const parar = loja.ouvir(ver);
  ver();
  return {
    esconder,
    mostrar: ver,
    trocarDeAba: () => (naFrente() ? ver() : esconder()),
    parar() {
      parar();
      for (const a of avisos) tirarAviso(a.id);
    },
  };
}
