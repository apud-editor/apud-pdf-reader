import { ferramenta } from "../ferramenta.tsx";
import { exemplo, FICHA_DO_EXEMPLO } from "./exemplo.tsx";

// No programa instalado ela não existe: nem na lista, nem no código que vai junto.
export default import.meta.env.DEV ? ferramenta(FICHA_DO_EXEMPLO, exemplo(900)) : [];
