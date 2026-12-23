import type { AbaDePdf } from "./moldura/abas.ts";
import { Moldura } from "./moldura/Moldura.tsx";
import { QuadroDaLeitura } from "./moldura/QuadroDaLeitura.tsx";

// Por enquanto a aba de um PDF só tem o quadro. Pôr as folhas (parte 1b) dentro dele é da parte 1g.
const pdf = (_aba: AbaDePdf) => <QuadroDaLeitura leitura={null} />;

export function App() {
  return <Moldura pdf={pdf} />;
}
