// OS DESENHOS DAS FERRAMENTAS: a família de ícones da página Ferramentas, do alto do painel e do selo no arquivo pronto.
// As cores são as de tema.css. O anel em volta do selo tem a cor do fundo: fora de `--superficie`, diga qual é em
// `--fundo-do-desenho`.
import type { ReactNode } from "react";

const FUNDO = "var(--fundo-do-desenho, var(--superficie))";
const TINTA = "var(--texto)";
const NA_TINTA = "var(--sobre-tinta)";
const traco = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** Um retângulo com o canto do alto, à direita, cortado: a folha de papel. */
function folha(x: number, y: number, x2: number, y2: number, dobra: number, canto = 5) {
  const c = canto * 0.8;
  return `M${x} ${y + canto}A${canto} ${canto} 0 0 1 ${x + canto} ${y}H${x2 - dobra - c}A${c} ${c} 0 0 1 ${x2 - dobra} ${y + c * 0.3}L${x2 - c * 0.3} ${y + dobra}A${c} ${c} 0 0 1 ${x2} ${y + dobra + c}V${y2 - canto}A${canto} ${canto} 0 0 1 ${x2 - canto} ${y2}H${x + canto}A${canto} ${canto} 0 0 1 ${x} ${y2 - canto}Z`;
}

/** As linhas de texto da folha, cada uma [x, y, largura]. */
const Linhas = ({ em, cor = "var(--mel)", altura = 3.4 }: { em: readonly (readonly [number, number, number])[]; cor?: string; altura?: number }) => (
  <g fill={cor} opacity={cor === "var(--mel)" || cor === NA_TINTA ? undefined : 0.85}>
    {em.map(([x, y, l]) => (
      <rect key={`${x} ${y}`} x={x} y={y} width={l} height={altura} rx={altura / 2} />
    ))}
  </g>
);

const NO_MEL = "var(--linhas-da-petala)";
const Cera = ({ d }: { d: string }) => <path d={d} fill="var(--cera)" />;
const Mel = ({ d }: { d: string }) => <path d={d} fill="var(--mel-claro)" />;

const FOLHA = folha(10, 6, 52, 60, 10);
const Pagina = () => (
  <>
    <Cera d={FOLHA} />
    <Linhas em={[[18, 22, 24], [18, 29, 27], [18, 36, 18]]} />
  </>
);

/** O quadradinho escuro com o anel, em 53, 51. */
const Quadrado = ({ children }: { children: ReactNode }) => (
  <>
    <rect x="35" y="33" width="36" height="36" rx="13.8" fill={FUNDO} />
    <rect x="38" y="36" width="30" height="30" rx="10.8" fill={TINTA} />
    {children}
  </>
);
const Letra = ({ x = 53, y = 57.5, corpo = 17, children }: { x?: number; y?: number; corpo?: number; children: string }) => (
  <text x={x} y={y} textAnchor="middle" fontFamily="var(--letra-titulo)" fontWeight="600" fontSize={corpo} fill={NA_TINTA}>
    {children}
  </text>
);
const Cadeado = ({ aberto }: { aberto?: boolean }) => (
  <>
    <rect x="45.5" y="50" width="15" height="11" rx="3" fill={NA_TINTA} />
    <path d={aberto ? "M48.5 50V45.5A4.5 4.5 0 0 1 57 43.6" : "M48.5 50V46.5A4.5 4.5 0 0 1 57.5 46.5V50"} stroke={NA_TINTA} strokeWidth="2.6" {...traco} />
  </>
);
const Chave = () => (
  <>
    <path d="M56.6 41.6A5.8 5.8 0 1 0 62.4 47.4" stroke={NA_TINTA} strokeWidth="3.4" {...traco} />
    <path d="M52.4 51.6L46 58" stroke={NA_TINTA} strokeWidth="4.6" {...traco} />
  </>
);
const Foto = () => (
  <>
    <circle cx="60" cy="45" r="2.8" fill={NA_TINTA} />
    <path d="M43 60L50 51L55 57L58 54L63 60" stroke={NA_TINTA} strokeWidth="2.6" {...traco} />
  </>
);

/** Do outro para o PDF: a folha de mel, com o anel, na frente. */
const EmPdf = () => (
  <>
    <path d={folha(29, 21, 70, 70, 11.6, 7)} fill={FUNDO} />
    <Mel d={folha(32, 24, 67, 67, 9)} />
    <Linhas cor={NO_MEL} em={[[39, 38, 19], [39, 45, 21], [39, 52, 14]]} />
  </>
);

