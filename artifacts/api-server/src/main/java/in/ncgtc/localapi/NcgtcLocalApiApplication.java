package in.ncgtc.localapi;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

public class NcgtcLocalApiApplication {
  private static Path webRoot;

  public static void main(String[] args) throws Exception {
    int port = args.length > 0 ? Integer.parseInt(args[0]) : environmentPort();
    Path requestedRoot = args.length > 1
        ? Paths.get(args[1])
        : Paths.get("../ncgtc-scheme-configurator/public");
    webRoot = requestedRoot.toAbsolutePath().normalize();
    if (!Files.isDirectory(webRoot)) {
      throw new IllegalArgumentException("Static web directory does not exist: " + webRoot);
    }

    HttpServer server = HttpServer.create(new InetSocketAddress(port), 0);
    server.createContext("/api", NcgtcLocalApiApplication::handleApi);
    server.createContext("/", NcgtcLocalApiApplication::handleStatic);
    server.setExecutor(Executors.newCachedThreadPool());
    server.start();
    System.out.println("NCGTC local server listening on port " + port + "; static root: " + webRoot);
  }

  private static int environmentPort() {
    String value = System.getenv("PORT");
    return value == null || value.trim().isEmpty() ? 8080 : Integer.parseInt(value.trim());
  }

  private static void handleApi(HttpExchange exchange) throws IOException {
    addCors(exchange.getResponseHeaders());
    if ("OPTIONS".equalsIgnoreCase(exchange.getRequestMethod())) {
      respond(exchange, 204, "", "application/json; charset=utf-8");
      return;
    }

    String path = exchange.getRequestURI().getPath();
    if ("/api/healthz".equals(path)) {
      respondJson(exchange, 200, "{\"status\":\"ok\",\"runtime\":\"java-8\",\"timestamp\":\"" + escape(Instant.now().toString()) + "\"}");
      return;
    }
    if ("/api/xlsx/parse".equals(path) && "POST".equalsIgnoreCase(exchange.getRequestMethod())) {
      try {
        List<List<String>> rows = parseXlsx(readBinary(exchange, 5 * 1024 * 1024));
        respondJson(exchange, 200, "{\"rows\":" + jsonRows(rows) + "}");
      } catch (Exception invalidWorkbook) {
        String message = invalidWorkbook.getMessage();
        respondJson(exchange, 400, error("invalid_workbook", message == null ? "Could not read the first worksheet." : message));
      }
      return;
    }
    if (path.startsWith("/api/sandbox/v1/schemes/")) {
      handleSandbox(exchange, path);
      return;
    }
    respondJson(exchange, 404, error("not_found", "API route not found."));
  }

