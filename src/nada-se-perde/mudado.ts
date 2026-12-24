const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "mudado hoje", "mudado ontem", "mudado em 12 de março" e, de outro ano, "mudado em 12 de março de 2025". */
export function mudado(data: Date, agora = new Date()): string {
  const dias = Math.round((dia(agora) - dia(data)) / 86_400_000);
  if (dias === 0 || dias === 1) return dias ? "mudado ontem" : "mudado hoje";
  const ano = data.getFullYear() === agora.getFullYear() ? undefined : "numeric";
  return `mudado em ${data.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: ano })}`;
}
