import java.io.BufferedReader;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.verapdf.gf.foundry.VeraGreenfieldFoundryProvider;
import org.verapdf.pdfa.Foundries;
import org.verapdf.pdfa.PDFAParser;
import org.verapdf.pdfa.PDFAValidator;
import org.verapdf.pdfa.flavours.PDFAFlavour;
import org.verapdf.pdfa.results.TestAssertion;

/**
 * Pergunta ao veraPDF se cada PDF segue o PDF/A-2b. Os caminhos vêm pela entrada, um por linha. Sai uma linha por arquivo: o
 * caminho, um tab e as regras que falharam, separadas por espaço ("ERRO" se ele não conseguiu ler, ou não acabou).
 */
public class Vera {
  static String um(String nome) {
    PDFAFlavour nivel = PDFAFlavour.PDFA_2_B;
    Map<String, String> faltas = new TreeMap<>();
    try (PDFAParser p = Foundries.defaultInstance().createParser(new FileInputStream(nome), nivel, PDFAFlavour.NO_FLAVOUR);
        PDFAValidator v = Foundries.defaultInstance().createValidator(nivel, false)) {
      for (TestAssertion a : v.validate(p).getTestAssertions()) {
        if (a.getStatus() == TestAssertion.Status.FAILED) {
          faltas.putIfAbsent(a.getRuleId().getClause() + "-" + a.getRuleId().getTestNumber(), a.getMessage() + " @ " + a.getLocation().getContext());
        }
      }
    } catch (Throwable t) {
      return nome + "\tERRO\t" + t;
    }
    return nome + "\t" + String.join(" ", faltas.keySet()) + "\t" + String.join(" | ", faltas.values()).replaceAll("\\s+", " ");
  }

  public static void main(String[] a) throws Exception {
    java.util.logging.LogManager.getLogManager().reset();
    VeraGreenfieldFoundryProvider.initialise();
    ExecutorService e = Executors.newFixedThreadPool(Runtime.getRuntime().availableProcessors());
    Map<String, Future<String>> ditos = new LinkedHashMap<>();
    BufferedReader entrada = new BufferedReader(new InputStreamReader(System.in));
    for (String nome; (nome = entrada.readLine()) != null; ) {
      String este = nome;
      ditos.put(este, e.submit(() -> um(este)));
    }
    for (Map.Entry<String, Future<String>> d : ditos.entrySet()) {
      try {
        System.out.println(d.getValue().get(30, TimeUnit.SECONDS));
      } catch (TimeoutException t) {
        // Há arquivos em que ele anda em volta e não acaba.
        System.out.println(d.getKey() + "\tERRO\tnão acabou");
      }
    }
    System.exit(0);
  }
}
