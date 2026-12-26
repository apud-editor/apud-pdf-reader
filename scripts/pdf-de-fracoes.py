#!/usr/bin/env python3
"""Inventa testes/pdfs/fracoes.pdf: uma capa com dois logotipos fora da margem, um sumário e uma página de frações.

É feito no LaTeX de propósito: é dele o jeito de pendurar a raiz e o integral, de onde vêm os defeitos.
Pede o pdflatex (com lmodern, amsmath e tikz) e o Pillow. O PDF pronto fica no repositório: os testes não rodam isto.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

SAIDA = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "testes/pdfs/fracoes.pdf"

FRASE = "Cada canteiro recebe água uma vez por dia, e a planta mais alta de cada um é medida no fim da semana, sempre na mesma hora. "
TEXTO = r"""
\documentclass[12pt,a4paper]{report}
\usepackage[T1]{fontenc}\usepackage[utf8]{inputenc}\usepackage[brazil]{babel}
\usepackage{lmodern,amsmath,amssymb,graphicx,tikz}
\usepackage[left=3cm,right=2cm,top=3cm,bottom=2cm]{geometry}
\linespread{1.3}\setlength{\parindent}{1.3cm}
% No sumário, um vão largo entre o número e o nome, e as seções na mesma margem dos capítulos.
\makeatletter\renewcommand{\numberline}[1]{\hb@xt@ 4em{#1\hfil}}\renewcommand*{\l@section}{\@dottedtocline{1}{0em}{4em}}
\renewcommand*{\l@chapter}[2]{\addvspace{1em}{\bfseries\@dottedtocline{0}{0em}{4em}{#1}{#2}}}\makeatother
\begin{document}
\begin{titlepage}
\begin{tikzpicture}[remember picture,overlay]
\node[anchor=north west,inner sep=0] at ([xshift=1.1cm,yshift=-0.9cm]current page.north west) {\includegraphics[width=4cm]{sol.png}};
\node[anchor=north east,inner sep=0] at ([xshift=-1.1cm,yshift=-1.4cm]current page.north east) {\includegraphics[width=2.5cm]{folha.png}};
\end{tikzpicture}
\centering\vspace*{6cm}{\large Marina da Horta Inventada\par}\vspace{4cm}
{\LARGE\bfseries Quanto cresce um canteiro\\de lado $\sqrt{a_{MM}}=2{,}76$ m\par}\vspace{4cm}Serra Clara\\2026
\end{titlepage}
\begin{titlepage}\centering{\large Marina da Horta Inventada\par}\vspace{3cm}Trabalho aprovado. Serra Clara, 9 de maio de 2026:\par\vspace{2cm}
\rule{8cm}{0.4pt}\\\textbf{Rui Campos Leal}\\Orientador\par\vspace{1.5cm}\rule{8cm}{0.4pt}\\\textbf{Joana Dias Melo}\\Avaliadora\par\vspace{4cm}Serra Clara\\2026\end{titlepage}
\tableofcontents
\chapter{O canteiro}
\section{O que se mede}
FRASEFRASEFRASE
\section{A conta da água}
FRASEFRASE A primeira conta é a mais simples:
\begin{equation}\psi(p_1,p_2)=\frac{1}{\sqrt{2}}[\psi_{A}(p_1,p_2)+\psi_{B}(p_1,p_2)].\end{equation}
Somando todos os canteiros, ela fica assim:
\begin{align}\Psi(p_1,p_2)&=\sum_{x_1,x_2}\psi(p_1,p_2)\nonumber\\&=\sum_{x_1,x_2}\frac{1}{\sqrt{2}}[\psi_{A}(p_1,p_2)+\psi_{B}(p_1,p_2)]\nonumber\\&=\frac{1}{\sqrt{2}}\sum_{x_1,x_2}e^{i\phi_1}[A_{1}A_{2}+B_{1}B_{2}].\end{align}
Com o sol dos dois lados, a conta muda:
\begin{align}C(q)&=\int d\mathbf{r}\,S(\mathbf{r})[1+\cos(\mathbf{q}\cdot\mathbf{r})]\nonumber\\&=\int d\mathbf{r}\,S(\mathbf{r})[1+\frac{e^{i\mathbf{q}\cdot\mathbf{r}}+e^{-i\mathbf{q}\cdot\mathbf{r}}}{2}].\end{align}
FRASE
\section{As duas metades}
FRASE O número da conta seguinte fica no meio das duas linhas:
\begin{equation}\begin{aligned}s(p_1,x)&=s\left(K+\frac{q}{2},x\right)\simeq s(K,x),\\s(p_2,x)&=s\left(K-\frac{q}{2},x\right)\simeq s(K,x).\end{aligned}\end{equation}
Quando o canteiro é grande, vale:
\begin{equation}C_0(q,K)\simeq1+\frac{\left|\int dx\,s(K,x)e^{iq\cdot x}\right|^{2}}{\left[\int dx\,s(K,x)\right]^{2}}.\end{equation}
FRASE A conta inteira, passo a passo:
\begin{align}I&=\int dx_1\int dx_2\sqrt{S(p_1,x_1)S(p_2,x_1)}\sqrt{S(p_2,x_2)S(p_1,x_2)}\frac{1}{2}(e^{iqx_1}e^{-iqx_2}+e^{-iqx_1}e^{iqx_2})\nonumber\\&=\frac{1}{2}[\int dx\sqrt{S(p_1,x)S(p_2,x)}e^{iqx}\int dx\sqrt{S(p_2,x)S(p_1,x)}e^{-iqx}\nonumber\\&+\int dx\sqrt{S(p_1,x)S(p_2,x)}e^{-iqx}\int dx\sqrt{S(p_2,x)S(p_1,x)}e^{iqx}]\nonumber\\&=\frac{1}{2}[f(q)f^{*}(q)+f^{*}(q)f(q)]\nonumber\\&=\frac{1}{2}[2|f(q)|^{2}]\nonumber\\&=|f(q)|^{2}.\end{align}
\chapter{Os meses}
\section{Janeiro e fevereiro}
FRASEFRASE
\end{document}
""".replace("FRASE", FRASE)


def marca(onde, lado, cor, sol):
    foto = Image.new("RGBA", (lado, lado), (255, 255, 255, 0))
    lapis = ImageDraw.Draw(foto)
    m = lado // 5
    if sol:
        lapis.ellipse((m, m, lado - m, lado - m), fill=cor)
    else:
        lapis.polygon([(lado // 2, 4), (lado - m, lado // 2), (lado // 2, lado - 4), (m, lado // 2)], fill=cor)
    foto.save(onde)


with tempfile.TemporaryDirectory() as pasta:
    pasta = Path(pasta)
    marca(pasta / "sol.png", 600, (230, 160, 40, 255), True)
    marca(pasta / "folha.png", 400, (60, 130, 70, 255), False)
    (pasta / "fracoes.tex").write_text(TEXTO.strip(), "utf-8")
    for _ in range(3):  # as outras voltas acertam o sumário e o lugar dos logotipos
        subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", "fracoes.tex"], cwd=pasta, check=True, stdout=subprocess.DEVNULL)
    SAIDA.write_bytes((pasta / "fracoes.pdf").read_bytes())
print(f"✓ {SAIDA}")
