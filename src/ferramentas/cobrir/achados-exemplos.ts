// OS EXEMPLOS DOS ACHADOS, todos inventados: papéis do dia a dia, com cada dado marcado entre chaves. `n` é um nome, `c` um
// CPF, `e` um endereço, `t` um telefone e `m` um e-mail. Foram escritos antes das regras, para a conta de acertos e
// erros (achados.test.ts) ser honesta. Achou um caso em que as regras falham? Acrescente aqui.
//
// Os últimos de cada lista, sem nenhuma chave, só têm o que parece um dado e não é.
export const EXEMPLOS: readonly string[] = [
  `LOCADORA: {n:Helena Duarte Pires}, CPF {c:453.331.478-33}, moradora da {e:Rua Itajaí, 70, Curitiba}.
LOCATÁRIA: {n:Joana Prates}, CPF {c:932.880.407-86}, telefone {t:(41) 90000-1234}, e-mail {m:joana@exemplo.com}.`,

  `Pelo presente contrato, {n:Osvaldo Teles de Barros}, brasileiro, casado, pedreiro, portador do CPF nº
{c:23862551156}, residente na {e:Av. Brasil, 1204, apto 32, Centro, Cascavel/PR, CEP 85801-000}, declara que
recebeu de {n:Iracema Fontoura Lins} a quantia de R$ 1.350,00.`,

  `Eu, {n:Maria das Dores
Queiroz}, autorizo meu filho {n:Tiago Queiroz Leal} a participar do passeio ao zoológico no dia 14 de março.
Em caso de necessidade, ligar para {t:11 98888-0101} ou {t:(11) 3333-0142}.`,

  `Paciente: {n:Dirce Yamamoto}
Idade: 67 anos
Convênio: Vida Plena
Médico: Dr. {n:Rubens Akel}
Retorno em 30 dias. Marcar pelo telefone {t:0800 777 0123}.`,

  `Nome: {n:Wesley Ramos Portela}
CPF: {c:848.733.311-70}
RG: 45.112.908-3
Endereço: {e:Travessa dos Ipês, 15, fundos}
Bairro: Vila Nova
Cidade: Anápolis
Telefone: {t:62 99999-0177}
E-mail: {m:wesley.portela@correio.com.br}`,

  `Prezada {n:Lúcia},
Segue o orçamento da reforma do banheiro. Qualquer dúvida, me chame no WhatsApp {t:(85) 98777-0110}.
Abraços,
{n:Zé Carlos}`,

  `RECIBO
Recebi do Sr. {n:Anselmo Pacheco} a importância de R$ 480,00 (quatrocentos e oitenta reais), referente ao conserto
da máquina de lavar. Belo Horizonte, 3 de junho de 2025.
{n:Edivaldo Moura}
CPF {c:387.981.135-00}`,

  `CERTIDÃO
Certifico que {n:NEUSA APARECIDA CAMARGO}, filha de {n:JOSÉ CAMARGO} e de {n:ANTÔNIA ROCHA CAMARGO}, nasceu em 12/08/1961,
na cidade de Bauru.`,

  `Lista de presença
{n:Ana Beatriz Nunes}
{n:Bruno Salgado}
{n:Caio Henrique Dorta}
{n:Débora Pinheiro}
{n:Elisângela Souza}`,

  `Aluno(a): {n:Sofia Rangel Brito}     Turma: 4º B     Responsável: {n:Patrícia Rangel}
Alergias: amendoim     Contato: {t:(27) 99911-0033}`,

  `O síndico, {n:Gilberto Assunção}, informa que a caixa d'água do Edifício Jardim Europa será lavada na quarta-feira.
Dúvidas com a portaria ou pelo e-mail {m:sindico.jardimeuropa@
condominio.net.br}.`,

  `Currículo
{n:Larissa Monteiro Falcão}
{e:Rua Tupi, 88, Setor Bueno, Goiânia - GO}
{t:+55 62 98123-0099} | {m:larissa_falcao@exemplo.org}
Experiência: vendedora na Loja Primavera, de 2019 a 2023.`,

  `Entregar para {n:Kátia Regina}, na {e:Rua 15 de Novembro, nº 340}, portão azul. Se não houver ninguém, deixar com a
vizinha, dona {n:Zulmira}.`,

  `PROCURAÇÃO
OUTORGANTE: {n:Heitor Valadares}, brasileiro, divorciado, inscrito no CPF sob o nº {c:119.718.
147-41}, com endereço na {e:Praça da Matriz, 7, Ouro Preto}.
OUTORGADA: {n:Cecília Bittencourt Reis}, advogada.`,

  `Os herdeiros {n:Marcos Vinícius Prado}, {n:Renata Prado} e {n:Otávio Prado} concordam com a venda do terreno.`,

  `Transferência feita com sucesso
Valor: R$ 200,00
Para: {n:Severino Batista da Silva}
CPF: ***.806.998-**
Chave Pix: {t:81 99876-0055}
Data: 02/02/2026 às 14:32`,

  `A consulta de {n:Yasmin} ficou para o dia 20. A mãe dela, {n:Fabiana Couto}, vai levar os exames.`,

  `Carta de recomendação
Conheço {n:Rosângela Teixeira Dias} há dez anos. {n:Rosângela} trabalhou em minha casa como cuidadora, sempre com muito
carinho. Podem me procurar no {t:3222-0187}.
{n:Olga Weber}`,

  `Vende-se bicicleta aro 29. Tratar com {n:Jonas} pelo {t:47 9 9654-0021}, em horário comercial.`,

  `Comprador: {n:Ximena Ortiz Paredes}, {c:339762600 53}. Vendedor: {n:Igor Bastos}, {c:070.561.489-13}.
Veículo: Gol 1.0, placa ABC1D23, Renavam 00123456789.`,

  `Obrigada pela visita! Nosso endereço é {e:Alameda das Acácias, 455, sala 12}. Fale com a gente: {m:contato@atelielua.com.br}
ou {t:(31) 3555-0170}.`,

  `Testemunhas:
1. {n:Paulo Sérgio Antunes}, CPF {c:707.124.810-95}
2. {n:Mirian Lobato}, CPF {c:75690072044}`,

  `Declaro, para os devidos fins, que a Sra. {n:Creusa Nogueira}, residente e domiciliada à {e:Rod. BR-101, km 32, Zona
Rural}, comparece semanalmente a esta unidade de saúde.`,

  `Reunião de pais
Presentes: {n:Aline}, {n:Roberto Kenji}, {n:Simone Farias} e a professora {n:Tereza}.
Próximo encontro: 9 de maio, às 19h, na biblioteca.`,

  `Dados para nota
{n:Nair Zanella}
{c:031.716.712-04}
{e:Estrada do Lami, 6200, Porto Alegre, RS}
{m:nair.zanella@provedor.com}`,

  `Meu nome é {n:Valdemar Ruas}, tenho 72 anos e moro na {e:rua Sete de Setembro 19}, perto da padaria. Meu telefone é
{t:51999120044}.`,

  `Autorizo a retirada dos documentos por {n:Eduarda Seixas Cordeiro}, CPF {c:343.122.200-50}.`,

  `Hóspede: {n:Hiroshi Tanaka}
Entrada: 10/01/2026   Saída: 14/01/2026
Quarto 204, vista para o mar
Contato de emergência: {n:Naomi Tanaka}, {t:+81 3 5555 0142}`,

  `Convite
{n:Beatriz} e {n:Fernando} convidam para o seu casamento, no dia 21 de setembro, às 17 horas, no Sítio Recanto Verde,
{e:Estrada Velha de Itu, 1500}. Confirme com {n:Dalva}: {t:(11) 97777-0166}.`,

  `Ficha de inscrição nº 0457
Nome completo: {n:Emanuel do Carmo Vilela}    Nascimento: 23/11/1998
Nome da mãe: {n:Sueli do Carmo}    Nome do pai: não informado
Endereço: {e:Quadra 12, Conjunto C, Casa 8, Ceilândia, Brasília - DF}`,

  `Diretoria: {n:Agnaldo Peres} (presidente), {n:Marlene Vidigal} (tesoureira) e {n:Breno Sá} (secretário).`,

  `O técnico {n:Cleiton} esteve no local e trocou a resistência do chuveiro. Assinado: {n:Noemi Duarte}.`,

  `Remetente: {n:Adelaide Brum}, {e:Av. Getúlio Vargas, 900, Caxias do Sul - RS, 95010-000}
Destinatário: {n:Rafael Kuhn}, {e:Rua Augusta, 77, São Paulo - SP, 01305-000}`,

  `A nadadora {n:Priscila Amorim} venceu a prova dos 200 metros. O técnico dela, {n:Norberto Lage}, chorou.`,

  `Professor {n:Ademir}, a turma do 7º ano agradece. Com carinho, {n:Lívia}, {n:Pedro Henrique} e {n:Gustavo}.`,

  `Inquilino: {n:Jean-Luc Moreau}. Fiador: {n:Antônio d'Ávila}. Imobiliária Casa Boa, CNPJ 12.345.678/0001-95.`,

  `Contato do conselho tutelar: {t:(21) 2555-0100} ramal 24. Falar com {n:Ivone} ou {n:Sandro}.`,

  `Quem encontrar o cachorro Bidu, favor avisar {n:Marilda}, no {t:(19) 98111.0012}, ou em {e:R. das Hortênsias, 31}.`,

  // Daqui em diante, nada é dado de ninguém.
  `Horta em vasos
Regue de manhã cedo, antes do sol forte. Manjericão, Hortelã e Salsa gostam de meia sombra. No Rio Grande do Sul, plante o
Alecrim em setembro. Volume 3, páginas 120-145, edição 2019-2020.`,

  `MANUAL DE INSTRUÇÕES
Máquina de Lavar Modelo LX 2000. Tensão 127/220 V. Número de série 4533314783. Lote 88812-0031. Ligue na tomada de três
pinos. Assistência Técnica Autorizada em todo o Brasil.`,

  `Lei nº 8.245, de 18 de outubro de 1991. O Código Civil e a Constituição Federal garantem o direito de moradia. O Supremo
Tribunal Federal decidiu, no Recurso Especial 1.234.567, que a cláusula é nula.`,

  `Receita de Bolo de Cenoura
Bata 3 cenouras, 4 ovos e 1 xícara de óleo. Asse a 180 graus por 40 minutos. Rende 12 porções. Cobertura de Chocolate:
leve ao fogo 5 colheres de açúcar.`,

  `Relatório de vendas
Janeiro 1.250 1.310 1.480 2.005
Fevereiro 1.120 1.090 1.300 1.950
Total 2.370 2.400 2.780 3.955
Conta 0012345-6, Agência 3321, Banco do Brasil. Nota fiscal 000.123.456, série 1. Código de barras 7891234567895.`,

  `Viagem ao Nordeste
Visitamos a Praia do Futuro, em Fortaleza, e a Igreja de São Francisco. A Chapada Diamantina fica a 400 km de Salvador.
O voo 3412 sai às 10:45 do Portão 12.`,

  `Escola Estadual Monteiro Lobato. Aula de Português: leitura de Dom Casmurro. Prova de Matemática no dia 12/04/2026, das
8h às 9h30, na Sala 14. Trazer lápis, borracha e o Livro Didático.`,

  `Termos de Uso. Ao clicar em Aceitar, você concorda com a Política de Privacidade. Versão 4.12.0, de 10-10-2025. Protocolo
2025.0412.778812-90. Acesse www.exemplo.com.br/ajuda e siga @exemplo.oficial.`,
];

