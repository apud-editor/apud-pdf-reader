// Provisório: a moldura de verdade é da parte 1a, e as folhas, da 1b. Juntar as duas é da 1g.
export function App() {
  return (
    <main style={{ display: "grid", placeItems: "center", minHeight: "100vh", background: "var(--moldura)", color: "var(--texto)" }}>
      Apud PDF Reader {__VERSAO__}
    </main>
  );
}
