use super::*;
use std::process::Command;
use std::sync::atomic::{AtomicU32, Ordering};

const ANTIGO: &[u8] = b"%PDF-1.7\no que ja existia\n%%EOF\n";
const NOVO: &[u8] = b"a nota nova\n%%EOF\n";

/// Uma pasta só deste teste, que some no fim. O nome tem acento de propósito.
struct Pasta(PathBuf);

impl Pasta {
    fn nova() -> Self {
        static N: AtomicU32 = AtomicU32::new(0);
        let p = std::env::temp_dir().join(format!("guarda-ação-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
        fs::create_dir_all(&p).unwrap();
        Self(p)
    }

    fn pdf(&self) -> PathBuf {
        let c = self.0.join("horta é boa.pdf");
        fs::write(&c, ANTIGO).unwrap();
        c
    }

    fn nomes(&self) -> Vec<String> {
        let mut v: Vec<_> = fs::read_dir(&self.0).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        v.sort();
        v
    }
}

impl Drop for Pasta {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn junto() -> Vec<u8> {
    [ANTIGO, NOVO].concat()
}

#[test]
fn acrescenta_no_fim_e_devolve_a_marca_nova() {
    let p = Pasta::nova();
    let c = p.pdf();
    let nova = acrescentar(&c, &Marca::de(ANTIGO), NOVO).unwrap();
    assert_eq!(fs::read(&c).unwrap(), junto());
    assert_eq!(nova, Marca::de(&junto()));
    assert_eq!(p.nomes(), ["horta é boa.pdf"], "não pode sobrar um segundo arquivo");
    // A marca devolvida serve para a gravação seguinte.
    acrescentar(&c, &nova, b"outra\n").unwrap();
    assert!(fs::read(&c).unwrap().ends_with(b"%%EOF\noutra\n"));
}

#[test]
fn a_marca_vai_e_volta_como_texto() {
    let m = Marca::de(ANTIGO);
    assert_eq!(m.to_string().parse(), Ok(m));
    for ruim in ["", "3", "3-", "x-00", &format!("3-{}", "é".repeat(32))] {
        assert_eq!(ruim.parse::<Marca>(), Err(marca::MarcaInvalida));
    }
}

#[test]
fn recusa_se_outro_programa_mudou_o_arquivo() {
    let p = Pasta::nova();
    let c = p.pdf();
    // Do mesmo tamanho: só o conteúdo diz que mudou.
    let mut outro = ANTIGO.to_vec();
    outro[12] = b'Z';
    for mudado in [outro, b"maior do que era antes de alguem mexer nele".to_vec()] {
        fs::write(&c, &mudado).unwrap();
        assert_eq!(acrescentar(&c, &Marca::de(ANTIGO), NOVO), Err(NaoGravou::MudouNoDisco));
        assert_eq!(fs::read(&c).unwrap(), mudado);
        assert_eq!(p.nomes().len(), 1);
    }
}

#[cfg(not(windows))] // No Windows a trava nem deixa o outro programa escrever.
#[test]
fn recusa_se_mudou_enquanto_gravava() {
    let p = Pasta::nova();
    let c = p.pdf();
    let r = acrescentar_com(&c, &Marca::de(ANTIGO), NOVO, &mut |passo| {
        if passo == Passo::ConferiuTemporario { fs::write(&c, b"mexeram agora") } else { Ok(()) }
    });
    assert_eq!(r, Err(NaoGravou::MudouNoDisco));
    assert_eq!(fs::read(&c).unwrap(), b"mexeram agora");
    assert_eq!(p.nomes().len(), 1);
}

#[test]
fn se_a_data_mudou_mas_o_conteudo_nao_grava() {
    let p = Pasta::nova();
    let c = p.pdf();
    let marca = Marca::de(ANTIGO);
    let futuro = std::time::SystemTime::now() + Duration::from_secs(3600);
    OpenOptions::new().write(true).open(&c).unwrap().set_modified(futuro).unwrap();
    acrescentar(&c, &marca, NOVO).unwrap();
}

#[test]
fn recusa_se_o_arquivo_sumiu() {
    let p = Pasta::nova();
    let c = p.pdf();
    fs::remove_file(&c).unwrap();
    assert_eq!(acrescentar(&c, &Marca::de(ANTIGO), NOVO), Err(NaoGravou::Sumiu));
    assert_eq!(acrescentar(&p.0.join("nada/x.pdf"), &Marca::de(ANTIGO), NOVO), Err(NaoGravou::Sumiu));
    assert!(p.nomes().is_empty());
}

#[test]
fn recusa_o_arquivo_so_de_leitura() {
    let p = Pasta::nova();
    let c = p.pdf();
    let livre = fs::metadata(&c).unwrap().permissions();
    let mut presa = livre.clone();
    presa.set_readonly(true);
    fs::set_permissions(&c, presa).unwrap();
    assert_eq!(acrescentar(&c, &Marca::de(ANTIGO), NOVO), Err(NaoGravou::SoLeitura));
    assert_eq!(fs::read(&c).unwrap(), ANTIGO);
    assert_eq!(p.nomes().len(), 1);
    fs::set_permissions(&c, livre).unwrap();
}

#[test]
fn sem_espaco_deixa_o_antigo_e_nao_deixa_sobras() {
    let p = Pasta::nova();
    let c = p.pdf();
    // Disco cheio e cota estourada, com os números de cada sistema.
    let numeros: &[i32] = if cfg!(windows) { &[112, 39, 1295] } else { &[28, 122] };
    for &n in numeros {
        for quando in [Passo::CriouTemporario, Passo::Copiou, Passo::Acrescentou] {
            let r = acrescentar_com(&c, &Marca::de(ANTIGO), NOVO, &mut |passo| {
                if passo == quando { Err(io::Error::from_raw_os_error(n)) } else { Ok(()) }
            });
            assert_eq!(r, Err(NaoGravou::SemEspaco), "erro {n} em {quando:?}");
            assert_eq!(fs::read(&c).unwrap(), ANTIGO);
            assert_eq!(p.nomes().len(), 1);
        }
    }
}

#[test]
fn um_erro_que_ninguem_previu_chega_com_o_texto_dele() {
    let p = Pasta::nova();
    let c = p.pdf();
    let r = acrescentar_com(&c, &Marca::de(ANTIGO), NOVO, &mut |passo| {
        if passo == Passo::Copiou { Err(io::Error::other("raio")) } else { Ok(()) }
    });
    assert_eq!(r, Err(NaoGravou::Outro("raio".into())));
}

#[test]
fn trancado_insiste_um_pouco_e_consegue() {
    let mut faltam = 3;
    let r = insistindo(|| {
        faltam -= 1;
        if faltam > 0 { Err(NaoGravou::Trancado) } else { Ok(7) }
    });
    assert_eq!(r, Ok(7));
}

#[test]
fn trancado_desiste_e_diz() {
    let comeco = std::time::Instant::now();
    assert_eq!(insistindo(|| Err::<(), _>(NaoGravou::Trancado)), Err(NaoGravou::Trancado));
    assert!(comeco.elapsed() < Duration::from_secs(4));
}

#[test]
fn criar_nunca_passa_por_cima() {
    let p = Pasta::nova();
    let c = p.0.join("cópia nova.pdf");
    assert_eq!(criar(&c, NOVO), Ok(Marca::de(NOVO)));
    assert_eq!(criar(&c, ANTIGO), Err(NaoGravou::JaExiste));
    assert_eq!(fs::read(&c).unwrap(), NOVO);
    assert_eq!(p.nomes().len(), 1);
    assert_eq!(criar(&p.0.join("nada/x.pdf"), NOVO), Err(NaoGravou::Sumiu));

    // Alguém criou o arquivo no último instante.
    let d = p.0.join("disputado.pdf");
    let r = criar_com(&d, NOVO, &mut |passo| if passo == Passo::VaiTrocar { fs::write(&d, ANTIGO) } else { Ok(()) });
    assert_eq!(r, Err(NaoGravou::JaExiste));
    assert_eq!(fs::read(&d).unwrap(), ANTIGO);
    assert_eq!(p.nomes().len(), 2);
}

#[test]
fn as_sobras_de_uma_queda_somem_na_gravacao_seguinte_e_o_resto_fica() {
    let p = Pasta::nova();
    let c = p.pdf();
    let sobra = p.0.join(format!("{}0123abcd.tmp", comeco_do_temporario(&fs::canonicalize(&c).unwrap())));
    fs::write(&sobra, b"meio arquivo").unwrap();
    for da_pessoa in ["meu.tmp", "~leitor-rascunho.tmp", "~leitor-00000000-0123abcd.tmp"] {
        fs::write(p.0.join(da_pessoa), b"x").unwrap();
    }
    acrescentar(&c, &Marca::de(ANTIGO), NOVO).unwrap();
    assert!(!sobra.exists());
    assert_eq!(p.nomes().len(), 4);
}

// ─── A queda no meio ────────────────────────────────────────────────────────────────────────────────────────────────
// Um segundo processo começa a gravar e morre num passo escolhido, sem se despedir, como quando a energia cai.

const PASSOS: [Passo; 7] = [
    Passo::Conferiu,
    Passo::CriouTemporario,
    Passo::Copiou,
    Passo::Acrescentou,
    Passo::ConferiuTemporario,
    Passo::VaiTrocar,
    Passo::Trocou,
];

fn cair_em(passo: &str, caminho: &Path) {
    let fim = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "testes::o_processo_que_cai", "--ignored"])
        .env("GUARDA_CAI_EM", passo)
        .env("GUARDA_ARQUIVO", caminho)
        .output()
        .unwrap();
    assert!(!fim.status.success(), "era para ter caído em {passo}");
}

#[test]
#[ignore = "só roda chamado por outro teste"]
fn o_processo_que_cai() {
    let onde = std::env::var("GUARDA_CAI_EM").unwrap();
    let caminho = PathBuf::from(std::env::var_os("GUARDA_ARQUIVO").unwrap());
    let mut parada = |passo: Passo| {
        if format!("{passo:?}") == onde {
            std::process::abort();
        }
        Ok(())
    };
    let _ = match onde.strip_prefix("criar:") {
        Some(so_ao_criar) => criar_com(&caminho, NOVO, &mut |p| {
            if format!("{p:?}") == so_ao_criar {
                std::process::abort();
            }
            Ok(())
        }),
        None => acrescentar_com(&caminho, &Marca::de(ANTIGO), NOVO, &mut parada),
    };
}

#[test]
fn a_queda_em_cada_passo_deixa_o_antigo_inteiro_ou_o_novo_inteiro() {
    for passo in PASSOS {
        let p = Pasta::nova();
        let c = p.pdf();
        cair_em(&format!("{passo:?}"), &c);
        let ficou = fs::read(&c).unwrap();
        let esperado = if passo == Passo::Trocou { junto() } else { ANTIGO.to_vec() };
        assert_eq!(ficou, esperado, "caiu em {passo:?}");
        // E a gravação seguinte funciona, sem tropeçar no que a queda deixou.
        let depois = acrescentar(&c, &Marca::de(&ficou), b"depois\n").unwrap();
        assert_eq!(depois, Marca::de(&[&esperado[..], b"depois\n"].concat()));
        assert_eq!(p.nomes().len(), 1, "sobrou algo depois de cair em {passo:?}");
    }
}

#[test]
fn a_queda_ao_criar_nao_deixa_meio_arquivo_com_o_nome_escolhido() {
    for passo in [Passo::CriouTemporario, Passo::Acrescentou, Passo::VaiTrocar, Passo::Trocou] {
        let p = Pasta::nova();
        let c = p.0.join("nova.pdf");
        cair_em(&format!("criar:{passo:?}"), &c);
        if passo == Passo::Trocou {
            assert_eq!(fs::read(&c).unwrap(), NOVO);
        } else {
            assert!(!c.exists(), "caiu em {passo:?}");
        }
    }
}

#[test]
#[ignore = "só roda chamado por outro teste"]
fn o_processo_que_alguem_mata() {
    let caminho = PathBuf::from(std::env::var_os("GUARDA_ARQUIVO").unwrap());
    let marca = Marca::do_arquivo(&caminho).unwrap();
    let _ = acrescentar(&caminho, &marca, NOVO);
}

#[test]
fn morto_num_instante_qualquer_o_arquivo_fica_inteiro() {
    let p = Pasta::nova();
    let c = p.0.join("grande.pdf");
    let grande: Vec<u8> = (0..6_000_000u32).map(|i| (i * 31 % 251) as u8).collect();
    let novo = [&grande[..], NOVO].concat();
    let (mut antigos, mut novos) = (0, 0);
    for vez in 0..24u64 {
        fs::write(&c, &grande).unwrap();
        let mut filho = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "testes::o_processo_que_alguem_mata", "--ignored"])
            .env("GUARDA_ARQUIVO", &c)
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        std::thread::sleep(Duration::from_millis(vez * 17));
        let _ = filho.kill();
        filho.wait().unwrap();
        let ficou = fs::read(&c).unwrap();
        match (ficou == grande, ficou == novo) {
            (true, _) => antigos += 1,
            (_, true) => novos += 1,
            _ => panic!("sobrou um arquivo de {} bytes", ficou.len()),
        }
    }
    println!("ficou o antigo {antigos} vezes, e o novo {novos}");
}

