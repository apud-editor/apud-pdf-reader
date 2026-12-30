# OS CERTIFICADOS DO GOVERNO QUE VÃO DENTRO DO PROGRAMA: quem o leitor aceita como garantia do nome de quem assinou.
# Lê os três arquivos oficiais, baixados à mão, e grava cinco: as raízes e as do meio, do gov.br e da ICP-Brasil, e os
# nomes das autoridades da ICP-Brasil que o leitor conhece e não sabe conferir.
#
#   python3 scripts/certificados-do-governo.py Cadeia_GovBr-der.p7b ACcompactado.zip ACcompactadox.zip src-tauri/caixas/oficina/certificados
#
# O segundo é a "Cadeia Vigente" e o terceiro, a "Cadeia Completa", que tem também as que venceram. As duas são precisas:
# um PDF assinado em 2019 continua assinado, e o certificado só tem de ter valido naquele dia. Já a que está no
# prazo e não aparece na vigente fica de fora: o ITI não diz por quê, e na dúvida não se confia.
#
# De onde vêm (só daqui, nunca de uma cópia):
#   http://repo.iti.br/docs/Cadeia_GovBr-der.p7b  (o endereço está dentro do próprio certificado de quem assina)
#   https://www.gov.br/iti/pt-br/assuntos/repositorio/certificados-das-acs-da-icp-brasil-arquivo-unico-compactado
#
# Precisa de `pip install cryptography` (Apache-2.0/BSD), só para isto.
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.serialization import Encoding, pkcs7

# As raízes da ICP-Brasil para documentos. A v10 é de sites e a v11 de programas: não garantem quem assina um PDF. A
# primeira e a v1 usam SHA-1, que já foi quebrado; a v3, a v4, a v6, a v7 e a v13, curvas que a biblioteca não conhece.
DE_DOCUMENTOS = {f"Autoridade Certificadora Raiz Brasileira {v}" for v in ("v2", "v5", "v12")}


def nome(n):
    achados = n.get_attributes_for_oid(x509.NameOID.COMMON_NAME)
    return achados[0].value if achados else n.rfc4514_string()


def der(c):
    return c.public_bytes(Encoding.DER)


def ler(b):
    return x509.load_pem_x509_certificate(b) if b.lstrip().startswith(b"-----BEGIN") else x509.load_der_x509_certificate(b)


def assinou(pai, filho):
    """A conta, sem olhar como o nome foi escrito."""
    chave = pai.public_key()
    if not isinstance(chave, rsa.RSAPublicKey):
        return False
    try:
        chave.verify(filho.signature, filho.tbs_certificate_bytes, padding.PKCS1v15(), filho.signature_hash_algorithm)
        return True
    except Exception:
        return False


def separar(todos, e_raiz):
    """Só entra quem chega a uma raiz, com cada conta conferida."""
    raizes = [c for c in todos if c.subject == c.issuer and e_raiz(c) and assinou(c, c)]
    aceitos, meio, a_mais = list(raizes), [], []
    faltam = [c for c in todos if c not in raizes and c.subject != c.issuer]
    while True:
        novos = []
        for c in faltam:
            pai = next((p for p in aceitos if p.subject == c.issuer and assinou(p, c)), None)
            if pai:
                novos.append(c)
                # O mesmo nome escrito com outro tipo de letra por dentro: a biblioteca compara os bytes e não acharia o
                # caminho. A conta já foi conferida aqui, e esta autoridade passa a valer por si.
                (meio if pai.subject.public_bytes() == c.issuer.public_bytes() else a_mais).append(c)
        if not novos:
            break
        aceitos += novos
        faltam = [c for c in faltam if c not in novos]
    return raizes, meio, a_mais


def gravar(pasta, qual, todos, e_raiz=lambda c: True):
    raizes, meio, a_mais = separar(todos, e_raiz)
    if not raizes:
        sys.exit(f"{qual}: não achei nenhuma raiz")
    ordem = lambda c: (nome(c.subject), c.serial_number)
    (pasta / f"{qual}-raizes.der").write_bytes(b"".join(map(der, sorted(raizes, key=ordem) + sorted(a_mais, key=ordem))))
    (pasta / f"{qual}-meio.der").write_bytes(b"".join(map(der, sorted(meio, key=ordem))))
    print(f"{qual}: {len(raizes)} raízes, {len(a_mais)} que valem por si, {len(meio)} do meio, {sum(len(der(c)) for c in raizes + a_mais + meio) // 1024} KB")
    for c in raizes + a_mais:
        print(f"  {nome(c.subject)} · até {c.not_valid_after_utc:%d/%m/%Y} · SHA-256 {c.fingerprint(hashes.SHA256()).hex(':').upper()}")
    return raizes + meio + a_mais


def do_zip(caminho):
    """Sem repetir. Um certificado que nem se lê fica de fora, e o nome dele aparece."""
    achados = {}
    with zipfile.ZipFile(caminho) as z:
        for n in sorted(z.namelist()):
            if n.lower().endswith((".crt", ".cer")):
                try:
                    c = ler(z.read(n))
                    achados.setdefault(der(c), c)
                except ValueError as e:
                    print(f"  não se lê: {n} ({str(e)[:60]})")
    return list(achados.values())


def main(p7b, vigente, completa, pasta):
    pasta = Path(pasta)
    pasta.mkdir(parents=True, exist_ok=True)
    b = Path(p7b).read_bytes()
    gravar(pasta, "govbr", (pkcs7.load_pem_pkcs7_certificates if b.lstrip().startswith(b"-----BEGIN") else pkcs7.load_der_pkcs7_certificates)(b))

    atuais, todas = {der(c) for c in do_zip(vigente)}, do_zip(completa)
    if not atuais <= {der(c) for c in todas}:
        sys.exit("a cadeia completa não tem tudo o que a vigente tem: os dois arquivos são do mesmo dia?")
    agora = datetime.now(timezone.utc)
    retiradas = [c for c in todas if c.not_valid_after_utc > agora and der(c) not in atuais]
    aceitas = gravar(pasta, "icp", [c for c in todas if c not in retiradas], lambda c: nome(c.subject) in DE_DOCUMENTOS)
    # Só o nome: serve para não dizer que uma assinatura "não é da ICP-Brasil" quando ela diz que é.
    nomes_aceitos = {c.subject.public_bytes() for c in aceitas}
    outras = sorted({c.subject.public_bytes() for c in todas} - nomes_aceitos)
    (pasta / "icp-outras.der").write_bytes(b"".join(outras))
    print(f"icp: {len(outras)} nomes que se conhecem e não se conferem. No prazo, mas fora da vigente: {', '.join(sorted(nome(c.subject) for c in retiradas))}")


if __name__ == "__main__":
    if len(sys.argv) != 5:
        sys.exit("uso: python3 scripts/certificados-do-governo.py Cadeia_GovBr-der.p7b <vigente.zip> <completa.zip> <pasta>")
    main(*sys.argv[1:])
