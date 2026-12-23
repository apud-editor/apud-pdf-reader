import { createContext, useContext, useState, type HTMLAttributes, type ReactNode } from "react";

const Contexto = createContext<HTMLElement | null>(null);

/**
 * Um lugar onde menus, dicas e janelas se penduram. Cada aba tem a sua camada: assim, o que está aberto numa aba some e
 * volta junto com ela, e uma janela cobre só a área de trabalho, sem prender a moldura.
 */
export function Camada({ children, ...resto }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  const [dono, setDono] = useState<HTMLElement | null>(null);
  return (
    <div {...resto} ref={setDono}>
      <Contexto.Provider value={dono}>{children}</Contexto.Provider>
    </div>
  );
}

/** Onde pendurar. Fora de qualquer camada, o corpo da página. */
export const usarCamada = () => useContext(Contexto) ?? document.body;

/** Se o que está nesta camada pode ser usado agora: a aba dela está na frente, e nenhuma janela a cobre. */
export const camadaLivre = (camada: HTMLElement) => !camada.closest("[inert]") && !camada.querySelector(":scope > [data-veu]");