/// Precisa de um disco pequeno, que se prepara à mão: `mount -t tmpfs -o size=100k tmpfs /tmp/pequeno` e
/// `GUARDA_DISCO_PEQUENO=/tmp/pequeno cargo test -- --ignored disco_cheio`.
#[test]
#[ignore = "precisa de um disco pequeno"]
fn disco_cheio_de_verdade() {
    let pasta = PathBuf::from(std::env::var_os("GUARDA_DISCO_PEQUENO").unwrap());
    let c = pasta.join("a.pdf");
    let conteudo = vec![7u8; 60_000];
    fs::write(&c, &conteudo).unwrap();
    assert_eq!(acrescentar(&c, &Marca::de(&conteudo), NOVO), Err(NaoGravou::SemEspaco));
    assert_eq!(criar(&pasta.join("b.pdf"), &conteudo), Err(NaoGravou::SemEspaco));
    assert_eq!(fs::read(&c).unwrap(), conteudo);
    assert_eq!(fs::read_dir(&pasta).unwrap().count(), 1);
}

// ─── Só no Linux, onde o robô do GitHub e o Claude testam ───────────────────────────────────────────────────────────

#[cfg(unix)]
mod no_linux {
    use super::*;
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    #[test]
    fn guarda_as_permissoes() {
        let p = Pasta::nova();
        let c = p.pdf();
        fs::set_permissions(&c, fs::Permissions::from_mode(0o640)).unwrap();
        acrescentar(&c, &Marca::de(ANTIGO), NOVO).unwrap();
        assert_eq!(fs::metadata(&c).unwrap().mode() & 0o777, 0o640);
    }

