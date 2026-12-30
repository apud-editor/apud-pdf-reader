# PDFs ASSINADOS DE PROVA: gente, autoridades e chaves inventadas. As chaves se jogam fora ao acabar: fazer de novo dá
# outros arquivos, e as raizes de prova mudam junto.
# Uso: python3 pdfs-assinados.py <horta.pdf> <pasta de saida>      (pip install pyhanko, MIT, só para isto)
# Com uma pasta de PDFs no fim, assina também cada um deles, com uma e com duas assinaturas, em <saida>/todos. É a prova de
# alarme falso, para quando se mexe em depois.rs: ASSINADOS=<saida> cargo test --lib alarme_falso -- --ignored
import datetime as dt, io, re, sys
from pathlib import Path
from asn1crypto import cms as acms, x509 as ax, keys as akeys, core
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.x509.oid import NameOID
from pyhanko import stamp
from pyhanko.pdf_utils import generic
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.sign import fields, signers
from pyhanko.sign.fields import MDPPerm, SigFieldSpec, SigSeedSubFilter
from pyhanko_certvalidator.registry import SimpleCertificateStore

HORTA, SAIDA = Path(sys.argv[1]).read_bytes(), Path(sys.argv[2]); SAIDA.mkdir(parents=True, exist_ok=True)
UTC = dt.timezone.utc
QUANDO = dt.datetime(2026, 12, 28, 14, 42, 10, tzinfo=UTC)
CPF, CNPJ = "2.16.76.1.3.1", "2.16.76.1.3.3"

def rsa_(b=2048): return rsa.generate_private_key(65537, b)
def nome(cn, o): return x509.Name([x509.NameAttribute(NameOID.COUNTRY_NAME, "BR"), x509.NameAttribute(NameOID.ORGANIZATION_NAME, o), x509.NameAttribute(NameOID.COMMON_NAME, cn)])

def certificado(cn, o, chave, de=None, ca=True, desde=(2024, 1, 1), ate=(2034, 1, 1), oid=None, h=hashes.SHA512()):
    quem, com = (nome(cn, o), chave) if de is None else (de[0].subject, de[1])
    b = (x509.CertificateBuilder().subject_name(nome(cn, o)).issuer_name(quem).public_key(chave.public_key()).serial_number(x509.random_serial_number())
         .not_valid_before(dt.datetime(*desde)).not_valid_after(dt.datetime(*ate))
         .add_extension(x509.BasicConstraints(ca, None), True)
         .add_extension(x509.SubjectKeyIdentifier.from_public_key(chave.public_key()), False)
         .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(com.public_key()), False)
         .add_extension(x509.KeyUsage(not ca, not ca, False, False, False, ca, ca, False, False), True))
    if oid:
        # Um numero de documento inventado, so zeros, como os certificados de verdade trazem.
        b = b.add_extension(x509.SubjectAlternativeName([x509.OtherName(x509.ObjectIdentifier(oid), b"\x04\x2d" + b"0" * 45), x509.RFC822Name("ninguem@exemplo.example")]), False)
    return b.sign(com, h), chave

def arvore(o, *nomes, k=lambda: rsa_(4096), **prazo):
    feitos = []
    for n in nomes: feitos.append(certificado(n, o, k(), feitos[-1] if feitos else None, **prazo))
    return feitos

