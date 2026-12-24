"""Faz os PDFs pequenos dos testes da oficina: os jeitos diferentes de um arquivo ser montado, cifrado e assinado.
Tudo inventado. Os PDFs prontos ficam guardados em `pdfs/`; só rode de novo para mudar algum.

Uso: python3 src-tauri/caixas/oficina/tests/fazer.py  (precisa de reportlab, pikepdf, pyhanko e cryptography)
"""
import datetime
import io
import os
import re

import pikepdf
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from pikepdf import Array, Dictionary, Name, String
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.sign import fields, signers
from reportlab.pdfgen import canvas

SAIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pdfs")
os.makedirs(SAIDA, exist_ok=True)


def base(paginas=3):
    b = io.BytesIO()
    c = canvas.Canvas(b, pagesize=(400, 300), invariant=1)
    for i in range(paginas):
        c.setFont("Helvetica", 14)
        c.drawString(40, 200, f"Lista de compras da casa, folha {i + 1}")
        c.drawString(40, 180, "terra, adubo e tres vasos de barro")
        c.showPage()
    c.save()
    return b.getvalue()


def guardar(nome, conteudo):
    with open(os.path.join(SAIDA, nome), "wb") as f:
        f.write(conteudo)


def salvo(d, **como):
    b = io.BytesIO()
    d.save(b, static_id=True, **como)
    return b.getvalue()


def de_imprimir():
    """O que muda no papel: o que o PDF deixa, o formulário preenchido e o que cada anotação diz de si."""
    for nome, deixa in (
        ("nao-deixa-imprimir", dict(print_lowres=False, print_highres=False)),
        ("so-imprime-borrado", dict(print_lowres=True, print_highres=False)),
    ):
        guardar(f"{nome}.pdf", salvo(pikepdf.open(io.BytesIO(base())), encryption=pikepdf.Encryption(owner="dono", user="", R=4, allow=pikepdf.Permissions(**deixa))))

    b = io.BytesIO()
    c = canvas.Canvas(b, pagesize=(400, 300), invariant=1)
    c.drawString(40, 250, "Nome")
    for nome, y in (("com desenho", 200), ("so o valor", 150)):
        c.acroForm.textfield(name=nome, x=40, y=y, width=300, height=24, value="Jo Horta", borderWidth=0)
    c.save()
    d = pikepdf.open(io.BytesIO(b.getvalue()))
    pagina = d.pages[0]
    # Muitos programas gravam só o valor e deixam o desenho para quem abre.
    del pagina.Annots[1]["/AP"]
    d.Root.AcroForm.NeedAppearances = True

    def anotar(tipo, caixa, marcas, cor):
        x1, y1, x2, y2 = caixa
        desenho = d.make_stream(b"%g %g %g rg 0 0 %d %d re f" % (*cor, x2 - x1, y2 - y1), Type=Name.XObject, Subtype=Name.Form, BBox=[0, 0, x2 - x1, y2 - y1])
        pagina.Annots.append(d.make_indirect(Dictionary(Type=Name.Annot, Subtype=tipo, Rect=Array(caixa), F=marcas, AP=Dictionary(N=desenho))))

    anotar(Name.Square, [40, 100, 80, 120], 0, (1, 0, 0))  # vermelho: esqueceu de dizer que se imprime
    anotar(Name.Square, [100, 100, 140, 120], 2, (1, 0, 0))  # escondido
    anotar(Name.Square, [160, 100, 200, 120], 36, (0, 0, 1))  # azul: só no papel
    anotar(Name.Screen, [220, 100, 260, 120], 0, (0, 1, 0))  # verde: um botão da tela, que não é de imprimir
    guardar("ficha-preenchida.pdf", salvo(d))