  private static void handleSandbox(HttpExchange exchange, String path) throws IOException {
    String[] parts = path.split("/");
    if (parts.length < 7 || !"schemes".equals(parts[4])) {
      respondJson(exchange, 404, error("not_found", "Sandbox route not found."));
      return;
    }
    String method = exchange.getRequestMethod().toUpperCase();
    String schemeCode = parts[5];
    String resource = parts[6];

    if ("applications".equals(resource)) {
      if (parts.length == 7 && "POST".equals(method)) {
        String body = readBody(exchange);
        String applicationId = stringField(body, "applicationId");
        if (applicationId == null || applicationId.trim().isEmpty()) {
          respondJson(exchange, 400, validationError("applicationId"));
          return;
        }
        String result = "{\"applicationId\":\"" + escape(applicationId) + "\",\"schemeCode\":\"" + escape(schemeCode)
            + "\",\"guaranteeReference\":\"SANDBOX-" + escape(schemeCode) + "-001\",\"status\":\"submitted\",\"receivedAt\":\""
            + escape(Instant.now().toString()) + "\",\"sandbox\":true}";
        respondJson(exchange, 201, result);
        return;
      }
      if (parts.length == 8 && "GET".equals(method)) {
        String applicationId = parts[7];
        respondJson(exchange, 200, "{\"applicationId\":\"" + escape(applicationId) + "\",\"schemeCode\":\"" + escape(schemeCode)
            + "\",\"guaranteeReference\":\"SANDBOX-GRT-001\",\"status\":\"approved\",\"coveragePercentage\":75,\"lastUpdated\":\""
            + escape(Instant.now().toString()) + "\",\"sandbox\":true}");
        return;
      }
      if (parts.length == 9 && "POST".equals(method) && "submit".equals(parts[8])) {
        respondJson(exchange, 200, "{\"applicationId\":\"" + escape(parts[7]) + "\",\"schemeCode\":\"" + escape(schemeCode)
            + "\",\"status\":\"under_review\",\"submittedAt\":\"" + escape(Instant.now().toString()) + "\",\"sandbox\":true}");
        return;
      }
    }

    if ("disbursements".equals(resource)) {
      if (parts.length == 7 && "POST".equals(method)) {
        String body = readBody(exchange);
        String disbursementId = stringField(body, "disbursementId");
        String guaranteeReference = stringField(body, "guaranteeReference");
        String amount = scalarField(body, "amount");
        String disbursedOn = stringField(body, "disbursedOn");
        if (empty(disbursementId) || empty(guaranteeReference) || empty(amount) || empty(disbursedOn)) {
          respondJson(exchange, 400, validationError("disbursementId", "guaranteeReference", "amount", "disbursedOn"));
          return;
        }
        try {
          Double.parseDouble(amount);
        } catch (NumberFormatException invalidAmount) {
          respondJson(exchange, 400, error("validation_error", "amount must be numeric."));
          return;
        }
        respondJson(exchange, 201, "{\"disbursementId\":\"" + escape(disbursementId) + "\",\"guaranteeReference\":\""
            + escape(guaranteeReference) + "\",\"amount\":" + amount + ",\"status\":\"received\",\"receivedAt\":\""
            + escape(Instant.now().toString()) + "\",\"sandbox\":true}");
        return;
      }
      if (parts.length == 8 && "GET".equals(method)) {
        respondJson(exchange, 200, "{\"disbursementId\":\"" + escape(parts[7]) + "\",\"amount\":420000,\"status\":\"verified\",\"verifiedAt\":\""
            + escape(Instant.now().toString()) + "\",\"exceptions\":[],\"sandbox\":true}");
        return;
      }
      if (parts.length == 9 && "POST".equals(method) && "confirm".equals(parts[8])) {
        String body = readBody(exchange);
        String confirmedBy = stringField(body, "confirmedBy");
        if (empty(confirmedBy)) {
          respondJson(exchange, 400, validationError("confirmedBy"));
          return;
        }
        respondJson(exchange, 200, "{\"disbursementId\":\"" + escape(parts[7]) + "\",\"status\":\"verified\",\"confirmedAt\":\""
            + escape(Instant.now().toString()) + "\",\"sandbox\":true}");
        return;
      }
    }

    respondJson(exchange, 404, error("not_found", "Sandbox endpoint not found."));
  }