GOV = arvore("Gov-Br de prova", "Raiz de prova do Governo", "Intermediaria de prova do Governo", "Final de prova do Governo")
ICP = arvore("ICP-Brasil de prova", "Raiz de prova da ICP", "AC de prova da ICP", "AC de prova da ICP 2")
# Uma cadeia que ja venceu, como a v2 da ICP-Brasil, e uma que se conhece so pelo nome.
VELHA = arvore("ICP-Brasil de prova", "Raiz antiga de prova da ICP", "AC antiga de prova da ICP", desde=(2010, 6, 21), ate=(2023, 6, 21))
OUTRA = arvore("ICP-Brasil de prova", "Raiz de prova que nao se confere", "AC de prova que nao se confere")
DE_2019 = certificado("HELENA DUARTE PIRES:00000000000", "ICP-Brasil de prova", rsa_(), VELHA[-1], ca=False, oid=CPF, desde=(2018, 5, 2), ate=(2021, 5, 2), h=hashes.SHA256())
DE_OUTRA = certificado("HELENA DUARTE PIRES:00000000000", "ICP-Brasil de prova", rsa_(), OUTRA[-1], ca=False, oid=CPF, h=hashes.SHA256())
JOANA = certificado("JOANA PRATES", "Gov-Br de prova", rsa_(), GOV[-1], ca=False, oid=CPF, h=hashes.SHA256())
HELENA = certificado("HELENA DUARTE PIRES:00000000000", "ICP-Brasil de prova", rsa_(), ICP[-1], ca=False, oid=CPF, h=hashes.SHA256())
PADARIA = certificado("PADARIA DO LARGO LTDA:00000000000000", "ICP-Brasil de prova", rsa_(), ICP[-1], ca=False, oid=CNPJ, h=hashes.SHA256())
VENCIDA = certificado("JOANA PRATES", "Gov-Br de prova", rsa_(), GOV[-1], ca=False, desde=(2024, 1, 1), ate=(2025, 1, 1), h=hashes.SHA256())
SOLTA = certificado("JOANA PRATES", "Gov-Br de prova", rsa_(), None, ca=False)
# Diz que quem a emitiu foi a de verdade, mas quem assinou foi outra chave.
FALSA_AC = (GOV[-1][0], rsa_(4096))
FALSA = certificado("JOANA PRATES", "Gov-Br de prova", rsa_(), FALSA_AC, ca=False)
# O certificado de uma pessoa nao pode emitir outro.
DE_PESSOA = certificado("MARIA INVENTADA", "Gov-Br de prova", rsa_(), JOANA, ca=False)
CURVA = certificado("HELENA DUARTE PIRES:00000000000", "ICP-Brasil de prova", ec.generate_private_key(ec.SECP521R1()), ICP[-1], ca=False)
CURVA256 = certificado("HELENA DUARTE PIRES:00000000000", "ICP-Brasil de prova", ec.generate_private_key(ec.SECP256R1()), ICP[-1], ca=False)

der = lambda c: c.public_bytes(serialization.Encoding.DER)
C = SAIDA / "certificados"; C.mkdir(exist_ok=True)
for n, cs in (("govbr-raizes", GOV[:1]), ("govbr-meio", GOV[1:]), ("icp-raizes", [ICP[0], VELHA[0]]), ("icp-meio", [*ICP[1:], *VELHA[1:]])): (C / f"{n}.der").write_bytes(b"".join(der(c) for c, _ in cs))
(C / "icp-outras.der").write_bytes(b"".join(c.subject.public_bytes() for c, _ in OUTRA))

def em_ber(d: bytes, fundo=0) -> bytes:
    """Os recipientes de fora com tamanho indefinido, como o gov.br manda. O que foi assinado fica como estava."""
    def cabeca(b, i):
        t = b[i]; n = b[i + 1]; j = i + 2
        if n & 0x80: q = n & 0x7f; n = int.from_bytes(b[j:j + q], "big"); j += q
        return t, j, j + n
    def filhos(b):
        i = 0
        while i < len(b):
            t, a, z = cabeca(b, i); yield t, b[i:z], b[a:z]; i = z
    t, a, z = cabeca(d, 0)
    if fundo == 0: return bytes([t, 0x80]) + b"".join(em_ber(x, 1) if y == 0xa0 else x for y, x, _ in filhos(d[a:z])) + b"\0\0"
    if fundo == 1: return bytes([t, 0x80]) + b"".join(em_ber(x, 2) for _, x, _ in filhos(d[a:z])) + b"\0\0"
    # SignedData: abre-se o conteudo e o conjunto de certificados (o certificado dentro dele, nao).
    return bytes([t, 0x80]) + b"".join(bytes([y, 0x80]) + v + b"\0\0" if y in (0x30, 0xa0) else x for y, x, v in filhos(d[a:z])) + b"\0\0"

class Assinador(signers.SimpleSigner):
    ber = False
    async def async_sign_general_data(self, *a, **k): return await super().async_sign_general_data(*a, **k)

