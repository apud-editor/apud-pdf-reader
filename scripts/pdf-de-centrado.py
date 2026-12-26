#!/usr/bin/env python3
"""Inventa testes/pdfs/centrado.pdf: linhas centradas de larguras parecidas na folha de rosto e na de aprovação, e um
sumário com nomes de duas linhas, com a palavra partida no fim da primeira.

É feito no LaTeX, como o fracoes.pdf. Pede o pdflatex (com lmodern e amsmath). O PDF pronto fica no repositório: os testes não rodam isto.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

SAIDA = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "testes/pdfs/centrado.pdf"

FRASE = "Cada canteiro recebe água uma vez por dia, e a planta mais alta de cada um é medida no fim da semana, sempre na mesma hora. "
TITULO = r"Crescimento das hortaliças em canteiro largo\\$\sqrt{a_{MM}}=2{,}76$ m de lado e regados só pela manhã"
TEXTO = r"""
\documentclass[12pt,a4paper]{report}
\usepackage[T1]{fontenc}\usepackage[utf8]{inputenc}\usepackage[brazil]{babel}
\usepackage{lmodern,amsmath}
\usepackage[left=3cm,right=2cm,top=3cm,bottom=2cm]{geometry}
\linespread{1.3}\setlength{\parindent}{1.3cm}
\makeatletter\renewcommand{\numberline}[1]{\hb@xt@ 4em{#1\hfil}}\renewcommand*{\l@section}{\@dottedtocline{1}{0em}{4em}}
\renewcommand*{\l@chapter}[2]{\addvspace{1em}{\bfseries\@dottedtocline{0}{0em}{4em}{#1}{#2}}}\makeatother
\begin{document}
\begin{titlepage}\centering{\large Marina da Horta Inventada\par}\vspace{4cm}
{\linespread{1.7}\Large\bfseries TITULO\par}\vspace{3cm}
{\large Orientador: Rui Campos Leal\\Coorientadora: Joana Dias Melo\par}\vspace{3cm}
Professor: Davi Rocha Lima\\Professora: Lia Souza Reis\par\vspace{3cm}Serra Clara\\2026\end{titlepage}
\begin{titlepage}\centering{\large Marina da Horta Inventada\par}\vspace{2cm}{\linespread{1}\Large\bfseries TITULO\par}\vspace{2cm}
Trabalho aprovado. Serra Clara, 9 de maio de 2026:\par\vspace{2cm}
\rule{8cm}{0.4pt}\\\textbf{Rui Campos Leal}\\Orientador\par\vspace{4cm}Serra Clara\\2026\end{titlepage}
\tableofcontents
\chapter{O canteiro}
\section{O que se mede no canteiro e como se anota o crescimento das plan\-tas de folha}
FRASEFRASEFRASE
\section{A ÁGUA QUE CADA CANTEIRO RECEBE NA SEMANA E O CRESCI\-MENTO DE TODAS AS PLANTAS}
FRASEFRASEFRASE

FRASEFRASEFRASEFRASEFRASEFRASEFRASEFRASEFRASE
\chapter{Os meses}
\section{Janeiro}
FRASEFRASEFRASEFRASEFRASEFRASEFRASE

FRASEFRASEFRASEFRASEFRASEFRASEFRASE

\end{document}
""".replace("FRASE", FRASE).replace("TITULO", TITULO)

with tempfile.TemporaryDirectory() as pasta:
    pasta = Path(pasta)
    (pasta / "centrado.tex").write_text(TEXTO.strip(), "utf-8")
    for _ in range(3):  # as outras voltas acertam o sumário
        subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", "centrado.tex"], cwd=pasta, check=True, stdout=subprocess.DEVNULL)
    SAIDA.write_bytes((pasta / "centrado.pdf").read_bytes())
print(f"✓ {SAIDA}")