/** Escritos depois de acertar as regras com os de cima, para acertá-las outra vez. */
export const SEGUNDOS: readonly string[] = [
  `BOLETIM DE OCORRÊNCIA
Comunicante: {n:LAUDELINO FERRAZ JÚNIOR}
Endereço: {e:RUA DOS TAMOIOS, 1021, BLOCO C, APTO 301}
Fone: {t:(71) 98812-0044}
Relata o comunicante que seu vizinho {n:Aristides Cunha} teria danificado o muro na noite de 11/11/2025.`,

  `Olá {n:Marcelo}, tudo bem? Passando pra lembrar do almoço na casa da {n:Tininha} no domingo. Ela mora na {e:rua das Camélias,
212}, aquela casa amarela. Leva a sobremesa! Beijo, {n:Drica}`,

  `CONTRATO DE PRESTAÇÃO DE SERVIÇOS
CONTRATANTE: Mercearia Bom Preço Ltda., CNPJ 11.222.333/0001-81, representada por {n:Ataíde Nóbrega}, CPF {c:868.864.684-80}.
CONTRATADA: {n:Jucélia Paz}, CPF {c:14122503906}, residente na {e:Rua Projetada B, s/n, Distrito Industrial, Betim - MG}.`,

  `Funcionário          Telefone            Admissão
{n:Everton Lacerda}      {t:(48) 98833-0011}     01/02/2020
{n:Ingrid Schultz}       {t:(48) 98833-0012}     15/07/2021
{n:Tainá Guedes}         {t:(48) 98833-0013}     03/03/2023`,

  `Exma. Sra. Diretora {n:Hermínia Castelo},
Venho por meio desta solicitar a transferência de meu filho, {n:Kauã Lisboa Mendonça}, para o turno da manhã.
Atenciosamente,
{n:Rute Lisboa}
{m:rute.lisboa@escolas.org.br}`,

  `Laudo do exame
Paciente: {n:Onofre Siqueira}, 58 anos. Solicitante: Dra. {n:Yeda Marcondes}, CRM 45221. Conclusão: sem alterações.
Resultado disponível em 5 dias. Central de atendimento: {t:4003-0190}.`,

  `Achei a carteira do senhor {n:Tibúrcio Galvão} no ônibus 875A. Tem a identidade e o CPF {c:989.908.091-85}. Podem ligar para
{t:91 8877-0065}.`,

  `Entrega: {e:SQN 410, Bloco F, apto 204, Asa Norte, Brasília}. Recebedora: {n:Jordana Mello}. Tocar o interfone.`,

  `Banda larga: instalação na {e:Av Dom Pedro II 1450}, falar com o zelador, seu {n:Benê}. Contato {t:16 3411-0093}.`,

  `ATA DA ASSEMBLEIA
Aos dez dias do mês de abril, reuniram-se os moradores. A presidente, {n:Vilma Toledo}, abriu os trabalhos. {n:Toledo} propôs
a troca do portão. {n:Áureo Pimentel} votou contra. {n:Isaura Pimentel} e {n:Wanderson Luz} se abstiveram.`,

  `Morada: {e:Rua do Alecrim, 14, 2.º esq., Lisboa}. Contacto: {t:+351 910 000 123}. {m:t.vasconcelos@correio.pt}`,

  `Inventário dos bens deixados por {n:Leopoldina Arruda Sampaio}, falecida em 2 de maio de 2024, que deixou os filhos {n:Genésio},
{n:Hortênsia} e {n:Baltazar}.`,

  `Meu CPF é {c:242 508 996 91} e o da minha esposa é {c:141.579.007/82}.`,

  `Obs.: chave reserva com Dona {n:Filó}, no 101. Encanador: {n:Neco}, {t:99123-0456}. Síndica: {n:Cris Andrade}, {t:(13)99700-0208}.`,

  `Autor da ação: {n:Raimundo Nonato Alencar}. Ré: Construtora Horizonte S.A. Juiz: Dr. {n:Evaristo Quintela}. Vara Cível de
Sobral.`,

  `Agradecemos a {n:Miguel Ângelo Terra} e a {n:Dandara Oliveira} pela doação de 20 cestas.`,

  `{n:Ana Paula} levou o cachorro ao veterinário. Seu {n:Joaquim} ficou com as crianças. Mãe {n:Jacira} fez o bolo.`,

  `Para agendar: {m:agenda+visitas@casadapraia.tur.br} ou {t:(84) 3201 0077}. Check-in às 14h. {e:Praia de Ponta Negra, Av. Erivan
França, 60, Natal}.`,

  `CERTIFICADO
Conferimos a {n:Ludmila Sforza} o certificado de conclusão do curso de Panificação, com 40 horas.`,

  `Tutora: {n:Quitéria Bessa}   Animal: Pipoca   Raça: SRD   Vacina: V10, lote 2231-A   {t:(65) 99602.0149}`,

  `O imóvel da {e:Rua Coronel Bento Pires, 310 - Jardim Aurora - Limeira} pertence a {n:Durvalino Pires Neto} e sua mulher,
{n:Eulina Pires}.`,

  `Requerimento de {n:SEBASTIÃO DE OLIVEIRA CRUZ}, RG 12.345.678-X, CPF {c:276.816.010-58}, à Prefeitura Municipal de Ipatinga.`,

  `Lembrete: consulta com {n:Tatiana Bueno} na {e:Rua Voluntários da Pátria, 45 / 803}, quinta, 15h. Levar os exames.`,

  // Daqui em diante, nada é dado de ninguém.
  `Guia de Viagem: Minas Gerais
De Belo Horizonte a Ouro Preto são 100 km pela serra. Visite Mariana, Tiradentes e São João del Rei. A Casa dos Contos abre de
terça a domingo.`,

  `Manual do Fogão
Potência 2100 W. Código 789-4512-0033. Peças: Botão A, Botão B, Grade Central. Garantia de 12 meses. Certificado INMETRO
004521/2023.`,

  `Tabela de preços 2025/2026
Arroz 5 kg 27,90 28,50
Feijão 1 kg 8,90 9,20
Óleo 900 ml 7,45 7,60
Pedido mínimo 3000-4000 unidades. Referência 2345-6789-01.`,

  `O Conselho Nacional de Saúde publicou a Resolução 466, de 12 de dezembro de 2012. O Ministério da Educação e a Agência Nacional
de Vigilância Sanitária acompanham a norma.`,

  `Capítulo 3
O Barão desceu a Rua com a bengala na mão. Era Domingo de Páscoa. A Primavera chegou cedo ao Vale do Paraíba, e as Flores do
Campo cobriam tudo.`,

  `Tamanho da imagem: 1920 1080. Resolução 300 dpi. Arquivo 20251104-0032.pdf, 4.512.330 bytes. Hash 98765432100.`,

  `Seguro Residencial Tranquilo. Apólice 0045.1234.5678. Vigência de 01/01/2026 a 01/01/2027. Cobertura de Incêndio, Roubo e Danos
Elétricos. SAC em www.exemplo.com.`,
];