def quem_assina(quem, cadeia=()):
    loja = SimpleCertificateStore(); [loja.register(ax.Certificate.load(der(c))) for c, _ in cadeia]
    return Assinador(signing_cert=ax.Certificate.load(der(quem[0])), signing_key=akeys.PrivateKeyInfo.load(quem[1].private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())), cert_registry=loja)

def assinar(pdf, quem, campo, cadeia=(), certifica=False, cades=False, ber=False, md='sha256', quando=QUANDO, caixa=(320, 90, 520, 150), senha=None, novo=True):
    w = IncrementalPdfFileWriter(io.BytesIO(pdf), strict=False)
    if senha is not None: w.encrypt(senha)
    if novo: fields.append_signature_field(w, SigFieldSpec(campo, on_page=-1, box=caixa))
    meta = signers.PdfSignatureMetadata(field_name=campo, md_algorithm=md, certify=certifica, docmdp_permissions=MDPPerm.FILL_FORMS,
        subfilter=SigSeedSubFilter.PADES if cades else SigSeedSubFilter.ADOBE_PKCS7_DETACHED)
    s = signers.PdfSigner(meta, quem_assina(quem, cadeia), stamp_style=stamp.TextStampStyle(stamp_text="Documento assinado digitalmente\n%(signer)s\nData: %(ts)s"))
    import pyhanko.sign.signers.pdf_signer as ps, pyhanko.sign.signers.pdf_cms as pc
    fora = dt.datetime
    class Relogio(dt.datetime):
        @classmethod
        def now(cls, tz=None): return quando.astimezone(tz) if tz else quando.replace(tzinfo=None)
    import pyhanko.sign.signers.pdf_byterange as pb, pyhanko.sign.attributes as at, pyhanko.stamp.text as st
    antes = []
    for m in (ps, pc, pb, at, st):
        if hasattr(m, "datetime"):
            antes.append((m, m.datetime)); m.datetime = Relogio if isinstance(m.datetime, type) else type("D", (), {"datetime": Relogio, "timezone": dt.timezone, "timedelta": dt.timedelta})
    try: fim = s.sign_pdf(w).getvalue()
    finally:
        for m, d in antes: m.datetime = d
    return por_em_ber(fim) if ber else fim

def ultimo_vao(pdf):
    a, b, c, d = [list(map(int, m.groups())) for m in re.finditer(rb"/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]", pdf)][-1]
    return b, c
def por_em_ber(pdf):
    a, z = ultimo_vao(pdf); d = bytes.fromhex(pdf[a + 1:z - 1].decode())
    n = int.from_bytes(d[2:2 + (d[1] & 0x7f)], "big") + 2 + (d[1] & 0x7f)
    b = em_ber(d[:n]); assert len(b) * 2 <= z - a - 2
    return pdf[:a + 1] + b.hex().encode().ljust(z - a - 2, b"0") + pdf[z - 1:]

def acrescentar(pdf, faz, senha=None):
    w = IncrementalPdfFileWriter(io.BytesIO(pdf), strict=False)
    faz(w); s = io.BytesIO(); w.write(s); return s.getvalue()
def tapar(w):
    pagina, _ = w.find_page_for_modification(0); p = pagina.get_object()
    novo = w.add_object(generic.StreamObject(stream_data=b"q 1 1 1 rg 60 500 400 120 re f Q"))
    velho = p.raw_get("/Contents"); lista = list(velho.get_object()) if isinstance(velho.get_object(), generic.ArrayObject) else [velho]
    p["/Contents"] = generic.ArrayObject([*lista, novo]); w.update_container(p)
def nota(w):
    pagina, _ = w.find_page_for_modification(0); p = pagina.get_object()
    n = w.add_object(generic.DictionaryObject({generic.pdf_name("/Type"): generic.pdf_name("/Annot"), generic.pdf_name("/Subtype"): generic.pdf_name("/Text"), generic.pdf_name("/Rect"): generic.ArrayObject(map(generic.NumberObject, (50, 50, 70, 70))), generic.pdf_name("/Contents"): generic.pdf_string("Uma nota")}))
    a = p.get("/Annots"); p["/Annots"] = generic.ArrayObject([*(a or []), n]); w.update_container(p)