    #[test]
    fn a_pasta_que_nao_deixa_gravar() {
        let p = Pasta::nova();
        let c = p.pdf();
        fs::set_permissions(&p.0, fs::Permissions::from_mode(0o555)).unwrap();
        // Quem é dono da máquina toda (root) passa por cima da permissão; aí não há o que testar.
        if File::create(p.0.join("x")).is_err() {
            assert_eq!(acrescentar(&c, &Marca::de(ANTIGO), NOVO), Err(NaoGravou::SoLeitura));
            assert_eq!(criar(&p.0.join("y.pdf"), NOVO), Err(NaoGravou::SoLeitura));
            assert_eq!(fs::read(&c).unwrap(), ANTIGO);
        }
        fs::set_permissions(&p.0, fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[test]
    fn o_atalho_continua_atalho() {
        let p = Pasta::nova();
        let c = p.pdf();
        let atalho = p.0.join("atalho.pdf");
        std::os::unix::fs::symlink(&c, &atalho).unwrap();
        acrescentar(&atalho, &Marca::de(ANTIGO), NOVO).unwrap();
        assert!(fs::symlink_metadata(&atalho).unwrap().is_symlink());
        assert_eq!(fs::read(&c).unwrap(), junto());
    }
}

// ─── Só no Windows, que é onde o programa roda ──────────────────────────────────────────────────────────────────────

#[cfg(windows)]
mod no_windows {
    use super::*;
    use std::os::windows::fs::{FileTimesExt, MetadataExt, OpenOptionsExt};

    fn icacls(args: &[&std::ffi::OsStr]) -> String {
        let r = Command::new("icacls").args(args).output().unwrap();
        assert!(r.status.success(), "icacls: {}", String::from_utf8_lossy(&r.stdout));
        String::from_utf8_lossy(&r.stdout).into_owned()
    }

    fn eu() -> String {
        std::env::var("USERNAME").unwrap()
    }

    /// Só a lista de permissões, sem o nome do arquivo.
    fn permissoes(c: &Path) -> String {
        icacls(&[c.as_os_str()]).replace(&c.display().to_string(), "").split_whitespace().collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn trancado_por_outro_programa() {
        let p = Pasta::nova();
        let c = p.pdf();
        // Como o Word e o Acrobat: abertos, sem deixar ninguém trocar o arquivo.
        for deixa in [0u32, 1] {
            let preso = OpenOptions::new().read(true).share_mode(deixa).open(&c).unwrap();
            assert_eq!(acrescentar(&c, &Marca::de(ANTIGO), NOVO), Err(NaoGravou::Trancado));
            drop(preso);
            assert_eq!(fs::read(&c).unwrap(), ANTIGO);
            assert_eq!(p.nomes().len(), 1);
        }
    }

    #[test]
    fn trancado_so_na_hora_da_troca() {
        let p = Pasta::nova();
        let c = p.pdf();
        // Lê e deixa escrever, mas não deixa trocar: o erro só aparece no último passo.
        let preso = OpenOptions::new().read(true).share_mode(3).open(&c).unwrap();
        assert_eq!(acrescentar(&c, &Marca::de(ANTIGO), NOVO), Err(NaoGravou::Trancado));
        drop(preso);
        assert_eq!(fs::read(&c).unwrap(), ANTIGO);
        assert_eq!(p.nomes().len(), 1);
    }

    #[test]
    fn trancado_por_um_instante_grava_assim_que_soltam() {
        let p = Pasta::nova();
        let c = p.pdf();
        let preso = OpenOptions::new().read(true).share_mode(0).open(&c).unwrap();
        let solta = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            drop(preso);
        });
        acrescentar(&c, &Marca::de(ANTIGO), NOVO).unwrap();
        solta.join().unwrap();
        assert_eq!(fs::read(&c).unwrap(), junto());
    }

    #[test]
    fn ninguem_escreve_no_arquivo_enquanto_o_leitor_grava() {
        let p = Pasta::nova();
        let c = p.pdf();
        let mut tentou = false;
        acrescentar_com(&c, &Marca::de(ANTIGO), NOVO, &mut |passo| {
            if passo == Passo::VaiTrocar {
                tentou = true;
                assert!(OpenOptions::new().write(true).open(&c).is_err());
            }
            Ok(())
        })
        .unwrap();
        assert!(tentou);
    }

    #[test]
    fn a_pasta_que_nao_deixa_gravar() {
        let p = Pasta::nova();
        let c = p.pdf();
        icacls(&[p.0.as_os_str(), "/deny".as_ref(), format!("{}:(WD)", eu()).as_ref()]);
        let r = acrescentar(&c, &Marca::de(ANTIGO), NOVO);
        let novo = criar(&p.0.join("y.pdf"), NOVO);
        icacls(&[p.0.as_os_str(), "/remove:d".as_ref(), eu().as_ref()]);
        assert_eq!(r, Err(NaoGravou::SoLeitura));
        assert_eq!(novo, Err(NaoGravou::SoLeitura));
        assert_eq!(fs::read(&c).unwrap(), ANTIGO);
        assert_eq!(p.nomes().len(), 1);
    }

    #[test]
    fn o_arquivo_que_a_permissao_nao_deixa_mudar() {
        let p = Pasta::nova();
        let c = p.pdf();
        // A pasta deixa: sem conferir, a troca passaria por cima de um arquivo protegido.
        icacls(&[c.as_os_str(), "/deny".as_ref(), format!("{}:(WD)", eu()).as_ref()]);
        let r = acrescentar(&c, &Marca::de(ANTIGO), NOVO);
        icacls(&[c.as_os_str(), "/remove:d".as_ref(), eu().as_ref()]);
        assert_eq!(r, Err(NaoGravou::SoLeitura));
        assert_eq!(fs::read(&c).unwrap(), ANTIGO);
    }

    #[test]
    fn guarda_a_data_de_criacao_as_permissoes_e_as_marcas() {
        let p = Pasta::nova();
        let c = p.pdf();
        let antiga = std::time::SystemTime::UNIX_EPOCH + Duration::from_secs(1_500_000_000);
        let f = OpenOptions::new().write(true).open(&c).unwrap();
        f.set_times(std::fs::FileTimes::new().set_created(antiga)).unwrap();
        drop(f);
        // A marca de "veio da internet" mora numa segunda parte do arquivo.
        let zona = PathBuf::from(format!("{}:Zone.Identifier", c.display()));
        fs::write(&zona, b"[ZoneTransfer]\r\nZoneId=3\r\n").unwrap();
        // Só o dono, sem herdar nada da pasta.
        icacls(&[c.as_os_str(), "/inheritance:r".as_ref(), "/grant:r".as_ref(), format!("{}:(F)", eu()).as_ref()]);
        let (atributos, quem) = (fs::metadata(&c).unwrap().file_attributes(), permissoes(&c));

        acrescentar(&c, &Marca::de(ANTIGO), NOVO).unwrap();

        assert_eq!(fs::read(&c).unwrap(), junto());
        assert_eq!(fs::metadata(&c).unwrap().created().unwrap(), antiga);
        assert_eq!(fs::metadata(&c).unwrap().file_attributes(), atributos);
        assert_eq!(fs::read(&zona).unwrap(), b"[ZoneTransfer]\r\nZoneId=3\r\n");
        assert_eq!(permissoes(&c), quem);
    }

    #[test]
    fn as_permissoes_herdadas_continuam_herdadas() {
        let p = Pasta::nova();
        // A pasta passa o que tem aos arquivos: nem toda pasta temporária faz isso (a do GitHub não faz).
        icacls(&[p.0.as_os_str(), "/inheritance:r".as_ref(), "/grant:r".as_ref(), format!("{}:(OI)(CI)(F)", eu()).as_ref()]);
        let c = p.pdf();
        let quem = permissoes(&c);
        assert!(quem.contains("(I)"), "era para herdar da pasta: {quem}");
        acrescentar(&c, &Marca::de(ANTIGO), NOVO).unwrap();
        assert_eq!(permissoes(&c), quem);
    }

    #[test]
    fn caminho_longo_com_acento() {
        let p = Pasta::nova();
        let mut fundo = p.0.clone();
        while fundo.as_os_str().len() < 320 {
            fundo.push("uma pasta de nome comprido, com ação e ç");
        }
        fs::create_dir_all(&fundo).unwrap();
        let c = fundo.join("horta é boa.pdf");
        fs::write(&c, ANTIGO).unwrap();
        acrescentar(&c, &Marca::de(ANTIGO), NOVO).unwrap();
        assert_eq!(fs::read(&c).unwrap(), junto());
        criar(&fundo.join("cópia.pdf"), NOVO).unwrap();
        assert_eq!(criar(&fundo.join("cópia.pdf"), NOVO), Err(NaoGravou::JaExiste));
        assert_eq!(fs::read_dir(&fundo).unwrap().count(), 2);
    }
}