  private static void handleStatic(HttpExchange exchange) throws IOException {
    if (!"GET".equalsIgnoreCase(exchange.getRequestMethod()) && !"HEAD".equalsIgnoreCase(exchange.getRequestMethod())) {
      respond(exchange, 405, "Method not allowed.", "text/plain; charset=utf-8");
      return;
    }

    String requestPath = URLDecoder.decode(exchange.getRequestURI().getPath(), "UTF-8");
    String relative = requestPath.startsWith("/") ? requestPath.substring(1) : requestPath;
    Path candidate = webRoot.resolve(relative).normalize();
    if (!candidate.startsWith(webRoot)) {
      respond(exchange, 403, "Forbidden.", "text/plain; charset=utf-8");
      return;
    }
    if (Files.isDirectory(candidate)) candidate = candidate.resolve("index.html");
    if (!Files.isRegularFile(candidate)) {
      String last = candidate.getFileName() == null ? "" : candidate.getFileName().toString();
      if (last.contains(".")) {
        respond(exchange, 404, "Not found.", "text/plain; charset=utf-8");
        return;
      }
      candidate = webRoot.resolve("index.html");
    }

    Path realFile;
    try {
      realFile = candidate.toRealPath();
      if (!realFile.startsWith(webRoot.toRealPath())) {
        respond(exchange, 403, "Forbidden.", "text/plain; charset=utf-8");
        return;
      }
    } catch (IOException missing) {
      respond(exchange, 404, "Not found.", "text/plain; charset=utf-8");
      return;
    }

    byte[] content = Files.readAllBytes(realFile);
    if (realFile.getFileName().toString().equals("index.html")) {
      String html = new String(content, StandardCharsets.UTF_8).replace("%BASE_URL%", "/");
      content = html.getBytes(StandardCharsets.UTF_8);
    }
    Headers headers = exchange.getResponseHeaders();
    headers.set("Content-Type", contentType(realFile.getFileName().toString()));
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cache-Control", "no-cache");
    if ("HEAD".equalsIgnoreCase(exchange.getRequestMethod())) {
      exchange.sendResponseHeaders(200, -1);
      exchange.close();
    } else {
      exchange.sendResponseHeaders(200, content.length);
      OutputStream output = exchange.getResponseBody();
      output.write(content);
      output.close();
    }
  }

