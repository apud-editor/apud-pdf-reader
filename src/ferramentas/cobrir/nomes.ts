// O QUE AJUDA A RECONHECER UM NOME DE GENTE. As listas são curtas de propósito: o resto se percebe pelo que está em volta
// ("Sra.", "Paciente:", ", brasileiro"). Tudo sem acento nem maiúscula.
const lista = (texto: string) => new Set(texto.trim().split(/\s+/));

/** Os primeiros nomes mais comuns no Brasil, e alguns de fora. */
export const NOMES = lista(`
abel abelardo abigail abraao acacio adalberto adalgisa adao adauto adelaide adelia adelina adelino adelmo ademar ademir
adenilson aderbal adilson adolfo adriana adriano adriele afonso agata agenor agnaldo agnes agostinho aguinaldo aida
airton alana alberto albertina alceu alcides alcione alda aldair aldenir aldo alessandra alessandro alex alexandra alexandre
alexia alfredo alice alicia aline alisson allan almir aloisio altair aluisio alvaro alvina alzira amabile amadeu amalia
amanda amarildo amaro amauri amelia americo amilton ana anderson andre andrea andreia andressa andrew angela angelica
angelina angelo anita anna anselmo antonella antonia antonieta antonio aparecida aparecido araci ariadne ariana ariane ariel
arlete arlindo armando armindo arnaldo arthur artur ary augusta augusto aurelio aurora ayla barbara bartolomeu beatriz
belmiro benedita benedito benicio benjamin bento berenice bernadete bernardo bernardino betania bianca brenda breno bruna
bruno caio camila camilla camilo candida candido carina carla carlito carlos carmela carmelita carmem carmen carol carolina
caroline cassia cassiano cassio catarina catia cauan caua cecilia celestino celia celina celio celso cesar charles christian
christiane cibele cicera cicero cida cinthia cintia ciro clara clarice clarissa claudemir claudete claudia claudio
claudionor claudineia clayton cleber cleide cleiton clelia clemente clementina cleonice cleusa cleuza clodoaldo clovis conceicao
constancia cora cosme creusa cristian cristiana cristiane cristiano cristina cristine cristovao custodio dagmar daiana daiane daisy
dalila dalva damiana damiao daniel daniela daniele danielle danilo dario darlene davi david davina debora deise deivid delfina
delia delma demetrio denis denise dennis deolinda derci deusdete diana diego dilma dilson dimas dina dinah diogo dionisio
dirce dirceu diva djalma djanira domingas domingos donato donizete dora doralice doris dorival douglas dulce durval durvalina
eber edelson eder edgar edilson edileusa edinaldo edite edith edivaldo edmar edmilson edmundo edna ednaldo ednei edson
eduarda eduardo edvaldo edvan edward efigenia elaine elba elcio eleni elenice eleonora eli elia eliana eliane elias eliete
eliezer elis elisa elisabete elisabeth elisangela eliseu elizabete elizabeth elizete eloa eloi eloisa elsa elson elton elvira
elza emanuel emanuela emanuelly emerson emilia emiliana emiliano emilio emilly emma enrico enzo erasmo eric erica erick
erico erika ermelinda ernestina ernesto esmeralda ester estela esther etelvina euclides eugenia eugenio eulalia eunice
euridice eustaquio eva evaldo evandro evangelina evelin eveline evelyn everaldo everton ezequiel fabia fabiana fabiane
fabiano fabio fabiola fabricio fatima fausto felicia felicidade felipe felix fernanda fernando filipa filipe filomena
flavia flaviana flaviano flavio flora florencio florinda francesca francine francisca francisco franciele frederico gabriel
gabriela gabriele gabrielle gael gean geovana geovane geraldo geralda gerson gertrudes gessica getulio giane gilberto gilda
gildo gilmar gilson gilvan giovana giovani giovanna giovanni gisele giselle gislaine glaucia glauco gleice gleison graca
graciela graziela gregorio greice guilherme guilhermina guiomar gustavo hamilton haroldo heitor helen helena heleno helio
heloisa henrique henry herbert hercules hermes herminia hilda hilton horacio hortencia hugo humberto iara icaro ieda igor
ilda ilma ilza inacio ines ingrid iolanda iracema iraci irene irineu iris irma isa isaac isabel isabela isabella isabelle
isadora isaias isaque ismael isolda israel italo itamar ivan ivana ivanete ivania ivanilda ivete ivo ivone ivonete izabel
izabela jacinta jacinto jackson jaco jacqueline jade jailson jaime jair jairo jamile jan janaina jandira jane janete janice
jaqueline jason jean jeferson jefferson jennifer jenifer jeremias jeronimo jessica jesuino joana joanna joao joaquim joaquina
joel joelma john johnny jonas jonatas jonathan jorge jorgina josafa jose josefa josefina josiane josias josue josivaldo
juan jucara jucelino judite julia juliana juliane juliano julieta julio jurandir jurema juscelino jussara justina justino
juvenal kaio kaique karen karin karina karine karla katia kauan kaua kelly kelvin kenji kevin kleber laercio laerte
laila lais lara larissa laura lauro lavinia lazaro lea leandra leandro leda leia leila lenice lenita leo leocadia leon
leonardo leonel leonice leonidas leonor leonora leopoldo leticia levi lia liana lidia ligia lilia lilian liliana liliane
lina lineu lisandra livia lorena lorenzo louise lourdes lourenco lourival luan luana lucas lucelia lucia luciana luciane
luciano lucilene lucio lucy ludmila luis luisa luiz luiza luka luna luzia luzinete lygia madalena magali magda magno maiara
maicon maisa malvina manoel manoela manuel manuela mara marcela marcele marcelino marcelo marcia marcilio marcio marco
marcos margareth margarete margarida maria mariana mariane mariangela marilda marilena marilene marileide marilia
marilu marilucia marina marinalva marinete mario marisa maristela marlene marli marlon marta martha martim martin martina
mary mateus matheus matias matilde maura mauricio mauro max maximiliano maxwell mayara mayra melina melissa mercedes
micaela michael michel michele michelle miguel milena milton miranda mirela miriam mirian mirna mirtes moacir moises
monica monique morgana murilo nadia nadir nadja naiara nair nancy naomi natal natalia natalie natalina natanael nathalia
nayara neide nelci neli nelma nelson nereu neto neusa neuza newton neyde nicolas nicole nicolau nildo nilo nilson nilton
nilza nina nivaldo noe noel noeli noemi nora norberto norma nubia octavio odair odete odilon odila olavo olga olimpia
olinda olivia orlando oscar osmar osni osvaldo oswaldo otacilio otavio otto ozeias pablo palmira paloma pamela patricia
patrick paula paulina paulino paulo pedro penelope perla peter pietra pietro plinio poliana priscila priscilla quiteria rafael rafaela
raimunda raimundo ramiro ramon raquel raul rayane rebeca reginaldo regiane regina reinaldo rejane renan renata renato ricardo
richard rita rivaldo robert roberta roberto robson rodolfo rodrigo roger rogeria rogerio romario romeu romildo romulo ronaldo
ronan roney roque rosa rosalia rosalina rosana rosane rosangela rosario rosaura roseane roseli rosemary rosemeire rosiane rosilda
rosilene rosimeire rosinha rubem rubens rute ruth ruy sabrina salete salomao samanta samara samir samuel sandra sandro
sara sarah saulo sebastiana sebastiao selma sergio severina severino sheila sidnei sidney silas silmara silvana silvania
silverio silvestre silvia silvio simao simone sirlei sirlene socorro sofia solange sonia sophia soraia stefani stefany stela
stella stephanie steven sueli suelen suely susana susan suzana suzane sylvia tabata taina tainara taisa tales talita tamara
tamires tania tarcisio tatiana tatiane telma teobaldo teodora teodoro terencio teresa teresinha tereza terezinha thais thales
thalita thaina theo thiago thomas tiago tobias tomas toni ulisses umberto ursula valdeci valdecir valdemar valdemir valdenice
valdete valdinei valdir valdira valdomiro valentim valentina valeria valerio valmir valter vanda vanderlei vanessa vania
vanilda vanusa vera veronica vicente victor victoria vilma vinicius violeta virgilio virginia vitor vitoria viviane
vivian viviana wagner waldemar waldir walter wanda wanderley washington wellington wendel wesley william willian wilma
wilson yago yan yara yasmin yolanda yuri yvone zacarias zaira zelia zelinda zenaide zeze zilda zoe zoraide zuleica zuleide
zulmira
adamastor ageu albino alcebiades alipio almerinda anatalia anastacia ananias angelino aquiles arcanjo aristides aristoteles
arminda astrogildo ataide atila aurelina aureo baltazar balbina basilio belarmino benvinda berta bras briana brigida
calebe carmosina casimiro celestina clarisse claudiane cleomar cleonilda conrado cristovam cristiele dandara darci deoclecio deodoro
derick diomar dione dirlene domenica doralina doroteia durvalino eda edemilson edeltrudes edna eduardina eleazar eleuterio elidio elieser elton elvis enedina enoque
ermes estefania estevao eudes eufrasia eulina eurico eustacia evaristo everson ezio fabricia felisberto firmino firmina
francinete franklin fulgencio genaro genesio genilda genival genoveva germano geysa gislene godofredo guida heloiza hermano herculano herminio
honorio hortensia hugolino iago idalina ifigenia ilario irani irineia isaura isidoro isis ivanir ivanise ivanildo izaura jacira janice
jesse joselia joselito jordana jordan josenildo jovelina jovita jucelia jucelino juraci jurandi kaua keila laudelino laudiceia leocadio leopoldina lindalva lindomar
lino lisete luciene lucimar lucinda lupercio luzinete macario maicol marcolino marinho marlucia marluce maximo melquiades micael milene moema
nataniel nazare neemias nelia nelio neide nestor neuma nicanor nicole nilda nilma nonato odilia ofelia olimpio onofre orides osorio osmarina otilia ozana
pascoal pandora palmiro percival petronio petronilo porfirio raissa rafaella raquel reginalda reinalda rhuan rian romulo rosalvo rosalva rosalinda ronilson ronivaldo rudinei
salvador samara sebastiana selena serafim severo sidnei simao soeli sonia sueli taciana tadeu tarcila tatiele teofilo tereza thaisa tibercio tiburcio
tulio ubirajara ubiratan urbano valdelice valdenir valquiria vandir veridiana vicencia vilmar vitorino vivaldo waldete waldemir waldomiro walmir walquiria
wanderson wesly weslei wilton yeda yohana ygor yasmim zaqueu zeferino zelita zilma zoraide zenilda
beto bia cacau chico cris drica duda gabi guto juca juju kiko lulu nanda nando nene quim rafa tata tato tiao tite tonho toninha toninho tuca vava ze zeca zico zuza`);