def montagens():
    moderno = dict(object_stream_mode=pikepdf.ObjectStreamMode.generate)
    guardar("moderno.pdf", salvo(pikepdf.open(io.BytesIO(base())), **moderno))
    guardar("para-a-web.pdf", salvo(pikepdf.open(io.BytesIO(base())), linearize=True, **moderno))
    guardar("lixo-antes.pdf", b"HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\n\r\n" + base(1))

    # Como o Word grava: um índice antigo e, junto, um moderno, que esconde alguns objetos.
    bruto = salvo(pikepdf.open(io.BytesIO(base(1))), object_stream_mode=pikepdf.ObjectStreamMode.disable)
    raiz = re.search(rb"/Root (\d+) 0 R", bruto)[1]
    corpo = bruto[: bruto.rindex(b"xref\n0")]
    primeiro = int(re.search(rb"/Size (\d+)", bruto)[1])
    pacote = b"%d 0 << /Type /Annot /Subtype /Text /Rect [10 10 30 30] /Contents (escondida no pacote) >>" % (primeiro + 2)
    corpo += b"%d 0 obj\n<< /Type /ObjStm /N 1 /First %d /Length %d >>\nstream\n%s\nendstream\nendobj\n" % (primeiro, len(b"%d 0 " % (primeiro + 2)), len(pacote), pacote)
    onde_pacote = corpo.rindex(b"%d 0 obj" % primeiro)
    onde_moderno = len(corpo)
    linha = b"\x02" + primeiro.to_bytes(4, "big") + b"\x00"
    corpo += b"%d 0 obj\n<< /Type /XRef /Size %d /W [1 4 1] /Index [%d 1] /Root %s 0 R /Length %d >>\nstream\n%s\nendstream\nendobj\n" % (primeiro + 1, primeiro + 3, primeiro + 2, raiz, len(linha), linha)
    # A página aponta para o que está escondido.
    pagina = re.search(rb"/Type /Page\b", corpo)
    corpo = corpo[: pagina.start()] + b"/Annots [%d 0 R] " % (primeiro + 2) + corpo[pagina.start():]
    desvio = len(b"/Annots [%d 0 R] " % (primeiro + 2))
    onde_pacote, onde_moderno = onde_pacote + desvio, onde_moderno + desvio
    posicoes = {int(m[1]): m.start() for m in re.finditer(rb"(?m)^(\d+) 0 obj", corpo)}
    tabela = b"xref\n0 %d\n0000000000 65535 f \n" % (primeiro + 2)
    tabela += b"".join(b"%010d 00000 n \n" % posicoes[n] for n in range(1, primeiro + 2))
    fim = b"trailer\n<< /Size %d /Root %s 0 R /XRefStm %d >>\nstartxref\n%d\n%%%%EOF\n" % (primeiro + 3, raiz, onde_moderno, len(corpo))
    assert posicoes[primeiro] == onde_pacote and posicoes[primeiro + 1] == onde_moderno
    guardar("como-o-word.pdf", corpo + tabela + fim)


def cifras():
    for nome, como, moderno in [
        ("cifra-40.pdf", dict(R=2), False),
        ("cifra-128.pdf", dict(R=3, aes=False, metadata=False), False),
        ("cifra-aes-128.pdf", dict(R=4), False),
        ("cifra-aes-128-moderno.pdf", dict(R=4), True),
        ("cifra-aes-256-moderno.pdf", dict(R=6), True),
    ]:
        if como["R"] < 4:
            como = {**como, "aes": False, "metadata": False}
        modo = pikepdf.ObjectStreamMode.generate if moderno else pikepdf.ObjectStreamMode.disable
        guardar(nome, salvo_cifrado(modo, pikepdf.Encryption(user="vaso", owner="dono", **como)))
    # Os dados da cifra escritos dentro do próprio fim do arquivo, sem número.
    bruto = salvo_cifrado(pikepdf.ObjectStreamMode.disable, pikepdf.Encryption(user="vaso", owner="dono", R=3, aes=False, metadata=False))
    numero = re.search(rb"/Encrypt (\d+) 0 R", bruto)[1]
    dados = re.search(rb"\n%s 0 obj\n(<<.*?>>)\nendobj" % numero, bruto, re.S)[1]
    guardar("cifra-sem-numero.pdf", bruto.replace(b"/Encrypt %s 0 R" % numero, b"/Encrypt " + dados))
    # Quem abre com a senha comum não pode anotar; o dono pode.
    so_o_dono = pikepdf.Permissions(modify_annotation=False, modify_other=False, modify_form=False)
    guardar("so-o-dono-anota.pdf", salvo_cifrado(pikepdf.ObjectStreamMode.disable, pikepdf.Encryption(user="vaso", owner="dono", R=6, allow=so_o_dono)))


def salvo_cifrado(modo, cifra):
    d = pikepdf.open(io.BytesIO(base(2)))
    d.pages[0].Annots = d.make_indirect(Array([d.make_indirect(Dictionary(
        Type=Name.Annot, Subtype=Name.Text, Rect=[10, 10, 30, 30], Contents=String("já estava aqui"), T=String("Ana")))]))
    b = io.BytesIO()
    d.save(b, encryption=cifra, object_stream_mode=modo)
    return b.getvalue()