/** Escritos por último, com as regras já prontas: a conta deles diz como elas se saem com papéis que nunca viram. */
export const NUNCA_VISTOS: readonly string[] = [
  `ORDEM DE SERVIÇO Nº 3381
Cliente: {n:Fátima Regis}     Tel.: {t:(54) 3322-0118}
Aparelho: Geladeira Duplex     Defeito: não gela
Local: {e:Rua Pinheiro Machado, 2210, bairro Panazzolo, Caxias do Sul}
Técnico responsável: {n:Ederaldo Fochesatto}`,

  `Mãe, a {n:Bia} já chegou. O {n:Tavinho} vai buscar o bolo na {e:Avenida Beira-Rio, 77}. Se precisar, ligue: {t:98444-0077}.`,

  `DECLARAÇÃO DE UNIÃO ESTÁVEL
Nós, {n:Wladimir Pestana}, CPF {c:62049428162}, e {n:Giselda Trajano}, CPF {c:108.681.273-53}, declaramos viver juntos
desde 2011 na {e:Rua Ipiranga, nº 9, casa 2, Olinda/PE}.`,

  `Vaga de emprego: auxiliar de cozinha. Enviar currículo para {m:rh@sabordaserra.com.br}, aos cuidados de {n:Cleonir}.`,

  `Ata de reunião. Compareceram {n:Alzemiro Kist}, {n:Dulcineia Prass}, {n:Fernando Ohara} e {n:Yohana Brás}. A próxima será em julho.`,

  `Encomenda para Sra. {n:Philomena Ruschel}
{e:Linha São Roque, km 4, interior, Venâncio Aires - RS}
{t:51 9 9811-0070}`,

  `Meu avô, {n:Eurípedes Tavares}, nasceu em Sergipe. {n:Eurípedes} era alfaiate e casou com {n:Santa Tavares} em 1952.`,

  `Autorização de viagem de menor
Autorizo {n:Enzo Gabriel Pádua}, meu filho, a viajar com a avó, {n:Terezinha Pádua}, CPF {c:895.573.379-82}.
Assinado: {n:Moacyr Pádua}`,

  `Dentista: Dra. {n:Suellen Abdalla}. Rua fechada na terça; estacione na {e:Travessa Quintino Bocaiúva, 18}. {t:(91) 3222.0055}`,

  `Agradeço ao {n:João Batista} e à {n:Neide} da portaria, sempre gentis.
{n:Rosa Emília}, apto 71`,

  `Pagamento recebido de {n:Kellen Cristine Vogt}, {m:kellen.vogt
@mensagem.com}, no valor de R$ 90,00. {c:696.836.
139-69}.`,

  `Paciente {n:Ubaldo Rios}, leito 12. Acompanhante: {n:Nélida}. Alta prevista para sexta. Dúvidas: ramal 2231.`,

  // Daqui em diante, nada é dado de ninguém.
  `Museu do Ipiranga reabre no Dia da Independência. A Orquestra Sinfônica toca Villa-Lobos na Sala Principal às 20h.`,

  `Pedido 5512-0098. Tênis Corrida Preto, tamanho 41. Frete Grátis para a Região Sudeste. Entrega entre 10 e 14 de janeiro.`,

  `Curso de Violão para Iniciantes. Módulo 1: Acordes Maiores. Módulo 2: Ritmos do Brasil. Carga Horária: 30 horas.`,

  `O Rio São Francisco nasce na Serra da Canastra. Passa por Pirapora, Bom Jesus da Lapa e Paulo Afonso antes de chegar ao Mar.`,
];
