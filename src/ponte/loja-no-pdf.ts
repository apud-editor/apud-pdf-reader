// A LOJA DE VERDADE: as anotações de um PDF aberto e o que a pessoa pôs nos campos dele, gravados dentro dele. É uma fila
// só para os dois: cada gravação confere a marca da anterior, e duas filas se atropelariam.
//
// Uso (parte 3a): `const loja = await abrirLoja(caminho, senha)` ao abrir a aba. A loja compara o que a pessoa vê com o que
// está no arquivo e grava a diferença: desfazer antes de gravar não deixa nada a gravar.
//
// Quando ela grava é a pessoa que escolhe, em Configurações:
// - "Perguntar" (o que vem escolhido): só quando a pessoa manda, com `gravarJa()`. Até lá o estado é "por-salvar", e o que
//   falta fica num rascunho, fora do PDF, para uma queda não levar (`rascunho.ts`). Quem fecha a aba ou a janela pergunta.
// - "Sempre": sozinha, pouco depois de cada mudança; mudanças rápidas viram uma gravação só.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LojaNaMemoria } from "../anotacoes/loja-na-memoria.ts";
import type { Anotacao, EstadoDaGravacao } from "../contratos/anotacoes.ts";
import { perguntaAntesDeSalvar, escolhas } from "../configuracoes/escolhas.ts";
import { mesmoValor, SEM_FORMULARIO, type Campo, type Formulario } from "../contratos/formulario.ts";
import type { PedidoDeCopia } from "./copia.ts";
import { ponte } from "./index.ts";
import { deQuem, ErroDaOficina, oficina as aDoPrograma, type Motivo, type Mudanca, type Oficina, type PdfLido } from "./oficina.ts";
import { rascunhos as osDoPrograma, type Falta, type Rascunho, type Rascunhos } from "./rascunho.ts";

/** Grava, no PDF ou no rascunho, quando a pessoa para por este tempo. Num arquivo lento de gravar, espera mais. */
const PAUSA = 700;
/** Quem não para de escrever também tem o que escreveu gravado, no máximo a cada tanto. */
const MAIOR_ESPERA = 5000;

/** Insistir não adianta: é o PDF, ou a pasta dele, que não aceita. */
const NAO_ACEITA: readonly Motivo[] = ["pede-senha", "senha-errada", "estragado", "estrutura", "assinado", "protegido", "grande-demais", "so-leitura"];
/** Aceita, mas tentar de novo, sozinho, daria no mesmo. */
const NAO_PASSA_SOZINHO: readonly Motivo[] = [...NAO_ACEITA, "mudou-no-disco", "pedido-errado"];

/** Do que é feito o que falta gravar, para o aviso dizer com as palavras certas. */
export interface OQueFalta {
  anotou: boolean;
  preencheu: boolean;
  /** Quem fez o PDF deixa preencher os campos dele, e nada mais. */
  soSePreenche?: boolean;
}

/** Espera a pessoa parar, mas não para sempre. */
class Pausa {
  /** Quanto durou a última gravação, em milissegundos. */
  durou = 0;
  #relogio: ReturnType<typeof setTimeout> | undefined;
  /** Desde quando há algo por gravar. */
  #desde: number | null = null;

  constructor(private readonly faz: () => void) {}