const CARTAO_2 = [[0, 15, 14], [0, 21, 16]] as const;
const Cartaozinho = ({ x, y, fim }: { x: number; y: number; fim: number }) => (
  <>
    <Cera d={folha(x, y, x + 26, fim, 7, 4)} />
    <Linhas altura={3} em={CARTAO_2.map(([, dy, l]) => [x + 5, y + dy - 6, l] as const)} />
  </>
);

const DESENHOS = {
  juntar: (
    <>
      <Cera d={folha(6, 8, 38, 52, 10)} />
      <Linhas em={[[13, 20, 17], [13, 27, 19], [13, 34, 13]]} />
      <Mel d={folha(34, 18, 66, 62, 10)} />
      <Linhas cor={NO_MEL} em={[[41, 30, 17], [41, 37, 19], [41, 44, 13]]} />
      <circle cx="35" cy="54" r="13.5" fill={FUNDO} />
      <circle cx="35" cy="54" r="11" fill={TINTA} />
      <path d="M35 49V59M30 54H40" stroke={NA_TINTA} strokeWidth="2.6" {...traco} />
    </>
  ),
  dividir: (
    <>
      <Cera d={folha(6, 10, 32, 62, 8)} />
      <Linhas em={[[12, 24, 14], [12, 31, 14], [12, 38, 10]]} />
      <Mel d={folha(40, 10, 66, 62, 8)} />
      <Linhas cor={NO_MEL} em={[[46, 24, 14], [46, 31, 14], [46, 38, 10]]} />
      <path d="M36 4V68" stroke={TINTA} strokeWidth="3" strokeLinecap="round" strokeDasharray="1 7.5" />
    </>
  ),
  organizar: (
    <>
      <Cartaozinho x={6} y={6} fim={36} />
      <Cartaozinho x={40} y={6} fim={36} />
      <Cartaozinho x={6} y={40} fim={68} />
      <g transform="rotate(10 54 54)">
        <path d={folha(40, 38, 68, 70, 7, 4)} fill={TINTA} />
        <Linhas cor={NA_TINTA} altura={3} em={[[46, 48, 14], [46, 54, 16]]} />
      </g>
    </>
  ),
  diminuir: (
    <>
      <Cera d={folha(6, 4, 54, 66, 12)} />
      <Mel d={folha(6, 34, 32, 66, 8, 4)} />
      <Linhas cor={NO_MEL} altura={3} em={[[12, 45, 13], [12, 51, 14]]} />
      <path d="M58 14L40 32M40 21V32H51" stroke={TINTA} strokeWidth="3.4" {...traco} />
    </>
  ),
  numerar: (
    <>
      <Pagina />
      <circle cx="51" cy="52" r="17" fill={FUNDO} />
      <circle cx="51" cy="52" r="14" fill={TINTA} />
      <Letra x={51} y={58}>
        1
      </Letra>
    </>
  ),
  "pdf-em-word": (
    <>
      <Pagina />
      <Quadrado>
        <Letra>W</Letra>
      </Quadrado>
    </>
  ),
  "pdf-em-imagens": (
    <>
      <Pagina />
      <Quadrado>
        <Foto />
      </Quadrado>
    </>
  ),
  "pdf-em-excel": (
    <>
      <Cera d={FOLHA} />
      <path d="M18 24H44M18 33H44M18 42H34M27 24V42M36 24V34" stroke="var(--mel)" strokeWidth="3" strokeLinecap="round" />
      <Quadrado>
        <Letra>X</Letra>
      </Quadrado>
    </>
  ),
  "word-em-pdf": (
    <>
      <rect x="6" y="8" width="34" height="34" rx="11" fill={TINTA} />
      <Letra x={23} y={31} corpo={19}>
        W
      </Letra>
      <EmPdf />
    </>
  ),
  "imagens-em-pdf": (
    <>
      <rect x="6" y="8" width="34" height="34" rx="11" fill={TINTA} />
      <circle cx="30" cy="18" r="3.2" fill={NA_TINTA} />
      <path d="M12 35L20 24L26 32L29 28L34 35" stroke={NA_TINTA} strokeWidth="2.6" {...traco} />
      <EmPdf />
    </>
  ),
  cobrir: (
    <>
      <Cera d={folha(12, 4, 58, 66, 12)} />
      <Linhas em={[[20, 20, 30], [45, 31, 6], [20, 44, 12], [20, 55, 20]]} />
      <rect x="20" y="29" width="22" height="8" rx="2.5" fill={TINTA} />
      <rect x="35" y="42" width="16" height="8" rx="2.5" fill={TINTA} />
    </>
  ),
  "colocar-senha": (
    <>
      <Pagina />
      <Quadrado>
        <Cadeado />
      </Quadrado>
    </>
  ),
  "tirar-senha": (
    <>
      <Pagina />
      <Quadrado>
        <Cadeado aberto />
      </Quadrado>
    </>
  ),
  assinar: (
    <>
      <Pagina />
      <Quadrado>
        <path d="M44 57C46.5 49 50 42.5 52.2 43.6C55 45 48.6 55.4 51 56C53.2 56.5 54.6 50.6 56.4 51.2C58 51.7 55.8 55.8 58 55.8C59.8 55.8 60.6 54.4 62.4 54.4" stroke={NA_TINTA} strokeWidth="2.6" {...traco} />
      </Quadrado>
    </>
  ),
  comparar: (
    <>
      <Cera d={folha(5, 8, 33, 60, 8)} />
      <Linhas em={[[11, 21, 14], [11, 28, 16]]} />
      <Mel d={folha(39, 8, 67, 60, 8)} />
      <Linhas cor={NO_MEL} em={[[45, 21, 14], [45, 28, 16]]} />
      <circle cx="36" cy="47" r="16.5" fill={FUNDO} />
      <circle cx="36" cy="47" r="14" fill={TINTA} />
      <path d="M30 44H42M30 50H42M39.5 40L32.5 54" stroke={NA_TINTA} strokeWidth="2.6" {...traco} />
    </>
  ),
  "marca-dagua": (
    <>
      <Pagina />
      <Quadrado>
        <path d="M53 42.5C53 42.5 45.6 50.2 45.6 54.6A7.4 7.4 0 0 0 60.4 54.6C60.4 50.2 53 42.5 53 42.5Z" fill={NA_TINTA} />
      </Quadrado>
    </>
  ),
  consertar: (
    <>
      <Pagina />
      <Quadrado>
        <Chave />
      </Quadrado>
    </>
  ),
  reconhecer: (
    <>
      <Cera d={FOLHA} />
      <path d="M18 26V20H24M38 20H44V26M44 40V46H38M24 46H18V40" stroke="var(--mel)" strokeWidth="3.2" {...traco} />
      <Quadrado>
        <Letra corpo={18}>T</Letra>
      </Quadrado>
    </>
  ),
  "pdf-a": (
    <>
      <Pagina />
      <Quadrado>
        <rect x="43" y="42.4" width="20" height="5.4" rx="1.9" fill={NA_TINTA} />
        <path d="M44.6 49.4H61.4V57A3 3 0 0 1 58.4 60H47.6A3 3 0 0 1 44.6 57Z" fill={NA_TINTA} />
        <rect x="49.8" y="52" width="6.4" height="2.6" rx="1.3" fill={TINTA} />
      </Quadrado>
    </>
  ),
};

