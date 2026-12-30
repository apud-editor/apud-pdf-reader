import { useEffect } from "react";
import { SalvarAntesDeSair } from "./anotacoes/pagina/SalvarAntesDeSair.tsx";
import { ligarAAtualizacao } from "./atualizacao/index.ts";
import { trazerDaUltimaVez } from "./configuracoes/ultima-vez.ts";
import { AbaDoPdf } from "./leitura/AbaDoPdf.tsx";
import type { AbaDePdf } from "./moldura/abas.ts";
import { abrirArrastados, abrirDeFora } from "./moldura/abrir.ts";
import { Moldura } from "./moldura/Moldura.tsx";
import { calarONavegador } from "./moldura/navegador.ts";
import { aoAbrirDeFora } from "./ponte/abrir.ts";
import { aoArrastarArquivos } from "./ponte/arrastar.ts";
import { ponte } from "./ponte/index.ts";

const pdf = (aba: AbaDePdf) => <AbaDoPdf aba={aba} />;

export function App() {
  useEffect(() => {
    let parar: (() => void) | undefined;
    let vale = true;
    void trazerDaUltimaVez().then(() => {
      if (vale) parar = aoAbrirDeFora(abrirDeFora);
    });
    return () => {
      vale = false;
      parar?.();
    };
  }, []);
  useEffect(() => aoArrastarArquivos(abrirArrastados), []);
  useEffect(() => ligarAAtualizacao(), []);
  useEffect(() => (ponte.noPrograma ? calarONavegador() : undefined), []);
  return (
    <>
      <Moldura pdf={pdf} />
      <SalvarAntesDeSair />
    </>
  );
}