/** Os sobrenomes mais comuns. Depois de outra palavra com maiúscula, dizem que ela é um nome, mesmo que não se conheça. */
export const SOBRENOMES = lista(`
abreu aguiar albuquerque alcantara alencar almeida alvarenga alves amaral amorim andrade antunes aquino aragao araujo arruda assis
assuncao azevedo bahia bandeira baptista barbosa barreto barros barroso bastos batista benevides bernardes bezerra bittencourt
bonfim borba borges botelho braga brandao brito bueno cabral caldas caldeira calixto camargo campos cardoso carneiro
carrara carvalho castilho castro cavalcante cavalcanti cerqueira chagas chaves coelho cordeiro correa correia cortes costa coutinho couto
cruz cunha damasceno dantas dias diniz domingues dorneles dourado duarte dutra esteves evangelista fagundes falcao faria farias fernandes
ferrari ferraz ferreira figueira figueiredo filho fogaca fonseca fontes fontoura fraga franco freire freitas frota furtado galvao garcia gaspar
godoy goes gomes goncalves gonzaga gouveia guedes guerra guimaraes gusmao henriques holanda jardim jesus junior junqueira
lacerda leal leao leite leme lemos lima lins lisboa lobato lobo lopes lourenco lucena luz macedo machado maciel madeira magalhaes maia
marinho marques marques martinez martins matos mattos medeiros meireles mello melo mendes mendonca menezes meneses mesquita miranda monteiro
moraes morais moreira mota motta moura mourao muniz nascimento negrao neves nobrega nogueira novaes nunes oliveira pacheco padilha paes paiva
parente passos peixoto pereira peres pessoa pimenta pimentel pinheiro pinto pires pontes portela porto prado prates queiroz quintana rabelo
ramalho ramos rangel rebelo rego reis resende rezende ribeiro rios rocha rodrigues rosa sales salgado salles sampaio santana santiago santos saraiva
sardinha schmidt schneider schultz seixas sena serpa serrano severo silva silveira simoes siqueira soares sobral sobrinho sodre soto sousa souza tanaka tavares
teixeira teles telles toledo torres trindade uchoa valadares valente valle vargas vasconcelos vasconcellos vaz veiga veloso vianna viana vidal vidigal vieira vilela
villela weber xavier yamamoto`);

