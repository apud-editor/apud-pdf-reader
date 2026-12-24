"""Faz os PDFs pequenos dos testes da oficina: os jeitos diferentes de um arquivo ser montado, cifrado e assinado.
Tudo inventado. Os PDFs prontos ficam guardados em `pdfs/`; só rode de novo para mudar algum.

Uso: python3 src-tauri/caixas/oficina/tests/fazer.py [montagens cifras listas assinaturas de_imprimir inteiros]
(precisa de reportlab, pikepdf, pyhanko e cryptography; sem dizer quais, faz todos)
"""
import datetime
import io
import os
import re
import sys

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


def inteiros():
    """Dois PDFs com tudo o que um PDF pode ter além do desenho, e com os mesmos nomes para coisas diferentes: quem monta
    um PDF novo não pode perder nada nem confundir um com o outro."""
    um_inteiro("inteiro.pdf", "Caderno da horta", "Titulo", Name.H1, "Helvetica", b"SEGREDO-DA-FOLHA-CINCO-DA-HORTA", "pt-BR")
    um_inteiro("outro-inteiro.pdf", "Caderno do pomar", "Titulo", Name.H2, "Courier", b"SEGREDO-DA-FOLHA-CINCO-DO-POMAR", "en-US")


def um_inteiro(arquivo, titulo, papel, vale, letra_dos_campos, segredo, lingua):
    d = pikepdf.new()
    ind = d.make_indirect
    texto = lambda t: String(t)
    letra = ind(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica, Encoding=Name.WinAnsiEncoding))
    imagem = lambda bytes: d.make_stream(bytes.ljust(1200, b"\x80"), Type=Name.XObject, Subtype=Name.Image, Width=20, Height=20, ColorSpace=Name.DeviceRGB, BitsPerComponent=8)
    acesa, apagada = (ind(Dictionary(Type=Name.OCG, Name=texto(n))) for n in ("Mapa", "Rascunho"))
    # Um desenho dentro do desenho, sem a sua própria lista: usa a da página.
    moldura = d.make_stream(b"/ImDaFicha Do", Type=Name.XObject, Subtype=Name.Form, BBox=[0, 0, 1, 1])
    # A lista de todas as páginas é uma só, como muitos programas fazem.
    recursos = ind(Dictionary(
        Font=Dictionary(F1=letra),
        XObject=Dictionary(ImDaCapa=imagem(b"\x20" * 1200), ImDaCinco=imagem(segredo), ImDaFicha=imagem(b"\xc0" * 1200), Moldura=moldura),
        Properties=Dictionary(MC0=acesa, MC1=apagada),
    ))
    def pagina(i):
        partes = [
            b"/Titulo <</MCID 0>> BDC BT /F1 18 Tf 40 340 Td (%s, folha %d) Tj ET EMC" % (titulo.encode(), i + 1),
            b"/P <</MCID 1>> BDC BT /F1 11 Tf 40 310 Td (Terra, adubo e tres vasos de barro.) Tj ET EMC",
        ]
        if i == 0:
            partes.append(b"q 40 0 0 40 300 330 cm /ImDaCapa Do Q /OC /MC0 BDC 0.8 g 40 60 60 30 re f EMC /OC /MC1 BDC 1 0 0 rg 120 60 60 30 re f EMC")
        if i == 2:
            partes.append(b"/Span <</MCID 2>> BDC BT /F1 11 Tf 40 250 Td (Planta) Tj ET EMC /Span <</MCID 3>> BDC BT /F1 11 Tf 40 230 Td (Alecrim) Tj ET EMC")
        if i == 3:
            partes.append(b"/Figure <</MCID 2>> BDC q 60 0 0 60 40 200 cm /Moldura Do Q EMC")
        if i == 4:
            partes.append(b"q 60 0 0 60 40 200 cm /ImDaCinco Do Q")
        if i == 5:
            partes.append(b"q 0.5 0 0 0.5 0 0 cm")  # que ninguém devolve
        return ind(Dictionary(Type=Name.Page, StructParents=i, Contents=d.make_stream(b"\n".join(partes)), Annots=Array()))

    paginas = [pagina(i) for i in range(6)]
    raiz = ind(Dictionary(Type=Name.Pages, Count=6, Kids=Array(paginas), Resources=recursos, MediaBox=[0, 0, 400, 380]))
    for i, p in enumerate(paginas):
        p.Parent = raiz
    paginas[1].Rotate = 90
    paginas[2].MediaBox = Array([0, 0, 500, 400])
    paginas[2].CropBox = Array([20, 20, 480, 390])
    r = d.Root
    r.Pages = raiz
    r.Lang = texto(lingua)
    r.ViewerPreferences = Dictionary(DisplayDocTitle=True)
    r.PageMode = Name.UseOutlines
    d.docinfo["/Title"] = titulo
    with d.open_metadata(set_pikepdf_as_editor=False, update_docinfo=False) as xmp:
        xmp["dc:title"] = titulo

    # Destinos com nome, dos dois jeitos, e links de todos os jeitos.
    ate = lambda i, *resto: Array([paginas[i], *(resto or (Name.XYZ, 0, 300, 0))])
    r.Names = Dictionary(
        Dests=Dictionary(Names=Array([texto("cap2"), ate(3), texto("fim"), Dictionary(D=ate(5, Name.Fit))])),
        EmbeddedFiles=Dictionary(Names=Array([texto("lista.txt"), ind(Dictionary(Type=Name.Filespec, F=texto("lista.txt"), EF=Dictionary(F=d.make_stream(titulo.encode(), Type=Name.EmbeddedFile))))])),
        JavaScript=Dictionary(Names=Array([texto("contas"), Dictionary(S=Name.JavaScript, JS=texto("var x = 1;"))])),
    )
    r.Dests = Dictionary(velho=ate(1))
    ir = lambda destino: Dictionary(S=Name.GoTo, D=destino)
    links = [dict(Dest=ate(2)), dict(A=ir(texto("cap2"))), dict(A=ir(ate(5))), dict(Dest=Name.velho), dict(A=Dictionary(S=Name.URI, URI=texto("https://exemplo.com.br/horta")))]
    links = [ind(Dictionary(Type=Name.Annot, Subtype=Name.Link, Rect=[40, 280 - 20 * i, 200, 296 - 20 * i], Border=[0, 0, 0], **l)) for i, l in enumerate(links)]
    paginas[0].Annots.extend(links)

    # Sumário: um capítulo aberto, um fechado, um link e um grupo que não leva a lugar nenhum.
    def itens(mae, lista):
        nos = [ind(Dictionary(Title=texto(t), Parent=mae, **mais)) for t, mais, _, _ in lista]
        for a, b in zip(nos, nos[1:]):
            a.Next, b.Prev = b, a
        quantos = len(nos)
        for no, (_, _, filhos, aberto) in zip(nos, lista):
            if filhos:
                dentro = itens(no, filhos)
                no.Count = dentro if aberto else -dentro
                quantos += dentro if aberto else 0
        mae.First, mae.Last = nos[0], nos[-1]
        return quantos
    r.Outlines = ind(Dictionary(Type=Name.Outlines))
    r.Outlines.Count = itens(r.Outlines, [
        ("Capítulo um", dict(Dest=ate(0)), [("Parte A", dict(A=ir(ate(1))), [("Detalhe", dict(Dest=ate(2)), [], False)], True)], True),
        ("Capítulo dois", dict(Dest=texto("cap2")), [("Parte B", dict(Dest=ate(4), C=[1, 0, 0], F=2), [], False)], False),
        ("Na internet", dict(A=Dictionary(S=Name.URI, URI=texto("https://exemplo.com.br/"))), [], False),
        ("Anexos", dict(), [("Fim", dict(Dest=texto("fim")), [], False)], False),
    ])
    r.PageLabels = Dictionary(Nums=Array([0, Dictionary(S=Name.r), 2, Dictionary(S=Name.D), 5, Dictionary(S=Name.D, P=texto("A-"), St=7)]))
    r.OCProperties = Dictionary(OCGs=Array([acesa, apagada]), D=Dictionary(Order=Array([acesa, apagada]), OFF=Array([apagada])))

    # Formulário: um campo em duas páginas, uma família de campos, uma escolha e uma conta.
    letras = Dictionary(Helv=ind(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name("/" + letra_dos_campos), Encoding=Name.WinAnsiEncoding)))
    desenho = lambda t: d.make_stream(b"/Tx BMC q 0.9 g 0 0 120 20 re f BT 0 g /Helv 11 Tf 2 6 Td (%s) Tj ET Q EMC" % t.encode("latin-1"), Type=Name.XObject, Subtype=Name.Form, BBox=[0, 0, 120, 20], Resources=Dictionary(Font=letras))
    def quadro(i, x, y, t, **mais):
        w = ind(Dictionary(Type=Name.Annot, Subtype=Name.Widget, Rect=[x, y, x + 120, y + 20], F=4, P=paginas[i], AP=Dictionary(N=desenho(t)), **mais))
        paginas[i].Annots.append(w)
        return w
    nome = ind(Dictionary(FT=Name.Tx, T=texto("nome"), V=texto("Jo Horta"), DA=texto("/Helv 11 Tf 0 g")))
    nome.Kids = Array([quadro(0, 220, 100, "Jo Horta", Parent=nome), quadro(3, 220, 100, "Jo Horta", Parent=nome)])
    pessoa = ind(Dictionary(T=texto("pessoa")))
    pessoa.Kids = Array([quadro(1, 220, 100, "41", Parent=pessoa, FT=Name.Tx, T=texto("idade"), V=texto("41")), quadro(4, 220, 100, "Lages", Parent=pessoa, FT=Name.Tx, T=texto("cidade"), V=texto("Lages"))])
    conta = Dictionary(C=Dictionary(S=Name.JavaScript, JS=texto('AFSimple_Calculate("SUM", ["nome", "pessoa.idade"]);')))
    total = quadro(0, 220, 60, "41", FT=Name.Tx, T=texto("total"), V=texto("41"), AA=conta, DA=texto("/Helv 11 Tf 0 g"))
    limpar = quadro(0, 220, 20, "Limpar", FT=Name.Btn, Ff=65536, T=texto("limpar"), A=Dictionary(S=Name.ResetForm, Fields=Array([texto("nome"), texto("pessoa.idade")])))
    sem_quadro = ind(Dictionary(FT=Name.Tx, T=texto("sem quadro"), V=texto("so no arquivo")))
    r.AcroForm = Dictionary(Fields=Array([nome, pessoa, total, limpar, sem_quadro]), DR=Dictionary(Font=letras), DA=texto("/Helv 0 Tf 0 g"), CO=Array([total]))

    # A estrutura: um parágrafo que passa de uma página para a outra, uma tabela com título, uma figura e um link.
    arvore = ind(Dictionary(Type=Name.StructTreeRoot))
    no = lambda s, mae, **mais: ind(Dictionary(Type=Name.StructElem, S=Name("/" + s), P=mae, **mais))
    documento = no("Document", arvore)
    ramos, das_paginas = [], [[None] * 4 for _ in paginas]
    for i, p in enumerate(paginas):
        t = no(papel, documento, Pg=p, K=0)
        das_paginas[i][0] = t
        ramos.append(t)
        if i == 1:
            continue  # o parágrafo desta folha é o fim do da folha anterior
        par = no("P", documento, Pg=p, K=1)
        das_paginas[i][1] = par
        if i == 0:
            par.K = Array([1, Dictionary(Type=Name.MCR, Pg=paginas[1], MCID=1)])
            par.ActualText = texto("Terra, adubo e tres vasos de barro, duas vezes")
            das_paginas[1][1] = par
        ramos.append(par)
        if i == 0:
            elo = no("Link", documento, Pg=p, K=Dictionary(Type=Name.OBJR, Pg=p, Obj=links[0]))
            links[0].StructParent = 6
            ramos.append(elo)
        if i == 2:
            tabela = no("Table", documento)
            linhas = [no("TR", tabela), no("TR", tabela)]
            th = no("TH", linhas[0], Pg=p, K=2, ID=texto("planta"), C=Name.Cabeca)
            td = no("TD", linhas[1], Pg=p, K=3, A=Dictionary(O=Name.Table, Headers=Array([texto("planta")])))
            linhas[0].K, linhas[1].K = th, Array([td, no("TD", linhas[1])])
            tabela.K = Array(linhas)
            das_paginas[i][2:4] = [th, td]
            ramos.append(tabela)
        if i == 3:
            figura = no("Figure", documento, Pg=p, K=2, Alt=texto("Um quadrado cinza"))
            das_paginas[i][2] = figura
            ramos.append(figura)
    documento.K = Array(ramos)
    arvore.K = documento
    nums = [x for i, v in enumerate(das_paginas) for x in (i, Array(v))] + [6, elo]
    arvore.ParentTree = ind(Dictionary(Nums=Array(nums)))
    arvore.ParentTreeNextKey = 7
    arvore.RoleMap = Dictionary({"/" + papel: vale})
    arvore.ClassMap = Dictionary(Cabeca=Dictionary(O=Name.Table, Scope=Name.Column if vale == Name.H1 else Name.Row))
    arvore.IDTree = Dictionary(Names=Array([texto("planta"), th]))
    r.StructTreeRoot = arvore
    r.MarkInfo = Dictionary(Marked=True)
    guardar(arquivo, salvo(d, compress_streams=False, object_stream_mode=pikepdf.ObjectStreamMode.disable))


TODOS = (montagens, cifras, listas, assinaturas, de_imprimir, inteiros)
for passo in TODOS:
    if len(sys.argv) < 2 or passo.__name__ in sys.argv[1:]:
        passo()
