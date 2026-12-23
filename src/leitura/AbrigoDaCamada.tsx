import { Component, type ReactNode } from "react";

/** Uma camada com defeito some sozinha: a página e as outras camadas continuam, e o erro vai para o console. */
export class AbrigoDaCamada extends Component<{ nome: string; children: ReactNode }, { caiu: boolean }> {
  override state = { caiu: false };
  static getDerivedStateFromError = () => ({ caiu: true });
  override componentDidCatch(erro: unknown) {
    console.error(`A camada "${this.props.nome}" da folha parou`, erro);
  }
  override render() {
    return this.state.caiu ? null : this.props.children;
  }
}
