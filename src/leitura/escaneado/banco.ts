// A caixa de verdade: um banco do navegador do programa. No Windows, na pasta %LOCALAPPDATA%\app.apud.leitor.
import type { LinhaLida } from "../../contratos/reconhecer.ts";
import { caixaNaMemoria, type Caixa, type FichaDoTexto } from "./guardado.ts";

const BANCO = "leitor:escaneado";

const feito = (t: IDBTransaction) =>
  new Promise<void>((certo, errado) => {
    t.oncomplete = () => certo();
    t.onerror = t.onabort = () => errado(t.error);
  });
const resposta = <T>(p: IDBRequest<T>) =>
  new Promise<T>((certo, errado) => {
    p.onsuccess = () => certo(p.result);
    p.onerror = () => errado(p.error);
  });

function abrir(): Promise<IDBDatabase> {
  return new Promise((certo, errado) => {
    const p = indexedDB.open(BANCO, 1);
    p.onupgradeneeded = () => {
      p.result.createObjectStore("fichas", { keyPath: "id" });
      p.result.createObjectStore("paginas");
    };
    p.onsuccess = () => {
      p.result.onversionchange = () => p.result.close();
      certo(p.result);
    };
    p.onerror = () => errado(p.error);
    p.onblocked = () => errado(new Error("o banco do texto lido está preso"));
  });
}

/** As páginas de um PDF: a chave é [id, número]. */
const todasDe = (id: string) => IDBKeyRange.bound([id], [id, Infinity]);

function noBanco(banco: IDBDatabase): Caixa {
  return {
    fichas: () => resposta(banco.transaction("fichas").objectStore("fichas").getAll()) as Promise<FichaDoTexto[]>,
    async paginas(id) {
      const caixa = banco.transaction("paginas").objectStore("paginas");
      const [chaves, linhas] = await Promise.all([resposta(caixa.getAllKeys(todasDe(id))), resposta(caixa.getAll(todasDe(id)) as IDBRequest<LinhaLida[][]>)]);
      return new Map(linhas.map((l, i) => [(chaves[i] as [string, number])[1], l]));
    },
    guardar(ficha, numero, linhas) {
      const t = banco.transaction(["fichas", "paginas"], "readwrite");
      const pronto = feito(t);
      t.objectStore("fichas").put(ficha);
      if (numero !== undefined) t.objectStore("paginas").put(linhas, [ficha.id, numero]);
      return pronto;
    },
    apagar(id) {
      const t = banco.transaction(["fichas", "paginas"], "readwrite");
      const pronto = feito(t);
      t.objectStore("fichas").delete(id);
      t.objectStore("paginas").delete(todasDe(id));
      return pronto;
    },
  };
}

/** Estragado, é apagado e recomeça; se nem assim abre, o texto só dura até fechar o programa. */
export function caixaDoComputador(): Caixa {
  let aberta: Promise<Caixa> | null = null;
  const tentar = async () => {
    const caixa = noBanco(await abrir());
    // Abrir não basta: um banco estragado só mostra isso quando se lê.
    await caixa.fichas();
    return caixa;
  };
  const daqui = () =>
    (aberta ??= tentar().catch(async (erro: unknown) => {
      console.warn("o texto lido se guarda de novo:", erro);
      try {
        await resposta(indexedDB.deleteDatabase(BANCO));
        return await tentar();
      } catch (outro) {
        console.warn("sem lugar para guardar o texto lido:", outro);
        return caixaNaMemoria();
      }
    }));
  return {
    fichas: async () => (await daqui()).fichas(),
    paginas: async (id) => (await daqui()).paginas(id),
    guardar: async (...o) => (await daqui()).guardar(...o),
    apagar: async (id) => (await daqui()).apagar(id),
  };
}