/** Os que são também palavras comuns: no começo de uma frase, "Prado" pode ser o pasto. */
export const SOBRENOME_COMUM = lista(`
bandeira barros braga caldas caldeira campos cardoso carneiro castelo chagas chaves coelho cordeiro correia cortes costa coutinho cruz dourado falcao
figueira filho fontes fraga franco freire frota guerra jardim junior leal leao leite lima lobo luz machado madeira marques
mendes moreira mota nascimento neves neto parente passos pessoa pimenta pinheiro pinto pires pontes porto prado ramalho ramos rego reis rios
rocha rosa sales salgado santana santos sardinha serrano severo silva silveira sobral sobrinho souto terra torres valente valle veiga viana vidal villa`);

/** Também começam por maiúscula e acabam às vezes como um sobrenome: "Nota Fiscal Santos", "Lei Rocha". */
export const NAO_E_GENTE = lista(`
artigo aula capitulo carta civil codigo comissao congresso conselho constituicao curso departamento edicao federal festa figura garantia geral
guia historia jornal lagoa manual maquina marca medida modelo municipal nacional norma oficial ordem paulista plano politica processo programa
prova regional regulamento resolucao revista secretaria seguro semana senado servico servicos sistema superior tabela tema teoria texto ltda
sa s.a cia companhia comercio industria servicos eireli me epp construtora transportes alimentos moveis tecidos engenharia advocacia
advogados associados consultoria imoveis seguros veiculos turismo editora graos`);

