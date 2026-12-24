import { motorDoPrograma } from "../../conversor/motor.ts";
import { SoTexto, type DoSoTexto } from "./SoTexto.tsx";

export default function NoPrograma(props: DoSoTexto) {
  return <SoTexto {...props} motor={motorDoPrograma} />;
}