def listas():
    """A mesma lista em duas páginas, uma anotação sem número, códigos repetidos, janelinha e resposta."""
    d = pikepdf.open(io.BytesIO(base(4)))
    nota = lambda texto, **mais: Dictionary(Type=Name.Annot, Subtype=Name.Text, Rect=[10, 10, 30, 30], Contents=String(texto), **mais)
    comum = d.make_indirect(Array([nota("sem número, na lista de duas páginas")]))
    d.pages[0].Annots = comum
    d.pages[1].Annots = comum
    grifo = d.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Highlight, Rect=[40, 196, 200, 212], NM=String("igual"), Contents=String("com janelinha"), C=[1, 1, 0], QuadPoints=[40, 212, 200, 212, 40, 196, 200, 196]))
    janelinha = d.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Popup, Rect=[200, 200, 300, 260], Parent=grifo))
    grifo.Popup = janelinha
    resposta = d.make_indirect(nota("uma resposta", IRT=grifo))
    estado = d.make_indirect(nota("Aceita", IRT=grifo, StateModel=String("Review"), State=String("Accepted")))
    d.pages[2].Annots = Array([grifo, janelinha, d.make_indirect(nota("mesmo código", NM=String("igual"))), resposta, estado])
    guardar("listas.pdf", salvo(d, object_stream_mode=pikepdf.ObjectStreamMode.disable))

    # A mesma página duas vezes no documento.
    bruto = base(1)
    pagina = re.search(rb"/Kids \[ (\d+ 0 R) \]", bruto)[1]
    repetida = bruto.replace(b"/Count 1", b"/Count 2").replace(b"/Kids [ %s ]" % pagina, b"/Kids [ %s %s ]" % (pagina, pagina))
    guardar("pagina-repetida.pdf", salvo_de_novo(repetida))


def salvo_de_novo(bruto):
    """Refaz só o índice, sem o pikepdf separar as páginas repetidas."""
    posicoes = {int(m[1]): m.start() for m in re.finditer(rb"(?m)^(\d+) 0 obj", bruto)}
    corpo = bruto[: bruto.rindex(b"xref\n0")]
    fim = bruto[bruto.rindex(b"trailer"): bruto.rindex(b"startxref")]
    tabela = b"xref\n0 %d\n0000000000 65535 f \n" % (len(posicoes) + 1)
    tabela += b"".join(b"%010d 00000 n \n" % posicoes[n] for n in range(1, len(posicoes) + 1))
    return corpo + tabela + fim + b"startxref\n%d\n%%%%EOF\n" % len(corpo)


def assinaturas():
    chave = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    nome = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Pessoa inventada")])
    de = datetime.datetime(2026, 1, 1)
    certificado = (x509.CertificateBuilder().subject_name(nome).issuer_name(nome).public_key(chave.public_key()).serial_number(1)
                   .not_valid_before(de).not_valid_after(de + datetime.timedelta(days=36500))
                   .add_extension(x509.KeyUsage(True, True, False, False, False, False, False, False, False), critical=True)
                   .sign(chave, hashes.SHA256()))
    pacote = pkcs12.serialize_key_and_certificates(b"teste", chave, certificado, None, serialization.NoEncryption())
    quem = signers.SimpleSigner.load_pkcs12_data(pacote, other_certs=[], passphrase=None)

    tudo = fields.FieldMDPSpec(fields.FieldMDPAction.ALL)

    def assinar(nome, trava=None, **como):
        w = IncrementalPdfFileWriter(io.BytesIO(base(1)))
        fields.append_signature_field(w, fields.SigFieldSpec("Assinatura", box=(250, 20, 380, 60), doc_mdp_update_value=trava, field_mdp_spec=tudo if trava else None))
        meta = signers.PdfSignatureMetadata(field_name="Assinatura", md_algorithm="sha256", **como)
        guardar(nome, signers.sign_pdf(w, meta, signer=quem).getbuffer())

    assinar("assinado.pdf")
    for n, deixa in enumerate([fields.MDPPerm.NO_CHANGES, fields.MDPPerm.FILL_FORMS, fields.MDPPerm.ANNOTATE], 1):
        assinar(f"certificado-{n}.pdf", certify=True, docmdp_permissions=deixa)
    assinar("trancado-ao-assinar.pdf", trava=fields.MDPPerm.NO_CHANGES)


for passo in (montagens, cifras, listas, assinaturas, de_imprimir):
    passo()
