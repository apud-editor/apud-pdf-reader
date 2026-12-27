// A ASSINATURA QUE HÁ NUMA FOTO. Da foto só sai a assinatura: ela não vai para o PDF nem fica guardada, e pode ter o lugar
// em que foi tirada.
import { lerCabecalho } from "../molde/foto.ts";
import type { RespostaDaFoto } from "./foto.worker.ts";
import type { Imagem } from "./imagem.ts";

export type DaFoto = { imagem: Imagem } | { problema: "heic" | "estragado" | "sem-assinatura" };

export async function assinaturaDaFoto(dados: ArrayBuffer): Promise<DaFoto> {
  if (lerCabecalho(new Uint8Array(dados)).tipo === "heic") return { problema: "heic" };
  const trabalhador = new Worker(new URL("./foto.worker.ts", import.meta.url), { type: "module" });
  try {
    const resposta = await new Promise<RespostaDaFoto>((resolver, rejeitar) => {
      trabalhador.onmessage = ({ data }: MessageEvent<RespostaDaFoto>) => resolver(data);
      trabalhador.onerror = (e) => rejeitar(new Error(e.message || "Não deu para olhar a foto"));
      trabalhador.postMessage(new Blob([dados]));
    });
    if ("estragada" in resposta) return { problema: "estragado" };
    return resposta.imagem ? { imagem: resposta.imagem } : { problema: "sem-assinatura" };
  } finally {
    trabalhador.terminate();
  }
}
