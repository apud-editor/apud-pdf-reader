#!/usr/bin/env python3
"""Inventa testes/pdfs/formulas.pdf: fórmulas no meio da frase e em linha própria, citações repetidas e uma foto com setas.

É feito no LaTeX de propósito: ele pendura a raiz e o somatório abaixo da linha de base, e é daí que vêm os defeitos.
Pede o pdflatex (com lmodern, amsmath, tikz e hyperref) e o Pillow. O PDF pronto fica no repositório: os testes não rodam isto.
"""
import random
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

SAIDA = Path(__file__).resolve().parent.parent / "testes/pdfs/formulas.pdf"

TEXTO = r"""
\documentclass[12pt,a4paper]{article}
\usepackage[T1]{fontenc}\usepackage[utf8]{inputenc}\usepackage[brazil]{babel}
\usepackage{lmodern,amsmath,amssymb,graphicx,tikz}
\usepackage[left=3cm,right=2cm,top=3cm,bottom=2cm]{geometry}
\usepackage[colorlinks=false,pdfborder={0 0 0}]{hyperref}
\hypersetup{pdftitle={A conta da horta},pdfauthor={Horta da Vila}}
\linespread{1.3}\setlength{\parindent}{1.3cm}
\numberwithin{equation}{section}
\begin{document}
\begin{center}\Large\textbf{A conta da horta: quanto cresce um canteiro de lado $\sqrt{a_{MM}}=2{,}76$ m com pouca água}\end{center}
\section{O que se mede}
Cada canteiro recebe água uma vez por dia. A planta mais alta de cada um é medida no fim da semana, sempre na mesma hora, e o lado do canteiro, $\sqrt{a_{MM}}=2{,}76$ m, não muda durante o ano inteiro. A água que chega à raiz é a soma das regas ($H\,\sum R_T$), e o que sobra escorre para o canteiro de baixo. Para comparar os canteiros, usamos o crescimento por litro, que fica perto de $10^{-3}$ m, um número pequeno, mas que se repete todas as semanas \cite{caderno}.

O crescimento depende da soma das regas $H\,\sum R_T$ e do tempo de sol. Na sombra, a planta cresce na forma $\frac{1}{2}(s\,2^{1/\alpha}T)^{\alpha}$, e no sol forte ela segue $e^{-\frac{1}{2}(sT)^{\alpha}}$. As duas contas estão na Eq.~\eqref{eq:razao}, e o desenho do canteiro está na Fig.~\ref{fig:canteiro}. A tabela das regas veio do caderno da horta \cite{caderno}, e as datas também \cite{caderno}. O tempo de sol foi lido no almanaque \cite{almanaque}.

A altura média de um canteiro, com todas as plantas dele, é:
\begin{equation}\int d^{3}r\,D_c(\mathbf{r})=1.\label{eq:um}\end{equation}
Quando o sol é fraco, a conta muda de forma, mas continua com o mesmo tempo $T$:
\begin{align}\widetilde{D}_c(s)&=|\widetilde{S}_c(s)|^{2}\nonumber\\&=e^{-(sT)^{\alpha}}\\&=e^{-\frac12\left(s\,2^{1/\alpha}T\right)^{\alpha}}.\nonumber\end{align}
A razão entre o canteiro com sol e o canteiro na sombra é:
\begin{align}K(s;\alpha,T)&=\frac{C_{s}(s)}{C_{0}(s)}\nonumber\\&=\frac{\int d^{3}r\,D_c(\mathbf{r})\left|\Psi_{\mathbf{k}}(\mathbf{r})\right|^{2}}{1+e^{-(sT)^{\alpha}}}.\label{eq:razao}\end{align}
\clearpage
\section{O canteiro}
O desenho mostra o canteiro antes e depois da chuva. As setas dizem para que lado a água escorre, e os nomes foram escritos por cima da foto. A terra é a mesma nos dois lados, e o canteiro de baixo recebe o que sobra do de cima, como se vê melhor ao fim da tarde, quando a sombra é comprida.
\begin{figure}[h]\centering
\begin{tikzpicture}\node[inner sep=0] (f) {\includegraphics[width=8cm]{canteiro.png}};
\draw[very thick,->] (3.2,1.2)--(5.6,1.2);\draw[very thick,->] (-3.2,-1.2)--(-5.6,-1.2);\draw[dashed,thick] (-6,0.9)--(6,0.9);\draw[dashed,thick] (-6,-0.9)--(6,-0.9);
\draw[->] (1.6,1.65)--(0.6,0.8);\node[font=\sffamily\small] at (2.6,1.75) {alface e couve};\node[font=\sffamily\small] at (3.4,-1.75) {tomate};\node[font=\sffamily\small] at (-5,-2.2) {antes da chuva};\end{tikzpicture}
\caption{O canteiro visto de cima, com as setas da água. As linhas tracejadas marcam a beirada, e o lado tem $\sqrt{a_{MM}}=2{,}76$ m.}\label{fig:canteiro}\end{figure}

Depois da chuva, o crescimento por canteiro volta ao que era, e a soma $H\,\sum R_T$ do mês pode ser refeita com a Eq.~\eqref{eq:um}. A conta de um mês inteiro junta as quatro semanas:
\begin{equation}A(s)=\sum_{n=1}^{4}\left[\frac{N_n(s)}{N_n(s)+M_n(s)}\right]^{2}+\sqrt{\frac{2\pi\eta}{e^{2\pi\eta}-1}}.\end{equation}
\begin{thebibliography}{9}
\bibitem{caderno} Caderno da Horta da Vila. As regas de cada semana, 2025.
\bibitem{almanaque} Almanaque do Sol. Os dias compridos e os curtos, 2024.
\end{thebibliography}
\end{document}
"""

def canteiro(onde):
    random.seed(4)
    foto = Image.new("RGB", (900, 420), "white")
    lapis = ImageDraw.Draw(foto)
    for _ in range(900):
        x, y, r = random.gauss(450, 150), random.gauss(210, 60), random.randint(6, 16)
        cor = random.choice([(74, 140, 60), (120, 170, 70), (200, 60, 50), (230, 170, 40)])
        lapis.ellipse((x - r, y - r, x + r, y + r), fill=cor, outline=(40, 60, 30))
    foto.save(onde)

with tempfile.TemporaryDirectory() as pasta:
    pasta = Path(pasta)
    canteiro(pasta / "canteiro.png")
    (pasta / "formulas.tex").write_text(TEXTO.strip(), "utf-8")
    for _ in range(2):  # a segunda volta acerta os números das referências
        subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", "formulas.tex"], cwd=pasta, check=True, stdout=subprocess.DEVNULL)
    SAIDA.write_bytes((pasta / "formulas.pdf").read_bytes())
print(f"✓ {SAIDA}")
