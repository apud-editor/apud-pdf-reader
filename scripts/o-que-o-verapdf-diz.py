"""Leva PDFs ao veraPDF, o validador de referência do PDF/A.

  python3 scripts/o-que-o-verapdf-diz.py            guarda o juízo dele sobre os PDFs de prova (testes/pdfs/pdf-a/veraPDF.json)
  python3 scripts/o-que-o-verapdf-diz.py a.pdf ...  só diz o que ele acha destes

Precisa de Java 11 ou mais novo e do Maven. O veraPDF vem do Maven para node_modules/.cache: não entra no repositório nem no
programa.
"""
import io
import json
import os
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FONTE = RAIZ / "scripts" / "verapdf"
CASA = RAIZ / "node_modules" / ".cache" / "verapdf"
PROVAS = RAIZ / "testes" / "pdfs" / "pdf-a"
ONDE = ["testes/pdfs", "src-tauri/caixas/oficina/tests/pdfs", "src-tauri/caixas/oficina/src/verificar/prova"]


def preparar():
    if not (CASA / "Vera.class").exists():
        CASA.mkdir(parents=True, exist_ok=True)
        subprocess.run(["mvn", "-q", "-f", str(FONTE / "pom.xml"), "dependency:copy-dependencies", f"-DoutputDirectory={CASA}"], check=True)
        subprocess.run(["javac", "-d", str(CASA), "-cp", f"{CASA}/*", str(FONTE / "Vera.java")], check=True)


def perguntar(caminhos):
    preparar()
    saida = subprocess.run(["java", "-cp", f"{CASA}/*{os.pathsep}{CASA}", "Vera"], input="\n".join(map(str, caminhos)), capture_output=True, text=True, check=True).stdout
    return {nome: (regras.split(), porque) for nome, regras, porque in (linha.split("\t", 2) for linha in saida.splitlines())}


def guardar():
    with tempfile.TemporaryDirectory() as pasta:
        with zipfile.ZipFile(PROVAS / "um-defeito.zip") as z, zipfile.ZipFile(io.BytesIO(z.read("um-defeito.zip"))) as dentro:
            dentro.extractall(Path(pasta) / "um-defeito")
        soltos = {str(p.relative_to(RAIZ)): p for onde in ONDE for p in sorted((RAIZ / onde).rglob("*.pdf"))}
        soltos |= {f"um-defeito/{p.name}": p for p in sorted((Path(pasta) / "um-defeito").glob("*.pdf"))}
        ditos = perguntar(soltos.values())
        linhas = [f"  {json.dumps(nome, ensure_ascii=False)}: {json.dumps(' '.join(ditos[str(p)][0]))}" for nome, p in soltos.items()]
    (PROVAS / "veraPDF.json").write_text("{\n" + ",\n".join(linhas) + "\n}\n", encoding="utf-8")
    print(len(linhas), "PDFs")


if __name__ == "__main__":
    if sys.argv[1:]:
        for nome, (regras, porque) in perguntar(sys.argv[1:]).items():
            print(nome, "NÃO: " + porque if regras else "segue o PDF/A-2b")
    else:
        guardar()
