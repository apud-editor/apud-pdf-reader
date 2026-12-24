// Impede que o Windows abra uma janela de terminal junto com o programa.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // O mesmo programa é também a oficina, que mexe nos PDFs num processo à parte e sem janela.
    if std::env::args_os().nth(1).is_some_and(|a| a == "--oficina") {
        leitor_oficina::servir(leitor_oficina::pedidos::atender)
    }
    leitor_lib::run()
}