  marcar() {
    this.#desde ??= Date.now();
    const pausa = Math.min(Math.max(PAUSA, 2 * this.durou), MAIOR_ESPERA);
    this.daquiA(Math.max(0, Math.min(pausa, this.#desde + MAIOR_ESPERA - Date.now())));
  }
  daquiA(tempo: number) {
    clearTimeout(this.#relogio);
    this.#relogio = setTimeout(this.faz, tempo);
  }
  /** A vez chegou, ou não precisa mais: o que vier depois conta de novo. */
  parar() {
    clearTimeout(this.#relogio);
    this.#desde = null;
  }
}

/** 2 s, 4 s, 8 s… até um minuto. */
const daquiAPouco = (falhas: number) => Math.min(2000 * 2 ** falhas, 60_000);

export class LojaNoPdf extends LojaNaMemoria {
  /** Por que este PDF não aceita anotações, se não aceita. Já se sabe ao abrir. */
  readonly recusa: Motivo | null;
  /** O mesmo, para os campos do formulário: há quem deixe preencher e não deixe anotar. */
  readonly recusaDosCampos: Motivo | null;
  /** O formulário como estava ao abrir. */
  readonly formulario: Formulario;
  /** Do id de cada anotação que já estava no arquivo ao abrir para o nome que o PDF.js dá a ela. */
  readonly noPdfJs: Readonly<Record<string, string>>;
  /** As anotações como estavam no arquivo ao abrir: são as que a imagem das páginas traz. */
  readonly lidas: readonly Anotacao[];
  /** Quantas páginas o PDF tem, na conta da oficina. */
  readonly paginas: number;
  readonly assinado: boolean;

  readonly #oficina: Oficina;
  readonly #caminho: string;
  readonly #senha: string;
  #marca: string;
  /** O que está no arquivo. */
  #noArquivo: Map<string, Anotacao>;
  #camposNoArquivo: Map<string, readonly string[]>;
  #vista: readonly [readonly Anotacao[], readonly Campo[]];
  #motivo: Motivo | null = null;
  #perdeuPaginas = false;
  #perdeuCampos = false;

  readonly #pausa = new Pausa(() => void this.gravarJa());
  #falhas = 0;
  #gravando = false;
  #fila: Promise<unknown> = Promise.resolve();
  /** Já se perguntou ao sistema se o arquivo aceita mudanças, desde que há algo por salvar. */
  #viuSeAceita = false;

  readonly #rascunhos: Rascunhos;
  readonly #pausaDoRascunho = new Pausa(() => void this.guardarRascunho());
  /** Há, ou pode haver, um rascunho deste PDF no disco. */
  #haRascunho = false;
  /** O que o rascunho do disco diz. */
  #noRascunho: readonly unknown[] = [];
  #falhasDoRascunho = 0;
  /** O que voltou de um rascunho, e a pessoa ainda pode descartar. */
  #recuperadas: readonly Mudanca[] = [];
  /** O que voltou e não coube no PDF como ele está agora. */
  #sobrou: Falta | undefined;
  /** A pessoa escolheu não salvar o que falta. */
  #descartada = false;
  /** A aba saiu da tela: nada mais espera a pausa. */
  #encerrada = false;
  /** Outra loja tomou o lugar desta, ou a pessoa resolveu o que faltava: o rascunho não é mais dela. */
  #largada = false;
  #perguntava = perguntaAntesDeSalvar();
  readonly #deixarDeOuvir: () => void;

  constructor(oficina: Oficina, caminho: string, senha: string, lido: PdfLido, rascunhos = osDoPrograma) {
    super(lido.anotacoes, lido.formulario?.campos);
    this.#oficina = oficina;
    this.#rascunhos = rascunhos;
    this.#caminho = caminho;
    this.#senha = senha;
    this.#marca = lido.marca;
    this.recusa = lido.recusa;
    this.formulario = lido.formulario ?? SEM_FORMULARIO;
    this.recusaDosCampos = lido.formulario?.recusa ?? null;
    this.noPdfJs = lido.noPdfJs;
    this.lidas = lido.anotacoes;
    this.paginas = lido.paginas;
    this.assinado = !!lido.assinado;
    this.#vista = [this.lista(), this.campos()];
    this.#noArquivo = new Map(lido.anotacoes.map((a) => [a.id, a]));
    this.#camposNoArquivo = valores(this.campos());
    this.ouvir(() => this.#mudou());
    this.#deixarDeOuvir = escolhas.ouvir(() => this.#mudouAEscolha());
  }

  /** Por que as últimas mudanças não estão no arquivo; nulo quando estão, ou quando ainda não se tentou. */
  motivo = () => (this.estado() === "nao-aceita" ? (this.#recusaDoQueFalta() ?? this.#motivo) : this.#motivo);

  /** O que identifica o arquivo do disco, como ele ficou na última gravação. */
  marca = () => this.#marca;

  /** Outro programa tirou páginas do PDF: as anotações cairiam na página errada, ou em nenhuma. */
  perdeuPaginas = () => this.#perdeuPaginas;
  /** Outro programa tirou do PDF um campo que a pessoa preencheu. */
  perdeuCampos = () => this.#perdeuCampos;

  /** O que falta ao arquivo do disco para ele ser o que a pessoa vê. */
  falta = () => this.#falta();
  /** O mesmo, para o PDF como ele era ao abrir, que é o que o leitor tem na memória. */
  faltaAoAbrir = (): Mudanca[] => [...diferenca(this.lidas, this.lista()), ...diferencaDosCampos(valores(this.formulario.campos), this.campos())];

  /**
   * Como pedir uma cópia deste PDF com o que está na tela. Nulo se o arquivo do disco já é o que está nela, ou se é tudo o
   * que se tem: o PDF recusa o que falta. `tudo`: nada do que falta fica de fora.
   */
  comoCopiar(): { pedido: PedidoDeCopia; tudo: boolean } | null {
    const faltam = this.#aGravar();
    if (!faltam.length) return null;
    return { pedido: { caminho: this.#caminho, senha: this.#senha, marca: this.#marca, levar: "todas", faltam }, tudo: faltam.length === this.#falta().length };
  }

  oQueFalta(): OQueFalta {
    const falta = this.#falta();
    // O que o PDF recusa fica; o que ele aceita ainda vai ser gravado, e não é disso que o aviso fala.
    const recusadas = falta.filter((m) => this.#recusaDe(m));
    return this.#doQue(recusadas.length && !this.#motivo ? recusadas : falta);
  }

  /** Há algo que o PDF aceita e ainda não tem. */
  temOQueSalvar = () => this.#aGravar().length > 0;
  /** Só falta a pessoa mandar: nada falhou. É sobre isto que se pergunta ao fechar. */
  porSalvar = () => perguntaAntesDeSalvar() && !this.#motivo && !this.#descartada && this.temOQueSalvar();

  /** A pessoa escolheu não salvar o que falta, e ainda não mudou mais nada. */
  descartou = () => this.#descartada;

  /** Voltou algo de um rascunho, depois de uma queda, e a pessoa ainda pode descartar. */
  recuperou = () => this.#recuperadas.length > 0;

  /** Desfaz só o que voltou do rascunho. É um passo do desfazer. */
  descartarRecuperadas() {
    const lista = new Map(this.lista().map((a) => [a.id, a]));
    const campos = new Map(this.campos().map((c) => [c.id, c]));
    for (const m of this.#recuperadas) {
      if (m.fazer === "preencher") {
        const campo = campos.get(m.campo);
        if (campo) campos.set(m.campo, { ...campo, valor: this.#camposNoArquivo.get(m.campo) ?? [] });
        continue;
      }
      const id = deQuem(m);
      const tem = this.#noArquivo.get(id);
      if (tem) lista.set(id, tem);
      else lista.delete(id);
    }
    this.#recuperadas = [];
    this.trocar(comQuemResponder([...lista.values()]), [...campos.values()]);
  }

  /** O que voltou do rascunho e não cabe mais neste PDF: vai numa cópia, ou a pessoa descarta. */
  sobra(): { mudancas: readonly Mudanca[]; tirou: "páginas" | "campos"; oQue: OQueFalta } | null {
    if (!this.#sobrou) return null;
    const { mudancas, paginas } = this.#sobrou;
    return { mudancas, tirou: this.#perdeu(mudancas, paginas).paginas ? "páginas" : "campos", oQue: this.#doQue(mudancas) };
  }

  descartarSobra() {
    this.#sobrou = undefined;
    void this.guardarRascunho();
  }

  #doQue = (mudancas: readonly Mudanca[]): OQueFalta => ({
    anotou: mudancas.some((m) => m.fazer !== "preencher"),
    preencheu: mudancas.some((m) => m.fazer === "preencher"),
    soSePreenche: !!this.recusa && !this.recusaDosCampos && this.formulario.campos.length > 0,
  });

  override mudar(a: Anotacao) {
    const antes = this.lista().find((x) => x.id === a.id);
    if (antes?.deFora && !soMudouDeConversa(antes, a)) throw new Error("Uma anotação de outro programa se apaga, mas não se muda");
    super.mudar(a);
  }

  /**
   * Grava o que falta, sem esperar a pausa. Devolve se ficou tudo gravado. É o "Salvar" e o "Tentar de novo": quem chama
   * sem a pessoa ter mandado confere antes `perguntaAntesDeSalvar()`.
   */
  gravarJa(): Promise<boolean> {
    this.#pausa.parar();
    // Uma gravação de cada vez, na ordem.
    const vez = this.#fila.then(() => this.#gravar());
    this.#fila = vez;
    return vez;
  }

  /**
   * Para quando outro programa mudou o arquivo: lê de novo e põe, em cima do que está lá agora, só o que falta gravar.
   * O que o outro programa fez fica. Devolve se gravou; aí as páginas na tela são as antigas, e quem chama abre o PDF de
   * novo. Se a versão nova tem menos páginas, não grava nada (`perdeuPaginas`): não há como saber quais saíram. Também não
   * grava nada se ela não tem mais um dos campos preenchidos (`perdeuCampos`).
   */
  gravarNaVersaoNova(): Promise<boolean> {
    const vez = this.#fila.then(async () => {
      let lido: PdfLido;
      try {
        lido = await this.#oficina.ler(this.#caminho, this.#senha);
      } catch {
        return false;
      }
      const faltam = this.#falta();
      const campos = new Map((lido.formulario?.campos ?? []).map((c) => [c.id, c]));
      const perdeu = oQuePerdeu(faltam, this.paginas, lido.paginas, campos);
      this.#perdeuPaginas = perdeu.paginas;
      this.#perdeuCampos = perdeu.campos;
      if (this.#perdeuPaginas || this.#perdeuCampos) return false;
      const lista = new Map(lido.anotacoes.map((a) => [a.id, a]));
      this.#noArquivo = new Map(lista);
      this.#camposNoArquivo = valores([...campos.values()]);
      this.#vez++;
      this.#marca = lido.marca;
      for (const m of faltam) {
        if (m.fazer === "por") lista.set(m.anotacao.id, m.anotacao);
        else if (m.fazer === "apagar") lista.delete(m.id);
        else campos.set(m.campo, { ...campos.get(m.campo)!, valor: m.valor });
      }
      this.recomecar(comQuemResponder([...lista.values()]), [...campos.values()]);
      return this.#gravar();
    });
    this.#fila = vez;
    return vez;
  }

  /** Grava o que falta e para. Se não conseguiu, devolve `false` e a loja continua valendo, com o que não foi gravado. */
  async fechar(): Promise<boolean> {
    // Pode ter mudado algo enquanto gravava.
    const tudo = (await this.gravarJa()) || (this.#motivo === null && (await this.gravarJa()));
    if (tudo) this.largar();
    return tudo;
  }

  /** Fecha sem gravar o que falta: a pessoa sabe e quis assim. O rascunho, se há, quem apaga é `descartar`. */
  largar() {
    this.#pausa.parar();
    this.#pausaDoRascunho.parar();
    this.#deixarDeOuvir();
    this.#largada = true;
    if (abertas.get(chave(this.#caminho)) === this) abertas.delete(chave(this.#caminho));
  }

  /**
   * A aba saiu da tela sem a pessoa decidir nada (o PDF vai se abrir de novo, por exemplo). Em "perguntar", nada se grava: o
   * que falta vai para o rascunho agora, e a próxima loja deste PDF o recebe.
   */
  async encerrar(): Promise<void> {
    if (!perguntaAntesDeSalvar()) return void (await this.fechar());
    this.#encerrada = true;
    await this.guardarRascunho();
  }

  /** A loja que tomou o lugar desta não serviu, e a aba volta a ser desta. */
  reassumir() {
    this.#largada = false;
    abertas.set(chave(this.#caminho), this);
  }

  /** "Não salvar": o que falta não volta na próxima vez. O PDF fica como está. */
  async descartar(): Promise<void> {
    this.#descartada = true;
    await this.guardarRascunho();
  }
  /** O programa ia fechar e não fechou: o que falta continua na tela, e volta a valer. */
  async retomar(): Promise<void> {
    this.#descartada = false;
    await this.guardarRascunho();
  }

  /** Espera a gravação que estiver no meio e diz se nada falhou nem foi recusado. O que está por salvar não conta. */
  async emOrdem(): Promise<boolean> {
    await this.#fila;
    return this.#descartada || this.#encerrada || this.#falta().length === 0 || this.estado() === "por-salvar";
  }

  // ── O rascunho ──

  /**
   * Põe o rascunho em dia, sem esperar a pausa: guarda o que falta ou, se não falta nada, apaga. Quem salva sempre não tem
   * rascunho, a não ser o que já havia. Nunca rejeita: se o disco não deixou, tenta de novo daqui a pouco.
   */
  async guardarRascunho(): Promise<void> {
    this.#pausaDoRascunho.parar();
    if (this.#largada || !(this.#haRascunho || perguntaAntesDeSalvar())) return;
    const mudancas = this.#descartada ? [] : this.#falta();
    const agora = [mudancas, this.#sobrou, this.#marca];
    if (agora.every((x, i) => x === this.#noRascunho[i]) || (!this.#haRascunho && !mudancas.length)) return;
    const antes = this.#noRascunho;
    this.#noRascunho = agora;
    const inicio = Date.now();
    try {
      if (!mudancas.length && !this.#sobrou) {
        this.#haRascunho = false;
        await this.#rascunhos.apagar(this.#caminho);
      } else {
        this.#haRascunho = true;
        const falta: Falta = { marca: this.#marca, paginas: this.paginas, mudancas };
        await this.#rascunhos.guardar(this.#caminho, !!this.#senha, { agora: falta, ...(this.#sobrou && { sobrou: this.#sobrou }) });
        this.#pausaDoRascunho.durou = Date.now() - inicio;
      }
      this.#falhasDoRascunho = 0;
    } catch (erro) {
      console.error("rascunho:", erro);
      this.#haRascunho = true;
      if (this.#noRascunho === agora) this.#noRascunho = antes;
      if (!this.#encerrada) this.#pausaDoRascunho.daquiA(daquiAPouco(this.#falhasDoRascunho++));
    }
  }

  /** O que falta, para a loja que vai tomar o lugar desta. Espera a gravação que estiver no meio. */
  async passar(): Promise<{ rascunho: Rascunho; recuperou: boolean }> {
    await this.#fila;
    const mudancas = this.#descartada ? [] : this.#falta();
    return { rascunho: { agora: { marca: this.#marca, paginas: this.paginas, mudancas }, sobrou: this.#sobrou }, recuperou: this.recuperou() };
  }

  /**
   * Põe, por cima do que o arquivo tem, o que ficou por salvar da outra vez. Se o arquivo mudou nesse meio-tempo, valem as
   * regras de `gravarNaVersaoNova`; o que não cabe não se aplica nem se apaga (`sobra`). `deQueda`: a pessoa não sabe que
   * isto existe, e vai ser avisada (`recuperou`).
   */
  receber({ agora, sobrou }: Rascunho, deQueda: boolean) {
    const partes = [sobrou, agora].filter((f) => !!f?.mudancas.length) as Falta[];
    const cabe = ({ marca, mudancas, paginas }: Falta) => {
      const perdeu = this.#perdeu(mudancas, paginas);
      return marca === this.#marca || !(perdeu.paginas || perdeu.campos);
    };
    const ficam = partes.filter((f) => !cabe(f));
    if (ficam.length) this.#sobrou = { marca: ficam[0]!.marca, paginas: Math.max(...ficam.map((f) => f.paginas)), mudancas: ficam.flatMap((f) => f.mudancas) };

    const lista = new Map(this.lista().map((a) => [a.id, a]));
    const campos = new Map(this.campos().map((c) => [c.id, c]));
    // Caiu depois de gravar no PDF e antes de apagar o rascunho: o que já está lá não falta.
    const faltam = partes.filter(cabe).flatMap((f) => f.mudancas).filter((m) => {
      if (m.fazer === "apagar") return lista.delete(m.id);
      if (m.fazer === "por") {
        const tem = lista.get(m.anotacao.id);
        if (tem && dizemOMesmo(tem, m.anotacao)) return false;
        lista.set(m.anotacao.id, m.anotacao);
        return true;
      }
      const campo = campos.get(m.campo);
      if (!campo || mesmoValor(campo.valor, m.valor)) return false;
      campos.set(m.campo, { ...campo, valor: m.valor });
      return true;
    });
    this.#haRascunho ||= deQueda || partes.length > 0;
    if (deQueda) this.#recuperadas = faltam;
    if (faltam.length) this.recomecar(comQuemResponder([...lista.values()]), [...campos.values()]);
    // O que mudou no arquivo, ou o que já estava nele, também muda o rascunho.
    void this.guardarRascunho();
  }

  #perdeu = (mudancas: readonly Mudanca[], paginas: number) => oQuePerdeu(mudancas, paginas, this.paginas, new Map(this.formulario.campos.map((c) => [c.id, c])));

  // ── O miolo ──

  /** Quem pergunta é a tela, várias vezes a cada mudança: a conta se faz uma vez só. */
  #conta: { lista: readonly Anotacao[]; campos: readonly Campo[]; vez: number; falta: Mudanca[] } | null = null;
  /** Cresce quando muda o que se sabe do arquivo. */
  #vez = 0;
  #falta(): Mudanca[] {
    const [lista, campos, vez] = [this.lista(), this.campos(), this.#vez];
    if (this.#conta?.lista !== lista || this.#conta.campos !== campos || this.#conta.vez !== vez) {
      const falta = [...diferenca([...this.#noArquivo.values()], lista), ...diferencaDosCampos(this.#camposNoArquivo, campos)];
      this.#conta = { lista, campos, vez, falta };
    }
    return this.#conta!.falta;
  }
  #recusaDe = (m: Mudanca) => (m.fazer === "preencher" ? this.recusaDosCampos : this.recusa);
  #recusaDoQueFalta = (): Motivo | null => this.#falta().map(this.#recusaDe).find(Boolean) ?? null;
  /** O que falta e o PDF aceita. */
  #aGravar = (): Mudanca[] => this.#falta().filter((m) => !this.#recusaDe(m));

  #mudou() {
    const [lista, campos] = this.#vista;
    if (lista === this.lista() && campos === this.campos()) return;
    this.#vista = [this.lista(), this.campos()];
    // O que ela fez agora não estava no aviso de antes: fechar a janela avisa outra vez.
    jaTentou = false;
    this.#descartada = false;
    this.#acertarEstado();
    if (perguntaAntesDeSalvar() || this.#haRascunho) this.#marcarRascunho();
    if (this.#aGravar().length === 0) return void this.#pausa.parar();
    if (perguntaAntesDeSalvar()) void this.#verSeAceita();
    else this.#pausa.marcar();
  }

  #marcarRascunho() {
    // Voltar ao que está no arquivo não espera: uma queda agora traria de volta o que a pessoa desfez.
    if (this.#encerrada || !this.#falta().length) void this.guardarRascunho();
    else this.#pausaDoRascunho.marcar();
  }

  #mudouAEscolha() {
    const pergunta = perguntaAntesDeSalvar();
    if (pergunta === this.#perguntava) return;
    this.#perguntava = pergunta;
    this.#acertarEstado();
    if (this.#encerrada) return;
    if (pergunta) {
      this.#pausa.parar();
      void this.guardarRascunho();
    } else if (this.temOQueSalvar()) void this.gravarJa();
  }

  /** Em "perguntar", a gravação que diria isso só vem quando a pessoa manda. Aqui só se pergunta, uma vez, e nada se escreve. */
  async #verSeAceita() {
    if (this.#viuSeAceita || this.#motivo) return;
    this.#viuSeAceita = true;
    try {
      await this.#oficina.aceitaMudancas?.(this.#caminho);
    } catch (e) {
      // Os outros motivos passam sozinhos, ou se dizem na hora de salvar.
      if (!(e instanceof ErroDaOficina) || e.motivo !== "so-leitura" || !this.temOQueSalvar() || this.#gravando) return;
      this.#motivo = e.motivo;
      this.#acertarEstado();
    }
  }

  #acertarEstado() {
    let estado: EstadoDaGravacao = "gravado";
    if (this.#falta().length === 0 && !this.#gravando) {
      this.#motivo = null;
      this.#viuSeAceita = false;
      this.#pausa.parar();
    } else if (this.#recusaDoQueFalta() || (this.#motivo && NAO_ACEITA.includes(this.#motivo))) estado = "nao-aceita";
    // Depois de uma falha, só volta a "gravado": trocar de estado a cada nova tentativa piscaria o aviso.
    else if (this.#motivo) estado = "erro";
    else estado = this.#gravando || !perguntaAntesDeSalvar() ? "gravando" : "por-salvar";
    if (estado !== this.estado()) this.mudaEstado(estado);
  }

  async #gravar(): Promise<boolean> {
    const mudancas = this.#aGravar();
    if (mudancas.length > 0) {
      const inicio = Date.now();
      this.#gravando = true;
      this.#acertarEstado();
      try {
        await this.#mandar(mudancas);
        this.#motivo = null;
        // Já estão no arquivo: não há mais o que descartar.
        this.#recuperadas = [];
        this.#falhas = 0;
        this.#pausa.durou = Date.now() - inicio;
      } catch (e) {
        this.#motivo = e instanceof ErroDaOficina ? e.motivo : "outro";
        // Uma mudança nova da pessoa também tenta outra vez. Em "perguntar", quem tenta é ela.
        if (!perguntaAntesDeSalvar() && !NAO_PASSA_SOZINHO.includes(this.#motivo)) this.#pausa.daquiA(daquiAPouco(this.#falhas++));
      }
      this.#gravando = false;
      // A pessoa mudou (ou desfez) algo enquanto se gravava.
      if (this.temOQueSalvar() && !this.#motivo && !perguntaAntesDeSalvar()) this.#pausa.daquiA(PAUSA);
    }
    this.#acertarEstado();
    if (this.#haRascunho) await this.guardarRascunho();
    return this.#falta().length === 0;
  }

  async #mandar(mudancas: Mudanca[]): Promise<void> {
    try {
      this.#marca = await this.#oficina.gravar(this.#caminho, this.#senha, this.#marca, mudancas);
    } catch (e) {
      // Uma anotação com defeito não pode impedir as outras: vão uma a uma, e só ela fica de fora.
      if (!(e instanceof ErroDaOficina && e.motivo === "pedido-errado" && mudancas.length > 1)) throw e;
      let falha: unknown;
      for (const m of mudancas) await this.#mandar([m]).catch((e) => (falha = e));
      if (falha) throw falha;
      return;
    }
    for (const m of mudancas) {
      if (m.fazer === "por") this.#noArquivo.set(m.anotacao.id, m.anotacao);
      else if (m.fazer === "apagar") this.#noArquivo.delete(m.id);
      else this.#camposNoArquivo.set(m.campo, m.valor);
    }
    this.#vez++;
  }
}

/**
 * O que outro programa tirou do PDF e faz falta a estas mudanças. Com menos páginas, não há como saber quais saíram: uma
 * anotação cairia na página errada.
 */
const oQuePerdeu = (mudancas: readonly Mudanca[], tinha: number, tem: number, campos: ReadonlyMap<string, Campo>) => ({
  paginas: tem < tinha && mudancas.some((m) => m.fazer === "por"),
  campos: mudancas.some((m) => m.fazer === "preencher" && (campos.get(m.campo)?.soLeitura ?? true)),
});

/** A resposta que passou para o grifo novo: o que o outro programa escreveu nela continua igual. */
function soMudouDeConversa(antes: Anotacao, depois: Anotacao): boolean {
  if (antes.tipo !== "nota" || depois.tipo !== "nota") return false;
  const { respondeA: _, ...a } = antes;
  const { respondeA: __, ...b } = depois;
  const campos = Object.keys(a) as (keyof typeof a)[];
  return campos.length === Object.keys(b).length && campos.every((c) => a[c] === b[c]);
}

const E_HORA = /^\d{4}-\d\d-\d\dT/;
const segundos = (hora: string) => Math.floor(Date.parse(hora) / 1000);

/** A mesma anotação, contada pelo rascunho e pelo PDF, que guarda as medidas com menos casas e as horas sem os milésimos. */
export function dizemOMesmo(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 0.02;
  if (typeof a === "string" && typeof b === "string") return a === b || (E_HORA.test(a) && E_HORA.test(b) && segundos(a) === segundos(b));
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return a === b;
  const [x, y] = [a, b] as Record<string, unknown>[];
  return [...new Set([...Object.keys(x!), ...Object.keys(y!)])].every((k) => dizemOMesmo(x![k], y![k]));
}

/** Alguém respondeu, no outro programa, ao comentário que a pessoa apagou aqui: a resposta fica, como nota solta. */
function comQuemResponder(lista: readonly Anotacao[]): readonly Anotacao[] {
  const codigos = new Set(lista.map((a) => a.id));
  return lista.map((a) => {
    if (a.tipo !== "nota" || a.respondeA === undefined || codigos.has(a.respondeA)) return a;
    const { respondeA: _, ...solta } = a;
    return solta;
  });
}

/** As mudanças que levam de uma lista à outra. */
function diferenca(de: readonly Anotacao[], para: readonly Anotacao[]): Mudanca[] {
  const antes = new Map(de.map((a) => [a.id, a]));
  const depois = new Set(para.map((a) => a.id));
  return [
    ...de.filter((a) => !depois.has(a.id)).map(({ id }) => ({ fazer: "apagar", id }) as const),
    ...para.filter((a) => antes.get(a.id) !== a).map((anotacao) => ({ fazer: "por", anotacao }) as const),
  ];
}

const valores = (campos: readonly Campo[]) => new Map(campos.map((c) => [c.id, c.valor]));

/** O PDF nunca guarda uma senha: a dela fica na tela, e não falta a arquivo nenhum. */
const diferencaDosCampos = (antes: ReadonlyMap<string, readonly string[]>, campos: readonly Campo[]): Mudanca[] =>
  campos.filter((c) => !c.senha && !mesmoValor(antes.get(c.id) ?? [], c.valor)).map((c) => ({ fazer: "preencher", campo: c.id, valor: c.valor }));

/** No Windows, maiúscula e minúscula são o mesmo arquivo, e as duas barras também. */
const chave = (caminho: string) => caminho.replaceAll("/", "\\").toLocaleLowerCase();
const abertas = new Map<string, LojaNoPdf>();

/** Lê as anotações do PDF e devolve a loja dele. Rejeita com ErroDaOficina. `ler`: quando o PDF não é o do disco. */
export async function abrirLoja(caminho: string, senha = "", oficina = aDoPrograma, ler = () => oficina.ler(caminho, senha), rascunhos = osDoPrograma): Promise<LojaNoPdf> {
  vigiarAJanela();
  const anterior = abertas.get(chave(caminho));
  // Fechou e abriu de novo: espera o que faltava gravar. Se não deu, a mesma loja volta, com o que não foi gravado.
  if (!perguntaAntesDeSalvar() && anterior && !(await anterior.fechar())) return anterior;
  await anterior?.emOrdem();
  const loja = new LojaNoPdf(oficina, caminho, senha, await ler(), rascunhos);
  // Pode ter chegado outra enquanto se lia. O que ninguém mandou salvar não se grava: passa para a loja nova.
  const daqui = abertas.get(chave(caminho));
  if (daqui) {
    const { rascunho, recuperou } = await daqui.passar();
    daqui.largar();
    loja.receber(rascunho, recuperou);
  } else {
    const rascunho = await rascunhos.achar(caminho, loja.marca()).catch((erro) => (console.error("rascunho:", erro), null));
    if (rascunho) loja.receber(rascunho, true);
  }
  abertas.set(chave(caminho), loja);
  return loja;
}

/** A loja de um PDF que está aberto. Para quem vai ler o arquivo do disco, há `gravarOQueFalta` e `como-na-tela.ts`. */
export const lojaAberta = (caminho: string): LojaNoPdf | undefined => abertas.get(chave(caminho));

/**
 * Para quem vai ler o PDF do disco, só quando a pessoa escolheu salvar sempre: grava antes o que falta nele. Devolve `false`
 * se algo ficou de fora. Um PDF que não está aberto não tem o que gravar. Em "perguntar", nada se grava, e a resposta diz se
 * o arquivo do disco já é o que está na tela.
 */
export const gravarOQueFalta = async (caminho: string): Promise<boolean> => {
  const loja = lojaAberta(caminho);
  if (!loja) return true;
  return perguntaAntesDeSalvar() ? loja.falta().length === 0 : loja.gravarJa();
};

/** O disco pode estar preso (uma rede que caiu, por exemplo), e a janela não espera para sempre. */
const ESPERA_AO_FECHAR = 10_000;
let jaTentou = false;

/** Avisa quando a janela não fechou porque algo não foi gravado. */
export const aJanelaFicou = new Set<() => void>();
/** Quem tem algo escrito e ainda não tem loja: tenta gravar, e devolve se conseguiu. */
export const semLojaAinda = new Set<() => Promise<boolean>>();

/**
 * Grava o que falta em todos os PDFs, e devolve se não ficou nada de fora. Em "perguntar", não grava: guarda os rascunhos, e
 * devolve se nada falhou nem foi recusado. Do que está por salvar cuida `perguntarAntesDeSair`.
 */
export function gravarTudo(): Promise<boolean> {
  const demorou = new Promise<boolean>((sim) => setTimeout(() => sim(false), ESPERA_AO_FECHAR));
  const uma = async (l: LojaNoPdf) => (perguntaAntesDeSalvar() ? (await l.guardarRascunho(), l.emOrdem()) : l.gravarJa());
  const gravou = Promise.all([...[...abertas.values()].map(uma), ...[...semLojaAinda].map((tenta) => tenta())]).then((r) => r.every(Boolean));
  return Promise.race([gravou, demorou]);
}

/** O que a pessoa decidiu antes de o programa fechar. Os PDFs que ela mandou salvar já estão salvos. */
export interface Saida {
  /** Joga fora o que ela não quis salvar: não volta na próxima vez. Só quando o programa vai fechar. */
  largar(): Promise<void>;
  /** O programa ia fechar e não fechou: o que ela não quis salvar continua na tela, e volta a valer. */
  voltar(): Promise<void>;
}
const NADA_A_LARGAR: Saida = { largar: async () => {}, voltar: async () => {} };

/** "voltou": a pessoa desistiu de fechar. "falhou": ela mandou salvar, e algum PDF não foi salvo; nada se jogou fora. */
export type Resposta = Saida | "voltou" | "falhou";

const NINGUEM = { perguntar: async (): Promise<Resposta> => NADA_A_LARGAR, mostrar: () => {} };
let quemPergunta = NINGUEM;
/**
 * A tela diz como se pergunta à pessoa (src/anotacoes/pagina/ao-sair.ts) e como se mostra de novo a pergunta que já está
 * aberta. Devolve como parar.
 */
export function perguntarCom(perguntar: () => Promise<Resposta>, mostrar: () => void): () => void {
  const este = (quemPergunta = { perguntar, mostrar });
  return () => {
    if (quemPergunta === este) quemPergunta = NINGUEM;
  };
}
/** Pergunta o que fazer com o que está por salvar. */
export const perguntarAntesDeSair = (): Promise<Resposta> => (perguntaAntesDeSalvar() ? quemPergunta.perguntar() : Promise.resolve(NADA_A_LARGAR));

let fechando = false;
/**
 * Pergunta, se é o caso, o que fazer com o que está por salvar. Se algo falhou ou foi recusado, a janela não fecha; se a
 * pessoa insistir, fecha.
 */
export async function podeFecharAJanela(): Promise<boolean> {
  // A pergunta já está na tela: fechar de novo não a responde.
  if (fechando) {
    quemPergunta.mostrar();
    return false;
  }
  fechando = true;
  try {
    const resposta = (await gravarTudo()) || jaTentou ? await perguntarAntesDeSair() : "falhou";
    jaTentou = resposta === "falhou";
    if (resposta === "falhou") for (const avisa of [...aJanelaFicou]) avisa();
    if (typeof resposta === "string") return false;
    await resposta.largar();
    return true;
  } finally {
    fechando = false;
  }
}

let vigiando = false;
function vigiarAJanela() {
  if (vigiando || !ponte.noPrograma) return;
  vigiando = true;
  void getCurrentWindow().onCloseRequested(async (e) => {
    if (!(await podeFecharAJanela())) e.preventDefault();
  });
}
