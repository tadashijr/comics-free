import app.comicsfree.reader.Core;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.concurrent.Executors;

/** Serve a interface no PC usando o mesmo Core do APK. Uso: DevServer <porta> <web> <dados> */
public class DevServer {
    public static void main(String[] a) throws Exception {
        final Core core = new Core(new File(a[2]));
        final Path web = Paths.get(a[1]);
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", Integer.parseInt(a[0])), 0);
        s.setExecutor(Executors.newFixedThreadPool(8));
        s.createContext("/", x -> {
            String p = x.getRequestURI().getPath();
            try (OutputStream o = x.getResponseBody()) {
                if (p.equals("/__call")) {
                    DataInputStream in = new DataInputStream(x.getRequestBody());
                    String[] v = new String(in.readAllBytes(), "UTF-8").split("\u0002", -1);
                    byte[] r = core.call(v[0], v[1], v[2], v[3]).getBytes("UTF-8");
                    x.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
                    x.sendResponseHeaders(200, r.length == 0 ? -1 : r.length); o.write(r); return;
                }
                if (p.equals("/__import")) {
                    core.receive(URLDecoder.decode(x.getRequestURI().getRawQuery(), "UTF-8"), x.getRequestBody());
                    x.sendResponseHeaders(204, -1); return;
                }
                if (p.equals("/__scan")) { // equivale ao seletor de pasta do Android, em disco
                    String root = URLDecoder.decode(x.getRequestURI().getRawQuery(), "UTF-8");
                    core.scan(root, new File(root).getName(), dir -> {
                        File[] fs = new File(dir).listFiles();
                        if (fs == null) throw new IOException("sem permissão");
                        java.util.List<Core.Entry> l = new java.util.ArrayList<>();
                        for (File f : fs) l.add(new Core.Entry(f.getPath(), f.getName(), f.isDirectory() || f.getName().equals("bloqueada"), f.length()));
                        return l;
                    });
                    x.sendResponseHeaders(204, -1); return;
                }
                if (p.equals("/__alarm")) { // ?agora em ms -> próximo;títulos devidos nesse horário
                    String d = core.call("get", "plans", "", ""); java.util.TimeZone tz = java.util.TimeZone.getTimeZone("America/Sao_Paulo");
                    long n = app.comicsfree.reader.Reminders.next(d, Long.parseLong(x.getRequestURI().getRawQuery()), tz); StringBuilder al = new StringBuilder("" + n);
                    if (n > 0) for (app.comicsfree.reader.Reminders.R r : app.comicsfree.reader.Reminders.due(d, n, tz)) al.append(";").append(r.title).append(";").append(r.text);
                    byte[] b = al.toString().getBytes("UTF-8"); x.sendResponseHeaders(200, b.length); o.write(b); return;
                }
                if (p.equals("/__take")) {
                    for (Core.Pick f : core.chosen(x.getRequestURI().getRawQuery())) core.receive(f, FileInputStream::new);
                    x.sendResponseHeaders(204, -1); return;
                }
                Core.Res r = core.open(p);
                if (r != null) {
                    x.getResponseHeaders().set("Content-Type", r.mime);
                    x.sendResponseHeaders(200, r.len > 0 ? r.len : 0); r.in.transferTo(o); r.in.close(); return;
                }
                Path f = web.resolve(p.equals("/") ? "index.html" : p.substring(1));
                if (!Files.isRegularFile(f)) { x.sendResponseHeaders(404, -1); return; }
                String n = f.toString();
                x.getResponseHeaders().set("Content-Type", n.endsWith(".html") ? "text/html; charset=utf-8" : n.endsWith(".js") ? "text/javascript" : n.endsWith(".css") ? "text/css" : "application/octet-stream");
                byte[] b = Files.readAllBytes(f); x.sendResponseHeaders(200, b.length); o.write(b);
            } catch (Exception e) { try { x.sendResponseHeaders(500, -1); } catch (Exception i) { } }
        });
        s.start(); System.out.println("http://127.0.0.1:" + a[0]);
    }
}
