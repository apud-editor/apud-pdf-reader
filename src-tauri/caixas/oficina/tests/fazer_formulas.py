"""Faz os PDFs com fórmulas dos testes de Cobrir dados, no LaTeX, com as duas pessoas inventadas de `fazer_maldosos.py`.
Os PDFs prontos ficam em `pdfs/cobrir/`.

Cada programa guarda as letras das fórmulas de um jeito:
- formulas-de-sempre: as letras antigas do TeX, que não dizem que sinal é cada código;
- formulas-novas: as Latin Modern, em que duas letras dividem o mesmo arquivo e a mesma lista de sinais;
- formulas-ps: as antigas, passadas pelo Ghostscript, em que cada lugar se arredonda a um décimo de ponto;
- formulas-abracadas: uma chave e uma matriz, com o nome dentro ou antes delas.

Uso: python3 src-tauri/caixas/oficina/tests/fazer_formulas.py
(precisa do TeX Live, com amsmath e lmodern, e do Ghostscript)
"""
import os
import shutil
import subprocess
import tempfile

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "pdfs", "cobrir")

PESSOAS = {
    "marta": ("Marta Freire", "529.982.247-25", "(51) 94444-0192", "Rua das Pitangueiras, 72", "nina.prado@exemplo.com.br"),
    "diana": ("Diana Costa", "168.995.350-09", "(48) 95555-0147", "Rua das Laranjeiras, 128", "vera.braga@exemplo.com.br"),
}

SEM_DATA = r"\pdfinfoomitdate=1 \pdftrailerid{} \pdfsuppressptexinfo=-1 "
ANTES = {
    "formulas-de-sempre": SEM_DATA + r"\pdfgentounicode=0 ",
    "formulas-novas": SEM_DATA + r"\usepackage[T1]{fontenc}\usepackage[utf8]{inputenc}\usepackage{lmodern}",
    "formulas-ps": "",
    "formulas-abracadas": SEM_DATA,
}

FOLHA = r"""
\documentclass[11pt]{article}
%ANTES%
\usepackage{amsmath,amssymb}
\usepackage[paperwidth=400pt,paperheight=300pt,margin=36pt]{geometry}
\pagestyle{empty}\raggedright\setlength{\parindent}{0pt}
\begin{document}
%TEXTO%
\end{document}
"""

# Na primeira folha as linhas começam na margem. A segunda não tem dado nenhum. Na terceira uma linha vai de margem a margem,
# e o espaço entre as palavras depende do que há nela; a outra é centrada, e onde ela começa também depende.
CONTAS = r"""
\textbf{A conta da horta}\par
Medida por %NOME%, CPF %CPF%,\\
moradora da %CASA%.\\
Telefone %FONE%, e-mail %EMAIL%.\par
A soma das regas de %NOME% \'e $H\,\sum R_T$, com $\sqrt{a_{MM}}=2$ m.\par
A nota de %NOME% foi $\frac{17}{2}$, e a de Lia, $x^2+\frac{a+b}{c_1}$.\par
Para %NOME% vale $\displaystyle\sum_{i=1}^{n} x_i^2=\frac{n(n+1)}{2}$ e nada mais.\par
A raiz de %NOME% \'e $\sqrt{\frac{a}{b}}$, com $\left(\frac{x}{y}\right)^2$ e $\bigl[u\bigr]$ no fim.\par
$A=\begin{pmatrix} 1 & 2\\ 3 & 4\end{pmatrix}$ \'e de %NOME%, com $B=\begin{pmatrix} 5 & 6\\ 7 & 8\end{pmatrix}$.\par
O caderno fica com a turma da manh\~a.
\newpage
Nesta folha n\~ao h\'a nomes.
\[K(s;\alpha)=\frac{\int d^{3}r\,\bigl|\Psi_{\mathbf{k}}(\mathbf{r})\bigr|^{2}}{1+e^{-s^{\alpha}}}\lesssim\hbar\oint\widetilde{D}\,ds\neq\prod_i x_i\]
\newpage
\rightskip=0pt
A soma das regas de %NOME% \'e $H\sum R_T$, e a nota de $\frac{17}{2}$ ficou no caderno, com a terra ainda molhada da chuva de abril e o port\~ao aberto para a rua, como em todas as semanas.\par
\[ \text{%NOME%}=\sum_{k=0}^{m}\frac{a_k}{b_k}+\sqrt{\frac{2\pi}{e-1}} \]
"""

# Aqui o lugar das linhas vizinhas depende do nome: as duas folhas têm de virar imagem.
ABRACADAS = r"""
\[ g(x)=\begin{cases} \text{%NOME%}, & x>0\\ \text{ningu\'em}, & x\le 0\end{cases} \]
\newpage
%NOME%: $C=\begin{pmatrix} 1 & 2\\ 3 & 4\\ 5 & 6\end{pmatrix}$
"""

PDFS = [("formulas-de-sempre", CONTAS), ("formulas-novas", CONTAS), ("formulas-ps", CONTAS), ("formulas-abracadas", ABRACADAS)]


def rodar(pasta, *comando):
    r = subprocess.run(comando, cwd=pasta, env={**os.environ, "SOURCE_DATE_EPOCH": "1780000000", "FORCE_SOURCE_DATE": "1"}, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"{comando[0]}: {r.stdout[-800:]}{r.stderr[-800:]}")


for quem, dados in PESSOAS.items():
    for nome, contas in PDFS:
        texto = FOLHA.replace("%ANTES%", ANTES[nome]).replace("%TEXTO%", contas)
        for lugar, dado in zip(("NOME", "CPF", "FONE", "CASA", "EMAIL"), dados):
            texto = texto.replace(f"%{lugar}%", dado)
        with tempfile.TemporaryDirectory() as pasta:
            with open(os.path.join(pasta, "t.tex"), "w") as f:
                f.write(texto)
            if nome == "formulas-ps":
                rodar(pasta, "latex", "-interaction=nonstopmode", "t.tex")
                rodar(pasta, "dvips", "-q", "-T", "400pt,300pt", "-o", "t.ps", "t.dvi")
                rodar(pasta, "ps2pdf", "-dEmbedAllFonts=true", "t.ps", "t.pdf")
            else:
                rodar(pasta, "pdflatex", "-interaction=nonstopmode", "t.tex")
            shutil.copy(os.path.join(pasta, "t.pdf"), os.path.join(SAIDA, quem, f"{nome}.pdf"))
        print(quem, nome)
