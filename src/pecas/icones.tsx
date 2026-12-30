// OS ÍCONES da interface. Grade de 24, traço de 1,5 e pontas redondas, no desenho da Iconoir (licença MIT).
// Falta um? Procure na Iconoir antes de desenhar e mantenha o traço. A cor vem de quem o usa (currentColor).
// Os ícones das ferramentas são outra família, e moram com elas.

const TRACOS = {
  adicionar: "M6 12H18M12 6V18",
  anotacoes: "M8 14H14M8 10H16M8 6H12M20 9V3.6C20 3.3 19.7 3 19.4 3H4.6C4.3 3 4 3.3 4 3.6V20.4C4 20.7 4.3 21 4.6 21H11M17.9 13.6L19 12.5C19.6 11.9 20.4 11.9 21 12.5S21.6 13.9 21 14.5L19.9 15.6L15.6 19.9L13.3 20.2L13.6 17.9Z",
  apagar: "M20 9L18 20.3C17.8 21.3 17 22 16 22H8C7 22 6.2 21.3 6 20.3L4 9M21 6H15.4M3 6H8.6M8.6 6V4C8.6 2.9 9.5 2 10.6 2H13.4C14.5 2 15.4 2.9 15.4 4V6M8.6 6H15.4",
  assinar: "M3 20H21M4 16C7 8 10 4 12 5C14.5 6.3 7 15 9 15.5C11 16 13 10 14.5 10.5C16 11 13.5 15 15.5 15C17 15 18 13.5 20 13.5",
  certo: "M5 13L9 17L19 7",
  comentario: "M7 12H17M7 8H13M3 20.3V5C3 3.9 3.9 3 5 3H19C20.1 3 21 3.9 21 5V15C21 16.1 20.1 17 19 17H8C7.4 17 6.8 17.3 6.4 17.8L4.1 20.7C3.7 21.1 3 20.9 3 20.3Z",
  comparar: "M9 7L4 12L9 17M15 7L20 12L15 17",
  configuracoes: "M12 15a3 3 0 1 0 0-6a3 3 0 1 0 0 6M19.6 10.4L18.3 7.3L20 5L18.7 3.7L16.7 5.6L13.5 4.3L12.6 2H11.3L10.4 4.3L7.3 5.7L5 4L4 5L5.7 7.3L4.3 10.5L2 11V13L4.3 13.6L5.7 16.7L4 19L5 20L7.3 18.3L10.4 19.6L11 22H13L13.6 19.6L16.7 18.3L19 20L20.2 18.7L18.4 16.7L19.7 13.5L22 13V11Z",
  copiar: "M19.4 20H9.6C9.3 20 9 19.7 9 19.4V9.6C9 9.3 9.3 9 9.6 9H19.4C19.7 9 20 9.3 20 9.6V19.4C20 19.7 19.7 20 19.4 20ZM15 9V4.6C15 4.3 14.7 4 14.4 4H4.6C4.3 4 4 4.3 4 4.6V14.4C4 14.7 4.3 15 4.6 15H9",
  cortar: "M6 9a3 3 0 1 0 0-6a3 3 0 1 0 0 6M6 21a3 3 0 1 0 0-6a3 3 0 1 0 0 6M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12",
  desfazer: "M4.5 8C6 5.6 8.8 4 12 4C16.4 4 20 7.6 20 12S16.4 20 12 20C8.6 20 5.8 17.9 4.6 15M4 4V8.5H8.5",
  escrever: "M5 7.5V5H19V7.5M12 5V19M9.5 19H14.5",
  favorito: "M8.6 8.2L11.2 3C11.5 2.3 12.5 2.3 12.8 3L15.4 8.2L21.2 9.1C22 9.2 22.3 10.1 21.7 10.6L17.5 14.7L18.5 20.4C18.6 21.2 17.9 21.7 17.2 21.4L12 18.7L6.8 21.4C6.1 21.7 5.4 21.2 5.5 20.4L6.5 14.7L2.3 10.6C1.7 10.1 2 9.2 2.8 9.1Z",
  fechar: "M6.8 17.2L17.2 6.8M6.8 6.8L17.2 17.2",
  ferramentas: "M10.0503 10.6066L2.97923 17.6777C2.19818 18.4587 2.19818 19.725 2.97923 20.5061V20.5061C3.76027 21.2871 5.0266 21.2871 5.80765 20.5061L12.8787 13.435 M10.0502 10.6066C9.20638 8.45358 9.37134 5.6286 11.1109 3.88909C12.8504 2.14957 16.0606 1.76777 17.8284 2.82843L14.7877 5.8691L14.5051 8.98014L17.6161 8.69753L20.6568 5.65685C21.7175 7.42462 21.3357 10.6349 19.5961 12.3744C17.8566 14.1139 15.0316 14.2789 12.8786 13.435",
  girar: "M20 12A8 8 0 1 1 17.5 6.2M18 2V6.5H13.5",
  imagem: "M3.6 3H20.4C20.7 3 21 3.3 21 3.6V20.4C21 20.7 20.7 21 20.4 21H3.6C3.3 21 3 20.7 3 20.4V3.6C3 3.3 3.3 3 3.6 3ZM3 16L10 13L21 18M16 10a2 2 0 1 0 0-4a2 2 0 1 0 0 4",
  imprimir: "M17 9H7M7 9V3.6C7 3.3 7.3 3 7.6 3H16.4C16.7 3 17 3.3 17 3.6V9M7 17H4.6C4.3 17 4 16.7 4 16.4V11C4 9.9 4.9 9 6 9H18C19.1 9 20 9.9 20 11V16.4C20 16.7 19.7 17 19.4 17H17M7 14H17V20.4C17 20.7 16.7 21 16.4 21H7.6C7.3 21 7 20.7 7 20.4Z",
  informacao: "M12 7V13M12 17.01L12.01 16.99M12 22a10 10 0 1 0 0-20a10 10 0 1 0 0 20",
  inicio: "M3 10.2L12 3L21 10.2V20.4C21 20.7 20.7 21 20.4 21H3.6C3.3 21 3 20.7 3 20.4ZM9.5 21V14H14.5V21",
  ir: "M4 12H20M20 12L15 7M20 12L15 17",
  lista: "M8 6H20M8 12H20M8 18H20M4 6.01L4.01 6M4 12.01L4.01 12M4 18.01L4.01 18",
  menos: "M6 12H18",
  miniaturas: "M14 20.4V14.6C14 14.3 14.3 14 14.6 14H20.4C20.7 14 21 14.3 21 14.6V20.4C21 20.7 20.7 21 20.4 21H14.6C14.3 21 14 20.7 14 20.4ZM3 20.4V14.6C3 14.3 3.3 14 3.6 14H9.4C9.7 14 10 14.3 10 14.6V20.4C10 20.7 9.7 21 9.4 21H3.6C3.3 21 3 20.7 3 20.4ZM14 9.4V3.6C14 3.3 14.3 3 14.6 3H20.4C20.7 3 21 3.3 21 3.6V9.4C21 9.7 20.7 10 20.4 10H14.6C14.3 10 14 9.7 14 9.4ZM3 9.4V3.6C3 3.3 3.3 3 3.6 3H9.4C9.7 3 10 3.3 10 3.6V9.4C10 9.7 9.7 10 9.4 10H3.6C3.3 10 3 9.7 3 9.4Z",
  "paginas-e-sumario": "M19.4 20H4.6C4.3 20 4 19.7 4 19.4V4.6C4 4.3 4.3 4 4.6 4H19.4C19.7 4 20 4.3 20 4.6V19.4C20 19.7 19.7 20 19.4 20ZM9.5 4V20",
  pasta: "M2 11V4.6C2 4.3 2.3 4 2.6 4H8.8L12.3 6.9L12.7 7H21.4C21.7 7 22 7.3 22 7.6V19.4C22 19.7 21.7 20 21.4 20H2.6C2.3 20 2 19.7 2 19.4V11ZM2 11H22",
  procurar: "M17 17L21 21M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0",
  "selecionar-area": "M4 7V5C4 4.4 4.4 4 5 4H7M10.5 4H13.5M17 4H19C19.6 4 20 4.4 20 5V7M20 10.5V13.5M20 17V19C20 19.6 19.6 20 19 20H17M13.5 20H10.5M7 20H5C4.4 20 4 19.6 4 19V17M4 13.5V10.5",
  senha: "M16 12H17.4C17.7 12 18 12.3 18 12.6V19.4C18 19.7 17.7 20 17.4 20H6.6C6.3 20 6 19.7 6 19.4V12.6C6 12.3 6.3 12 6.6 12H8M16 12V8C16 6.7 15.2 4 12 4S8 6.7 8 8V12M16 12H8",
  separar: "M13 4H5.6C5.3 4 5 4.3 5 4.6V19.4C5 19.7 5.3 20 5.6 20H18.4C18.7 20 19 19.7 19 19.4V11M12 12L20 4M20 4H15.5M20 4V8.5",
  "seta-baixo": "M6 9L12 15L18 9",
  "seta-cima": "M6 15L12 9L18 15",
  "seta-direita": "M9 6L15 12L9 18",
  "seta-esquerda": "M15 6L9 12L15 18",
  sublinhar: "M7 4V11C7 13.8 9.2 16 12 16S17 13.8 17 11V4M5 20H19",
  "tela-cheia": "M9 9L4 4M4 4V8M4 4H8M15 9L20 4M20 4V8M20 4H16M9 15L4 20M4 20V16M4 20H8M15 15L20 20M20 20V16M20 20H16",
  trocar: "M4 8H20M17 5L20 8L17 11M20 16H4M7 13L4 16L7 19",
  voltar: "M20 18V12C20 9.8 18.2 8 16 8H4M4 8L8 4M4 8L8 12",
} as const;