def campo_falso(w):
    # Um campo de assinatura sem assinatura nenhuma, com um desenho por cima do texto.
    pagina, _ = w.find_page_for_modification(0); p = pagina.get_object()
    N, G = generic.pdf_name, generic.NumberObject
    desenho = w.add_object(generic.StreamObject({N("/Type"): N("/XObject"), N("/Subtype"): N("/Form"), N("/BBox"): generic.ArrayObject(map(G, (0, 0, 400, 120)))}, stream_data=b"1 1 1 rg 0 0 400 120 re f"))
    n = w.add_object(generic.DictionaryObject({N("/Type"): N("/Annot"), N("/Subtype"): N("/Widget"), N("/FT"): N("/Sig"), N("/T"): generic.pdf_string("Outra"), N("/F"): G(4), N("/Rect"): generic.ArrayObject(map(G, (60, 500, 460, 620))), N("/AP"): generic.DictionaryObject({N("/N"): desenho})}))
    a = p.get("/Annots"); p["/Annots"] = generic.ArrayObject([*(a or []), n]); w.update_container(p)
    f = w.root["/AcroForm"]; f["/Fields"].append(n); w.update_container(f["/Fields"]); w.update_container(f)
def com_dss(w):
    dss = w.add_object(generic.DictionaryObject({generic.pdf_name("/Type"): generic.pdf_name("/DSS"), generic.pdf_name("/Certs"): generic.ArrayObject([w.add_object(generic.StreamObject(stream_data=der(ICP[1][0])))])}))
    w.root["/DSS"] = dss; w.update_root()

def com_carimbo(pdf):
    # O carimbo do tempo que outros programas poem para a assinatura valer por mais anos. Nao se ve na pagina.
    from pyhanko.sign.timestamps import DummyTimeStamper
    c = certificado("CARIMBO INVENTADO", "ICP-Brasil de prova", rsa_(), ICP[-1], ca=False)
    quem = DummyTimeStamper(tsa_cert=ax.Certificate.load(der(c[0])), tsa_key=quem_assina(c).signing_key, fixed_dt=QUANDO + dt.timedelta(hours=1))
    return signers.PdfTimeStamper(quem).timestamp_pdf(IncrementalPdfFileWriter(io.BytesIO(pdf), strict=False), "sha256").getvalue()

