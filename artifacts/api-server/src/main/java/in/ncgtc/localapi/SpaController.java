package in.ncgtc.localapi;

import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.MediaType;
import org.springframework.http.MediaTypeFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;

@Controller
public class SpaController {
  @GetMapping("/")
  public ResponseEntity<Resource> home() {
    return serve("index.html");
  }

  @GetMapping("/{*path}")
  public ResponseEntity<Resource> clientRoute(@PathVariable String path) {
    String normalized = path.startsWith("/") ? path.substring(1) : path;
    if (normalized.equals("api") || normalized.startsWith("api/")) return ResponseEntity.notFound().build();

    ResponseEntity<Resource> file = serve(normalized);
    if (file.getStatusCode().is2xxSuccessful()) return file;

    String lastSegment = normalized.substring(normalized.lastIndexOf('/') + 1);
    if (normalized.startsWith("assets/") || lastSegment.contains(".")) return ResponseEntity.notFound().build();
    return serve("index.html");
  }

  private ResponseEntity<Resource> serve(String relativePath) {
    Resource resource = new ClassPathResource("static/" + relativePath);
    if (!resource.exists() || !resource.isReadable()) return ResponseEntity.notFound().build();
    MediaType contentType = MediaTypeFactory.getMediaType(resource).orElse(MediaType.APPLICATION_OCTET_STREAM);
    return ResponseEntity.ok().contentType(contentType).body(resource);
  }
}
