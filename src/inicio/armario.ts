// O ARMÁRIO: as capas e o texto dos PDFs, guardados neste computador para não refazer a cada vez. São cópias: se
// estragarem ou sumirem, o programa as refaz sem avisar. Ficam num banco do próprio navegador do programa (IndexedDB), na
// pasta de dados dele (no Windows, %LOCALAPPDATA%\app.apud.leitor).

/** O que se sabe de um PDF. Vale enquanto a marca for a mesma. */
export interface Ficha {
  chave: string;
  /** O tamanho e a data do arquivo: mudou um deles, a ficha não vale mais. */
  marca: string;
  paginas?: number;
  /** Tem senha, está estragado ou é grande demais: não há capa nem texto. */
  semCapa?: boolean;
  /** Quantas vezes se começou a abrir sem chegar ao fim. Um PDF que derruba o programa não o derruba para sempre. */
  tentativas?: number;
  capa?: { largura: number; altura: number; cor: string; bytes: number };
  /** A página em que a pessoa parou, para o destaque. */
  parou?: { pagina: number; bytes: number };
  /** O texto já está na busca. */
  texto?: { bytes: number };
  /** A última vez que a capa apareceu, em milésimos de segundo. */
  usada: number;
}

export interface Conteudos {
  capa: Blob;
  parou: Blob;
  texto: string;
}

export interface Armario {
  /** Não houve onde guardar: tudo só dura até fechar o programa, e só quem tem este objeto o lê. */
  soNaMemoria?(): Promise<boolean>;
  fichas(): Promise<Ficha[]>;
  guardar(ficha: Ficha, conteudos?: Partial<Conteudos>): Promise<void>;
  pegar<T extends keyof Conteudos>(qual: T, chave: string): Promise<Conteudos[T] | undefined>;
  apagar(chaves: readonly string[], quais: readonly (keyof Conteudos | "ficha")[]): Promise<void>;
}

export const BANCO = "leitor:inicio";
const CAIXAS = ["ficha", "capa", "parou", "texto"] as const;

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

function abrirBanco(): Promise<IDBDatabase> {
  return new Promise((certo, errado) => {
    const p = indexedDB.open(BANCO, 1);
    p.onupgradeneeded = () => CAIXAS.forEach((c) => p.result.createObjectStore(c));
    p.onsuccess = () => {
      // Se o outro lado (a busca, noutra linha de trabalho) precisar apagar o banco, este não o segura.
      p.result.onversionchange = () => p.result.close();
      if (CAIXAS.every((c) => p.result.objectStoreNames.contains(c))) return certo(p.result);
      p.result.close();
      errado(new Error("o banco do Início está incompleto"));
    };
    p.onerror = () => errado(p.error);
    p.onblocked = () => errado(new Error("o banco do Início está preso"));
  });
}

const apagarBanco = () =>
  new Promise<void>((certo, errado) => {
    const p = indexedDB.deleteDatabase(BANCO);
    p.onsuccess = () => certo();
    p.onerror = p.onblocked = () => errado(p.error);
  });

/** O de verdade. Estragado, é apagado e recomeça; se nem assim abrir, tudo fica só na memória desta vez. */
export function armarioDoComputador(): Armario {
  const aberto = (async (): Promise<Armario> => {
    try {
      const a = noBanco(await abrirBanco());
      // Abrir não basta: um banco estragado só mostra isso quando se lê.
      await a.fichas();
      return a;
    } catch (erro) {
      console.warn("o guardado do Início se refaz:", erro);
      try {
        await apagarBanco();
        return noBanco(await abrirBanco());
      } catch (outro) {
        console.warn("sem lugar para guardar o Início:", outro);
        return armarioNaMemoria();
      }
    }
  })();
  return {
    soNaMemoria: async () => (await (await aberto).soNaMemoria?.()) ?? false,
    fichas: async () => (await aberto).fichas(),
    guardar: async (f, c) => (await aberto).guardar(f, c),
    pegar: async (q, c) => (await aberto).pegar(q, c),
    apagar: async (c, q) => (await aberto).apagar(c, q),
  };
}

/** O mesmo armário, para quem só lê (a busca pelo texto). Nunca apaga nada: se não abre, rejeita. */
export const armarioSoParaLer = async (): Promise<Pick<Armario, "pegar">> => noBanco(await abrirBanco());

function noBanco(banco: IDBDatabase): Armario {
  return {
    fichas: () => resposta(banco.transaction("ficha").objectStore("ficha").getAll()),
    guardar(ficha, conteudos = {}) {
      const caixas = Object.keys(conteudos) as (keyof Conteudos)[];
      // Numa transação só: a ficha nunca diz que há uma capa que não chegou a ser gravada.
      const t = banco.transaction(["ficha", ...caixas], "readwrite");
      const pronto = feito(t);
      t.objectStore("ficha").put(ficha, ficha.chave);
      for (const c of caixas) t.objectStore(c).put(conteudos[c], ficha.chave);
      return pronto;
    },
    pegar: (qual, chave) => resposta(banco.transaction(qual).objectStore(qual).get(chave)),
    async apagar(chaves, quais) {
      if (!chaves.length) return;
      const t = banco.transaction([...quais], "readwrite");
      const pronto = feito(t);
      for (const q of quais) for (const c of chaves) t.objectStore(q).delete(c);
      return pronto;
    },
  };
}

export function armarioNaMemoria(): Armario {
  const caixas = new Map<string, Map<string, unknown>>(CAIXAS.map((c) => [c, new Map()]));
  return {
    soNaMemoria: async () => true,
    fichas: async () => [...caixas.get("ficha")!.values()] as Ficha[],
    async guardar(ficha, conteudos = {}) {
      caixas.get("ficha")!.set(ficha.chave, ficha);
      for (const [c, v] of Object.entries(conteudos)) caixas.get(c)!.set(ficha.chave, v);
    },
    pegar: async (qual, chave) => caixas.get(qual)!.get(chave) as never,
    async apagar(chaves, quais) {
      for (const q of quais) for (const c of chaves) caixas.get(q)!.delete(c);
    },
  };
}
