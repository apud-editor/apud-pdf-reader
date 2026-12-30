// Os testes que rodam no Node não têm navegador: o que o programa guardaria nele fica na memória. Importe antes do resto.
function naMemoria(): Storage {
  const tudo = new Map<string, string>();
  return {
    get length() {
      return tudo.size;
    },
    key: (i) => [...tudo.keys()][i] ?? null,
    getItem: (chave) => tudo.get(chave) ?? null,
    setItem: (chave, valor) => void tudo.set(chave, valor),
    removeItem: (chave) => void tudo.delete(chave),
    clear: () => tudo.clear(),
  };
}
for (const onde of ["localStorage", "sessionStorage"] as const) if (typeof window === "undefined") Object.defineProperty(globalThis, onde, { value: naMemoria(), configurable: true });