export type NomeDoIcone = keyof typeof TRACOS | "mais" | "grifar";

export const NOMES_DOS_ICONES = [...Object.keys(TRACOS), "grifar", "mais"].sort() as NomeDoIcone[];

interface Props {
  nome: NomeDoIcone;
  /** 20 nas barras, 18 dentro de menus e barras flutuantes. */
  tamanho?: number;
  /** Só no "grifar": a cor da faixa de baixo, que é a do grifo atual. Uma variável de tema.css. */
  faixa?: string;
}

/** Sempre enfeite: quem dá o nome para o leitor de tela é o botão. */
export function Icone({ nome, tamanho = 20, faixa = "var(--traco-amarelo)" }: Props) {
  if (nome === "mais")
    return (
      <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="4.8" cy="12" r="1.8" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="19.2" cy="12" r="1.8" />
      </svg>
    );
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {nome === "grifar" ? (
        <>
          <path d="M15.2 2.9L20.1 7.8L12 15.4H7.6V11Z M12.3 5.8L17.2 10.7 M7.6 13.4L5.6 15.4H7.6" />
          <rect x="3" y="18.4" width="18" height="4" rx="1.6" fill={faixa} stroke="none" />
        </>
      ) : (
        <path d={TRACOS[nome]} />
      )}
    </svg>
  );
}