/** São nomes, mas também palavras comuns, cidades ou empresas: sozinhos, não bastam. */
export const TAMBEM_OUTRA_COISA = lista(`
aurora bento candida candido clara conceicao cora dina diva domingas domingos dora esmeralda estela eva felicidade flora
graca iris jade jordao justina justino leia lia lina luna hortensia nazare pascoal salvador urbano severo maximo margarida marina max miranda natal neto noel norma olinda orlando rosa
otto paulina perla rosario salomao socorro valentina vera violeta vitoria victoria washington israel jerusalem isa lara
mercedes stella stela barbara angelica magno flavia lidia sara marta`.replace(/\b(flavia|lidia|sara|marta|barbara|angelica|lara|marina|vera|clara)\b/g, ""));

/** Começam o nome de um lugar, de uma empresa ou de um livro, que leva às vezes o nome de alguém. */
export const DE_LUGAR = lista(`
acude aeroporto alameda associacao atelie autodromo auditorio avenida bacia baia bairro banco bar barra biblioteca cabo cachoeira
cafe camara campus canal cartorio casa castelo catedral cemiterio centro chacara cidade clinica clube colegio
comercial comunidade condominio conjunto construtora convento cooperativa creche distribuidora distrito drogaria edificio editora
empresa escola estacao estadio estado estrada faculdade farmacia farol fazenda feira ferrovia fundacao ginasio grupo
hospital hotel igreja ilha imobiliaria instituto jardim lago lagoa laboratorio largo lei livraria livro loja lojas lote loteamento maternidade mercado
mercearia ministerio monte montanha morro mosteiro municipio museu oficina otica padaria palacio papelaria paroquia parque pico
posto pousada praca praia prefeitura premio projeto quadra restaurante rio rodovia rua sala salao santa santo santuario sao
serra shopping sindicato sitio supermercado teatro terminal travessa tribunal universidade usina vale viaduto vila zona vara juizado forum comarca delegacia batalhao assembleia sociedade irmandade pizzaria lanchonete`);

/** Escritas com maiúscula, por serem o rótulo de um campo ou o começo de uma frase: nunca fazem parte de um nome. */
export const NUNCA = lista(`
a abaixo abracos abraco abril acima adquirente dona donos mamae papai vovo vovo tia tio irma irmao advogada advogado agencia agosto agradeco ainda alem alergias aluna aluno alugar aluguel ao aos apartamento
apto as assim assinado assinatura assistencia assunto ate atenciosamente atendente autor autora autorizada autorizado autorizo auxiliar aviso
bairro beijo beijos beneficiaria beneficiario bloco boa bom brasil brasileira brasileiro cara carga cargo caro cartao celular cep certidao
certifico cidade cliente clientes cnh cnpj codigo com compareceram comprador compradora condutor conforme conta contato contratada contratado contratante
contrato convenio convite coordenadora coordenador cpf crm curriculo da dados das data de declaracao declaro depois desde destinataria destinatario devedor
dezembro dia diretor diretora diretoria do documento doutor doutora dr dra ela ele eles em email emitente empregado empregador empregadora
encarregado endereco entrada entregar esta estado este eu exame exames falar fale fatura federal fevereiro fiador fiadora ficha
filha filho fone fornecedor funcao funcionaria funcionario gerente hospede idade identidade informacoes inquilina inquilino inscricao
janeiro julho junho laudo ligar locador locadora locataria locatario mae maio mandato marco mas matricula medica medico menor
meu minha motorista na nao nas nascimento nem no nome nos nossa nosso nota novembro numero o obrigada obrigado observacao orgao os ou
outorgada outorgado outorgante outubro paciente pagador pai para passageiro pedido pelo pela pis pix por porque prezada prezado procuracao professor professora
profissao promitente proprietaria proprietario protocolo quando quarto que quem recebi recebedor recibo referencia registro remetente
representante requerente responsavel retorno rg saida se secretaria secretario sem senhor senhora setembro seu sexo sindica sindico
sobre socia socio solicitante sr sra srta sua tecnica tecnico tel telefone testemunha testemunhas titular tomador total transportadora
tratar turma tutor tutora um uma usuario valor vendedor vendedora via visto voce vossa whatsapp`);

/** Ligam as partes de um nome: "Maria das Dores". */
export const LIGAM = lista("da das de del della den der di do dos du la van von y");