export const COM_DESENHO = Object.keys(DESENHOS) as (keyof typeof DESENHOS)[];

/** Sempre enfeite: o nome vem escrito ao lado. Um `id` sem desenho mostra só a folha. */
export function DesenhoDaFerramenta({ id, tamanho }: { id: string; tamanho?: number }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 72 72" aria-hidden="true">
      {DESENHOS[id as keyof typeof DESENHOS] ?? <Pagina />}
    </svg>
  );
}

const SELOS = {
  word: <Letra>W</Letra>,
  excel: <Letra>X</Letra>,
  imagem: <Foto />,
  consertado: <Chave />,
  senha: <Cadeado />,
  "sem-senha": <Cadeado aberto />,
};

/** O selo em cima do arquivo pronto: o que ele virou ou, sem nada de especial, o certo. */
export type NomeDoSelo = keyof typeof SELOS | "certo";

export function Selo({ nome, className }: { nome: NomeDoSelo; className?: string }) {
  if (nome !== "certo")
    return (
      <svg className={className} viewBox="35 33 36 36" aria-hidden="true">
        <Quadrado>{SELOS[nome]}</Quadrado>
      </svg>
    );
  return (
    <svg className={className} viewBox="0 0 60 60" aria-hidden="true">
      <circle cx="30" cy="30" r="30" fill={FUNDO} />
      <circle cx="30" cy="30" r="25" fill="var(--mel-claro)" />
      <path data-traco="" pathLength="1" d="M19.5 31L27 38.5L41 23.5" stroke="var(--tinta)" strokeWidth="4" {...traco} />
    </svg>
  );
}