  private static String contentType(String name) {
    String lower = name.toLowerCase();
    if (lower.endsWith(".html")) return "text/html; charset=utf-8";
    if (lower.endsWith(".css")) return "text/css; charset=utf-8";
    if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript; charset=utf-8";
    if (lower.endsWith(".json")) return "application/json; charset=utf-8";
    if (lower.endsWith(".svg")) return "image/svg+xml";
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".ico")) return "image/x-icon";
    return "application/octet-stream";
  }

  private static String readBody(HttpExchange exchange) throws IOException {
    ByteArrayOutputStream output = new ByteArrayOutputStream();
    byte[] buffer = new byte[4096];
    int count;
    while ((count = exchange.getRequestBody().read(buffer)) != -1) {
      output.write(buffer, 0, count);
      if (output.size() > 1024 * 1024) {
        throw new IOException("Request body exceeds 1 MB.");
      }
    }
    return new String(output.toByteArray(), StandardCharsets.UTF_8);
  }

  private static byte[] readBinary(HttpExchange exchange, int maximumBytes) throws IOException {
    ByteArrayOutputStream output = new ByteArrayOutputStream();
    byte[] buffer = new byte[8192];
    int count;
    while ((count = exchange.getRequestBody().read(buffer)) != -1) {
      output.write(buffer, 0, count);
      if (output.size() > maximumBytes) throw new IOException("Workbook exceeds the 5 MB upload limit.");
    }
    return output.toByteArray();
  }

  private static List<List<String>> parseXlsx(byte[] workbook) throws Exception {
    if (workbook.length < 4 || workbook[0] != 'P' || workbook[1] != 'K') {
      throw new IOException("Upload an XLSX workbook or save it as CSV. Legacy XLS files are not supported.");
    }
    Map<String, byte[]> entries = new HashMap<String, byte[]>();
    ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(workbook));
    ZipEntry entry;
    int expandedBytes = 0;
    while ((entry = zip.getNextEntry()) != null) {
      String name = entry.getName();
      if ("xl/sharedStrings.xml".equals(name) || "xl/worksheets/sheet1.xml".equals(name)) {
        byte[] contents = readZipEntry(zip, 10 * 1024 * 1024);
        expandedBytes += contents.length;
        entries.put(name, contents);
      } else {
        expandedBytes += discardZipEntry(zip, 20 * 1024 * 1024 - expandedBytes);
      }
      if (expandedBytes > 20 * 1024 * 1024) throw new IOException("Workbook expands beyond the local parser limit.");
      zip.closeEntry();
    }
    zip.close();
    byte[] worksheet = entries.get("xl/worksheets/sheet1.xml");
    if (worksheet == null) throw new IOException("Workbook has no first worksheet named sheet1.");
    List<String> sharedStrings = new ArrayList<String>();
    byte[] shared = entries.get("xl/sharedStrings.xml");
    if (shared != null) {
      Document sharedDocument = parseXml(shared);
      NodeList items = sharedDocument.getElementsByTagNameNS("*", "si");
      for (int i = 0; i < items.getLength(); i++) sharedStrings.add(textContent(items.item(i)));
    }

    Document sheet = parseXml(worksheet);
    NodeList rowNodes = sheet.getElementsByTagNameNS("*", "row");
    List<List<String>> rows = new ArrayList<List<String>>();
    for (int rowIndex = 0; rowIndex < rowNodes.getLength(); rowIndex++) {
      Element rowElement = (Element) rowNodes.item(rowIndex);
      NodeList cells = rowElement.getElementsByTagNameNS("*", "c");
      List<String> row = new ArrayList<String>();
      for (int cellIndex = 0; cellIndex < cells.getLength(); cellIndex++) {
        Element cell = (Element) cells.item(cellIndex);
        int column = columnNumber(cell.getAttribute("r"));
        if (column > 2047) throw new IOException("Worksheet has a column outside the local parser limit.");
        while (row.size() <= column) row.add("");
        String value = textOfFirst(cell, "v");
        if ("s".equals(cell.getAttribute("t")) && !value.isEmpty()) {
          int stringIndex = Integer.parseInt(value);
          value = stringIndex >= 0 && stringIndex < sharedStrings.size() ? sharedStrings.get(stringIndex) : "";
        } else if ("inlineStr".equals(cell.getAttribute("t"))) {
          value = textOfFirst(cell, "t");
        } else if ("b".equals(cell.getAttribute("t"))) {
          value = "1".equals(value) ? "true" : "false";
        }
        row.set(column, value);
      }
      if (row.size() > 0) rows.add(row);
      if (rows.size() > 10001) throw new IOException("Workbook contains more than 10,000 rows.");
    }
    if (rows.isEmpty()) throw new IOException("The first worksheet is empty.");
    return rows;
  }

  private static byte[] readZipEntry(ZipInputStream zip, int maxBytes) throws IOException {
    ByteArrayOutputStream output = new ByteArrayOutputStream();
    byte[] buffer = new byte[8192];
    int count;
    while ((count = zip.read(buffer)) != -1) {
      output.write(buffer, 0, count);
      if (output.size() > maxBytes) throw new IOException("Workbook data is larger than the local parser limit.");
    }
    return output.toByteArray();
  }

  private static int discardZipEntry(ZipInputStream zip, int maxBytes) throws IOException {
    byte[] buffer = new byte[8192];
    int total = 0;
    int count;
    while ((count = zip.read(buffer)) != -1) {
      total += count;
      if (total > maxBytes) throw new IOException("Workbook expands beyond the local parser limit.");
    }
    return total;
  }

  private static Document parseXml(byte[] xml) throws Exception {
    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
    factory.setNamespaceAware(true);
    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
    factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
    factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
    factory.setExpandEntityReferences(false);
    factory.setXIncludeAware(false);
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
    return factory.newDocumentBuilder().parse(new ByteArrayInputStream(xml));
  }

  private static String textOfFirst(Element element, String tagName) {
    NodeList values = element.getElementsByTagNameNS("*", tagName);
    if (values.getLength() == 0) return "";
    return values.item(0).getTextContent();
  }

  private static String textContent(org.w3c.dom.Node node) {
    NodeList values = ((Element) node).getElementsByTagNameNS("*", "t");
    StringBuilder result = new StringBuilder();
    for (int i = 0; i < values.getLength(); i++) result.append(values.item(i).getTextContent());
    return result.toString();
  }

  private static int columnNumber(String cellReference) {
    int column = 0;
    for (int i = 0; i < cellReference.length(); i++) {
      char value = cellReference.charAt(i);
      if (value < 'A' || value > 'Z') break;
      column = column * 26 + (value - 'A' + 1);
    }
    return Math.max(0, column - 1);
  }

  private static String jsonRows(List<List<String>> rows) {
    StringBuilder output = new StringBuilder("[");
    for (int rowIndex = 0; rowIndex < rows.size(); rowIndex++) {
      if (rowIndex > 0) output.append(",");
      output.append("[");
      List<String> row = rows.get(rowIndex);
      for (int cellIndex = 0; cellIndex < row.size(); cellIndex++) {
        if (cellIndex > 0) output.append(",");
        output.append("\"").append(escape(row.get(cellIndex))).append("\"");
      }
      output.append("]");
    }
    return output.append("]").toString();
  }

  private static String stringField(String body, String key) {
    Pattern pattern = Pattern.compile("\"" + Pattern.quote(key) + "\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");
    Matcher matcher = pattern.matcher(body);
    return matcher.find() ? unescape(matcher.group(1)) : null;
  }

  private static String scalarField(String body, String key) {
    Pattern pattern = Pattern.compile("\"" + Pattern.quote(key) + "\"\\s*:\\s*(?:\"((?:\\\\.|[^\"\\\\])*)\"|(-?[0-9]+(?:\\.[0-9]+)?))");
    Matcher matcher = pattern.matcher(body);
    if (!matcher.find()) return null;
    return matcher.group(1) != null ? unescape(matcher.group(1)) : matcher.group(2);
  }

  private static String unescape(String value) {
    return value.replace("\\\"", "\"").replace("\\\\", "\\").replace("\\n", "\n").replace("\\r", "\r").replace("\\t", "\t");
  }

  private static String escape(String value) {
    StringBuilder escaped = new StringBuilder();
    for (int i = 0; i < value.length(); i++) {
      char character = value.charAt(i);
      if (character == '\\') escaped.append("\\\\");
      else if (character == '"') escaped.append("\\\"");
      else if (character == '\n') escaped.append("\\n");
      else if (character == '\r') escaped.append("\\r");
      else if (character == '\t') escaped.append("\\t");
      else if (character < 0x20) {
        String hex = Integer.toHexString(character);
        escaped.append("\\u");
        for (int padding = hex.length(); padding < 4; padding++) escaped.append('0');
        escaped.append(hex);
      } else escaped.append(character);
    }
    return escaped.toString();
  }

  private static boolean empty(String value) {
    return value == null || value.trim().isEmpty();
  }

  private static String validationError(String... fields) {
    StringBuilder missing = new StringBuilder("[");
    for (int i = 0; i < fields.length; i++) {
      if (i > 0) missing.append(",");
      missing.append("\"").append(escape(fields[i])).append("\"");
    }
    missing.append("]");
    return "{\"error\":\"validation_error\",\"message\":\"Complete the required fields and try again.\",\"missing\":" + missing + "}";
  }

  private static String error(String code, String message) {
    return "{\"error\":\"" + escape(code) + "\",\"message\":\"" + escape(message) + "\"}";
  }

  private static void addCors(Headers headers) {
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }

  private static void respondJson(HttpExchange exchange, int status, String body) throws IOException {
    respond(exchange, status, body, "application/json; charset=utf-8");
  }

  private static void respond(HttpExchange exchange, int status, String body, String contentType) throws IOException {
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().set("Content-Type", contentType);
    exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
    exchange.sendResponseHeaders(status, bytes.length);
    OutputStream output = exchange.getResponseBody();
    output.write(bytes);
    output.close();
  }
}