def por(nome, pdf): (SAIDA / f"{nome}.pdf").write_bytes(pdf); print(f"{nome}: {len(pdf)}")
D = dict(certifica=True, ber=True)
gov = assinar(HORTA, JOANA, "Joana", **D); por("govbr", gov)
i = gov.index(b"stream") + 20; por("trocado", gov[:i] + bytes([gov[i] ^ 1]) + gov[i + 1:])
por("anotado-depois", acrescentar(gov, nota)); por("tapado-depois", acrescentar(gov, tapar)); por("campo-falso", acrescentar(gov, campo_falso))
amanha = QUANDO + dt.timedelta(hours=21, minutes=28); LADO = (60, 90, 260, 150)
duas = assinar(gov, HELENA, "Helena", ICP[1:], cades=True, quando=amanha, caixa=LADO); por("duas", duas)
por("tapado-entre-duas", assinar(acrescentar(gov, tapar), HELENA, "Helena", ICP[1:], cades=True, quando=amanha, caixa=LADO))
por("tapado-depois-de-duas", acrescentar(duas, tapar))
# Uma assinatura que se desenha por cima da pagina toda, e duas que o leitor nao sabe conferir.
por("tapa-a-pagina", assinar(gov, HELENA, "Helena", ICP[1:], cades=True, quando=amanha, caixa=(20, 20, 575, 800)))
por("govbr-e-curva-521", assinar(gov, CURVA, "Helena", ICP[1:], cades=True, quando=amanha, caixa=LADO)); por("govbr-e-sha1", assinar(gov, HELENA, "Helena", ICP[1:], quando=amanha, caixa=LADO, md="sha1"))
por("duas-govbr", assinar(gov, JOANA, "Joana2", ber=True, quando=amanha, caixa=LADO))
icp = assinar(HORTA, HELENA, "Helena", ICP[1:], cades=True); por("icp", icp); por("icp-com-dss", acrescentar(icp, com_dss)); por("icp-dss-e-nota", acrescentar(acrescentar(icp, com_dss), nota))
por("icp-com-carimbo", com_carimbo(acrescentar(icp, com_dss)))
por("icp-so-a-pessoa", assinar(HORTA, HELENA, "Helena", cades=True)); por("empresa", assinar(HORTA, PADARIA, "Padaria", ICP[1:], cades=True))
por("curva-256", assinar(HORTA, CURVA256, "Helena", ICP[1:], cades=True)); por("curva-521", assinar(HORTA, CURVA, "Helena", ICP[1:], cades=True))
por("vencida", assinar(HORTA, VENCIDA, "Joana", **D)); por("solta", assinar(HORTA, SOLTA, "Joana", **D)); por("falsa", assinar(HORTA, FALSA, "Joana", GOV[1:], certifica=True)); por("de-pessoa", assinar(HORTA, DE_PESSOA, "Maria", [JOANA, *GOV[1:]], certifica=True))
em_2019 = dt.datetime(2019, 3, 14, 17, 5, 0, tzinfo=UTC)
por("de-2019", assinar(HORTA, DE_2019, "Helena", VELHA[1:], cades=True, quando=em_2019)); por("de-2019-hoje", assinar(HORTA, DE_2019, "Helena", VELHA[1:], cades=True))
por("de-outra-autoridade", assinar(HORTA, DE_OUTRA, "Helena", OUTRA[1:], cades=True))
por("sha1", assinar(HORTA, JOANA, "Joana", GOV[1:], certifica=True, md="sha1"))
# A conta da assinatura trocada, com o resumo do PDF certo: os ultimos bytes do envelope sao ela.
a, z = ultimo_vao(gov); fim_da_conta = len(gov[a + 1:z - 1].rstrip(b"0")) // 2 * 2; k = a + 1 + fim_da_conta - 60
por("conta-trocada", gov[:k] + (b"1" if gov[k:k + 1] != b"1" else b"2") + gov[k + 1:])
# Embrulho: o vao que a assinatura nao cobre fica maior do que ela, e nele cabe outra coisa.
a, z = ultimo_vao(gov); m = list(re.finditer(rb"/ByteRange\s*\[[^\]]*\]", gov))[-1]
b2 = b"/ByteRange [0 %d %d %d]" % (a, z + 64, len(gov) - z); troca = b2.ljust(len(m.group()), b" ") if len(b2) <= len(m.group()) else None
if troca: x = gov[:m.start()] + troca + gov[m.end():]; por("embrulho", x[:z] + b" /Isto (nao foi assinado) ".ljust(64) + x[z:])
vazio = acrescentar(HORTA, lambda w: fields.append_signature_field(w, SigFieldSpec("Joana", on_page=0, box=LADO)))
por("campo-que-esperava", assinar(vazio, JOANA, "Joana", ber=True, novo=False)); por("campo-que-espera-outra", assinar(acrescentar(vazio, lambda w: fields.append_signature_field(w, SigFieldSpec("Helena", on_page=0, box=(320, 90, 520, 150)))), JOANA, "Joana", ber=True, novo=False))

if len(sys.argv) > 3:
    T = SAIDA / "todos"; T.mkdir(exist_ok=True)
    for f in sorted(Path(sys.argv[3]).rglob("*.pdf")):
        senha = "vaso" if "senha" in f.stem else None
        try:
            um = assinar(f.read_bytes(), JOANA, "Joana 6b", **D, senha=senha)
            dois = assinar(um, HELENA, "Helena 6b", ICP[1:], cades=True, quando=amanha, caixa=LADO, senha=senha)
        except Exception as e: print(f"{f.name}: nao se assina ({type(e).__name__}: {str(e)[:80]})"); continue
        (T / f"{f.stem}.1.pdf").write_bytes(um); (T / f"{f.stem}.2.pdf").write_bytes(dois)
