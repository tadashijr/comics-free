package app.comicsfree.reader;

import java.io.*;
import java.nio.charset.Charset;
import java.security.*;
import java.util.*;
import java.util.zip.*;

/** Armazenamento e formatos. Java puro: roda igual no Android e no servidor de teste (dev/DevServer.java). */
public class Core {
    public static class Res {
        public final InputStream in; public final String mime; public final long len;
        Res(InputStream in, String mime, long len) { this.in = in; this.mime = mime; this.len = len; }
    }

    private final File books, covers, kv, dicts;
    private final List<String> pending = new ArrayList<String>();
    private final LinkedHashMap<String, ZipFile> zips = new LinkedHashMap<String, ZipFile>(8, .75f, true);
    private final Map<String, List<String>> pageCache = new HashMap<String, List<String>>();
    private ZipOutputStream zipOut; private String zipId;

    public Core(File root) {
        books = dir(root, "books"); covers = dir(root, "covers"); kv = dir(root, "kv"); dicts = dir(root, "dicts");
        File[] old = books.listFiles();
        if (old != null) for (File f : old) if (f.getName().endsWith(".tmp")) f.delete();
    }
    private static File dir(File p, String n) { File f = new File(p, n); f.mkdirs(); return f; }

    // ---------- importação ----------
    /** Copia o arquivo para o app. O id é o hash do conteúdo, então reimportar não duplica. */
    public void receive(String name, InputStream in) { receive(name, in, -1); }
    /** shownSize: tamanho informado à interface quando difere do arquivo gravado (pasta de imagens). */
    private void receive(String name, InputStream in, long shownSize) {
        File tmp = null;
        try {
            tmp = File.createTempFile("import", ".tmp", books);
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            long size = 0;
            OutputStream out = new BufferedOutputStream(new FileOutputStream(tmp), 1 << 16);
            try {
                byte[] b = new byte[1 << 16]; int n;
                while ((n = in.read(b)) > 0) { md.update(b, 0, n); out.write(b, 0, n); size += n; }
            } finally { out.close(); in.close(); }
            StringBuilder id = new StringBuilder();
            byte[] d = md.digest();
            for (int i = 0; i < 12; i++) id.append(String.format("%02x", d[i] & 255));
            File dst = new File(books, id.toString());
            boolean existed = dst.exists();
            if (existed) tmp.delete();
            else if (!tmp.renameTo(dst)) throw new IOException("não foi possível gravar");
            queue("{\"id\":" + q(id.toString()) + ",\"name\":" + q(name) + ",\"size\":" + (shownSize < 0 ? size : shownSize) + "}");
        } catch (Exception e) {
            if (tmp != null) tmp.delete();
            queue("{\"name\":" + q(name) + ",\"error\":" + q(msg(e)) + "}");
        }
    }
    public interface Opener { InputStream open(String id) throws Exception; }
    /** Um quadrinho achado na busca: arquivo único, ou pasta de imagens quando names != null. */
    public static class Pick { public String name; public List<String> ids = new ArrayList<String>(), names; long size; }

    /** Junta as imagens de uma pasta em um CBZ interno. Data fixa: a mesma pasta gera o mesmo id. */
    public void receive(Pick p, Opener o) {
        File tmp = null;
        try {
            if (p.names == null) { receive(p.name, o.open(p.ids.get(0))); return; }
            tmp = File.createTempFile("pages", ".tmp", books);
            ZipOutputStream z = new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(tmp), 1 << 16));
            try {
                z.setLevel(0);
                Set<String> used = new HashSet<String>();
                List<Integer> order = new ArrayList<Integer>();
                for (int i = 0; i < p.ids.size(); i++) order.add(i);
                final List<String> nm = p.names;
                Collections.sort(order, new Comparator<Integer>() { public int compare(Integer a, Integer b) { return NATURAL.compare(nm.get(a), nm.get(b)); } });
                byte[] b = new byte[1 << 16];
                for (int i : order) {
                    String n = nm.get(i);
                    while (!used.add(n)) n = "_" + n;
                    ZipEntry e = new ZipEntry(n); e.setTime(946684800000L); z.putNextEntry(e);
                    InputStream in = o.open(p.ids.get(i));
                    try { int k; while ((k = in.read(b)) > 0) z.write(b, 0, k); } finally { in.close(); }
                }
            } finally { z.close(); }
            receive(p.name, new FileInputStream(tmp), p.size);
        } catch (Exception e) { queue("{\"name\":" + q(p.name) + ",\"error\":" + q(msg(e)) + "}"); }
        finally { if (tmp != null) tmp.delete(); }
    }
    private void queue(String j) { synchronized (pending) { pending.add(j); } }

    // ---------- busca em pasta ----------
    public static class Entry {
        final String id, name; final boolean dir; final long size;
        public Entry(String id, String name, boolean dir, long size) { this.id = id; this.name = name; this.dir = dir; this.size = size; }
    }
    public interface Folder { List<Entry> list(String dirId) throws Exception; }
    private String found = "";
    private List<Pick> foundPicks = new ArrayList<Pick>();

    /** Lista os arquivos compatíveis da pasta e das subpastas. Uma subpasta ilegível não interrompe as demais. */
    public void scan(String root, String rootName, Folder folder) {
        List<Pick> ids = new ArrayList<Pick>();
        List<String> files = new ArrayList<String>(), others = new ArrayList<String>();
        Map<String, Integer> other = new TreeMap<String, Integer>();
        String error = "";
        ArrayDeque<String[]> todo = new ArrayDeque<String[]>();
        Set<String> seen = new HashSet<String>();
        todo.add(new String[]{root, ""});
        while (!todo.isEmpty() && ids.size() < 5000) {
            String[] d = todo.poll();
            if (!seen.add(d[0])) continue;
            List<Entry> l;
            try { l = folder.list(d[0]); }
            catch (Exception e) { error = "Não foi possível ler " + (d[1].isEmpty() ? "a pasta" : "“" + d[1] + "”") + ": " + msg(e); continue; }
            Pick imgs = new Pick(); imgs.names = new ArrayList<String>();
            int before = ids.size();
            for (Entry e : l) {
                if (e.id == null || e.name == null || e.name.startsWith(".")) continue;
                if (e.dir) { todo.add(new String[]{e.id, d[1] + e.name + "/"}); continue; }
                int dot = e.name.lastIndexOf('.');
                String x = dot < 0 ? "sem extensão" : e.name.substring(dot + 1).toLowerCase(Locale.ROOT);
                if (isPage(e.name)) { imgs.ids.add(e.id); imgs.names.add(e.name); imgs.size += e.size; continue; }
                if (!x.matches("cbr|cbz|epub|mobi|azw|azw3|prc|pdf|zip|rar")) { Integer k = other.get(x); other.put(x, k == null ? 1 : k + 1); continue; }
                files.add("{\"i\":" + ids.size() + ",\"name\":" + q(e.name) + ",\"dir\":" + q(d[1]) + ",\"size\":" + e.size + "}");
                Pick p = new Pick(); p.name = e.name; p.ids.add(e.id); ids.add(p);
            }
            if (imgs.ids.size() > 1) {
                String path = d[1].isEmpty() ? "" : d[1].substring(0, d[1].length() - 1);
                int cut = path.lastIndexOf('/');
                String own = path.isEmpty() ? rootName : path.substring(cut + 1);
                String parent = path.isEmpty() ? "" : cut < 0 ? rootName : path.substring(path.lastIndexOf('/', cut - 1) + 1, cut);
                // "Capítulo 3" sozinho não identifica a obra: inclui o nome da pasta de cima
                boolean generic = own.matches("(?i)(cap|ch|vol|ed|n[º°.]|#|\\d).{0,14}") && !parent.isEmpty();
                imgs.name = generic ? parent + " - " + own : own;
                // imagens ao lado de CBR/CBZ costumam ser só capas: aparecem desmarcadas
                files.add("{\"i\":" + ids.size() + ",\"name\":" + q(imgs.name) + ",\"dir\":" + q(cut < 0 ? "" : path.substring(0, cut + 1)) + ",\"size\":" + imgs.size
                    + ",\"pages\":" + imgs.ids.size() + ",\"off\":" + (ids.size() > before) + "}");
                ids.add(imgs);
            } else if (imgs.ids.size() == 1) { Integer k = other.get("imagem avulsa"); other.put("imagem avulsa", k == null ? 1 : k + 1); }
        }
        for (Map.Entry<String, Integer> e : other.entrySet()) others.add(q(e.getKey()) + ":" + e.getValue());
        synchronized (pending) {
            foundPicks = ids;
            found = "{\"files\":[" + join(files) + "],\"other\":{" + join(others) + "},\"error\":" + q(error) + "}";
        }
    }
    /** Itens escolhidos na lista, a partir dos índices separados por vírgula. */
    public List<Pick> chosen(String idx) {
        List<Pick> l = new ArrayList<Pick>();
        synchronized (pending) { for (String x : idx.split(",")) { int n = Integer.parseInt(x); if (n >= 0 && n < foundPicks.size()) l.add(foundPicks.get(n)); } }
        return l;
    }

    // ---------- chamadas vindas da interface ----------
    public String call(String m, String a, String b, String c) {
        try {
            if (m.equals("pending")) {
                synchronized (pending) { String s = join(pending); pending.clear(); return "[" + s + "]"; }
            }
            if (m.equals("found")) synchronized (pending) { String s = found; found = ""; return s; }
            if (m.equals("get")) { File f = kvFile(a); return f.exists() ? text(new FileInputStream(f)) : ""; }
            if (m.equals("put")) { write(kvFile(a), b.getBytes("UTF-8")); return "ok"; }
            if (m.equals("info")) return info(id(a));
            if (m.equals("cover")) { write(new File(covers, id(a)), Base64.getDecoder().decode(b)); return "ok"; }
            if (m.equals("delete")) {
                closeZip(id(a));
                new File(books, a).delete(); new File(covers, a).delete(); kvFile("notes_" + a).delete();
                return "ok";
            }
            if (m.equals("zipBegin")) {
                abortZip();
                zipId = id(a);
                zipOut = new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(new File(books, zipId + ".tmp")), 1 << 16));
                zipOut.setLevel(0); // imagens já são comprimidas
                return "ok";
            }
            if (m.equals("zipEntry")) { zipOut.putNextEntry(new ZipEntry(a)); return "ok"; }
            if (m.equals("zipData")) { zipOut.write(Base64.getDecoder().decode(a)); return "ok"; }
            if (m.equals("zipAbort")) { abortZip(); return "ok"; }
            if (m.equals("zipEnd")) {
                zipOut.close(); zipOut = null;
                closeZip(zipId);
                if (!new File(books, zipId + ".tmp").renameTo(new File(books, zipId))) throw new IOException("falha ao gravar");
                return "ok";
            }
            if (m.equals("dictImport")) return dictImport(id(a), b);
            if (m.equals("dictList")) return dictList();
            if (m.equals("dictDelete")) { rm(new File(dicts, id(a))); loaded.remove(a); return "ok"; }
            if (m.equals("dictLookup")) return dictLookup(a);
            return "!método desconhecido: " + m;
        } catch (Exception e) { return "!" + msg(e); }
    }
    private void abortZip() {
        if (zipOut != null) { try { zipOut.close(); } catch (Exception e) { /* parcial */ } zipOut = null; }
        if (zipId != null) new File(books, zipId + ".tmp").delete();
    }

    // ---------- conteúdo servido à interface ----------
    public Res open(String path) throws IOException {
        String[] p = path.split("/");
        if (p.length == 3 && p[1].equals("file")) return file(new File(books, id(p[2])), "application/octet-stream");
        if (p.length == 5 && p[1].equals("range")) { // trecho do arquivo, para o leitor de PDF
            RandomAccessFile r = new RandomAccessFile(new File(books, id(p[2])), "r");
            try {
                long a = Long.parseLong(p[3]), b = Math.min(Long.parseLong(p[4]), r.length());
                if (a < 0 || b < a || b - a > 64 << 20) return null;
                byte[] d = new byte[(int) (b - a)]; r.seek(a); r.readFully(d);
                return new Res(new ByteArrayInputStream(d), "application/octet-stream", d.length);
            } finally { r.close(); }
        }
        if (p.length == 3 && p[1].equals("cover")) return file(new File(covers, id(p[2])), "image/jpeg");
        if (p.length == 4 && p[1].equals("page")) {
            List<String> names = pages(id(p[2]));
            int i = Integer.parseInt(p[3]);
            if (i < 0 || i >= names.size()) return null;
            ZipFile z = zip(p[2]);
            ZipEntry e = z.getEntry(names.get(i));
            return new Res(z.getInputStream(e), mime(names.get(i)), e.getSize());
        }
        return null;
    }
    private static Res file(File f, String mime) throws IOException {
        return f.exists() ? new Res(new BufferedInputStream(new FileInputStream(f), 1 << 16), mime, f.length()) : null;
    }

    private String info(String id) throws IOException {
        File f = new File(books, id);
        byte[] h = new byte[80];
        InputStream in = new FileInputStream(f);
        int n = 0, r; while (n < 80 && (r = in.read(h, n, 80 - n)) > 0) n += r;
        in.close();
        String s = new String(h, "ISO-8859-1");
        if (s.startsWith("Rar!\u001a\u0007")) return "{\"kind\":\"rar\"}";
        if (s.contains("%PDF-")) return "{\"kind\":\"pdf\",\"size\":" + f.length() + "}";
        if (s.startsWith("7z\u00bc\u00af")) return bad("CB7 (7-Zip) não é suportado nesta versão.");
        if (s.startsWith("BOOKMOBI", 60)) return mobiDrm(f, h) ? bad("Livro protegido por DRM. O Comics Free só abre arquivos sem proteção.") : "{\"kind\":\"mobi\"}";
        if (!s.startsWith("PK")) return bad("Formato não reconhecido. Use CBR, CBZ, EPUB, MOBI ou PDF.");
        ZipFile z;
        try { z = zip(id); } catch (IOException e) { return bad("Arquivo corrompido ou incompleto."); }
        if (z.getEntry("META-INF/container.xml") != null) {
            boolean drm = z.getEntry("META-INF/rights.xml") != null || z.getEntry("META-INF/license.lcpl") != null || z.getEntry("META-INF/sinf.xml") != null;
            return drm ? bad("Livro protegido por DRM. O Comics Free só abre arquivos sem proteção.") : "{\"kind\":\"epub\"}";
        }
        List<String> names = pages(id);
        if (names.isEmpty()) return bad("Nenhuma imagem encontrada no arquivo.");
        String ci = "";
        for (Enumeration<? extends ZipEntry> en = z.entries(); en.hasMoreElements();) {
            ZipEntry e = en.nextElement();
            String nm = e.getName();
            if (nm.substring(nm.lastIndexOf('/') + 1).equalsIgnoreCase("ComicInfo.xml") && e.getSize() < 1 << 20) ci = text(z.getInputStream(e));
        }
        return "{\"kind\":\"cbz\",\"pages\":" + names.size() + ",\"comicInfo\":" + q(ci) + "}";
    }
    private static String bad(String m) { return "{\"error\":" + q(m) + "}"; }
    private static boolean mobiDrm(File f, byte[] h) throws IOException {
        RandomAccessFile r = new RandomAccessFile(f, "r");
        try { r.seek(78); long off = r.readInt() & 0xffffffffL; r.seek(off + 12); return r.readUnsignedShort() != 0; }
        finally { r.close(); }
    }

    private synchronized ZipFile zip(String id) throws IOException {
        ZipFile z = zips.get(id);
        if (z != null) return z;
        File f = new File(books, id);
        try { z = new ZipFile(f); }
        catch (IllegalArgumentException e) { z = new ZipFile(f, Charset.forName("ISO-8859-1")); }
        catch (ZipException e) { z = new ZipFile(f, Charset.forName("ISO-8859-1")); }
        zips.put(id, z);
        if (zips.size() > 3) { String k = zips.keySet().iterator().next(); closeZip(k); }
        return z;
    }
    private synchronized void closeZip(String id) {
        pageCache.remove(id);
        ZipFile z = zips.remove(id);
        if (z != null) try { z.close(); } catch (IOException e) { /* já fechado */ }
    }
    private synchronized List<String> pages(String id) throws IOException {
        List<String> l = pageCache.get(id);
        if (l != null) return l;
        l = new ArrayList<String>();
        for (Enumeration<? extends ZipEntry> en = zip(id).entries(); en.hasMoreElements();) {
            ZipEntry e = en.nextElement();
            if (!e.isDirectory() && isPage(e.getName())) l.add(e.getName());
        }
        Collections.sort(l, NATURAL);
        pageCache.put(id, l);
        return l;
    }
    public static boolean isPage(String n) {
        String base = n.substring(n.lastIndexOf('/') + 1);
        return !base.startsWith(".") && !n.startsWith("__MACOSX") && mime(n) != null;
    }
    static String mime(String n) {
        n = n.toLowerCase(Locale.ROOT);
        if (n.endsWith(".jpg") || n.endsWith(".jpeg") || n.endsWith(".jfif")) return "image/jpeg";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".gif")) return "image/gif";
        if (n.endsWith(".avif")) return "image/avif";
        if (n.endsWith(".bmp")) return "image/bmp";
        return null;
    }
    /** "pag2" vem antes de "pag10". */
    static final Comparator<String> NATURAL = new Comparator<String>() {
        public int compare(String a, String b) {
            int i = 0, j = 0;
            while (i < a.length() && j < b.length()) {
                char x = a.charAt(i), y = b.charAt(j);
                if (dg(x) && dg(y)) {
                    int s = i, t = j;
                    while (i < a.length() && dg(a.charAt(i))) i++;
                    while (j < b.length() && dg(b.charAt(j))) j++;
                    String n = a.substring(s, i).replaceFirst("^0+", ""), m = b.substring(t, j).replaceFirst("^0+", "");
                    if (n.length() != m.length()) return n.length() - m.length();
                    int c = n.compareTo(m);
                    if (c != 0) return c;
                } else {
                    int c = Character.toLowerCase(x) - Character.toLowerCase(y);
                    if (c != 0) return c;
                    i++; j++;
                }
            }
            int c = (a.length() - i) - (b.length() - j);
            return c != 0 ? c : a.compareTo(b);
        }
        private boolean dg(char c) { return c >= '0' && c <= '9'; }
    };

    // ---------- dicionários StarDict (offline) ----------
    private static class Dict { Map<String, long[]> idx = new HashMap<String, long[]>(); String types = ""; File data; }
    private final Map<String, Dict> loaded = new HashMap<String, Dict>();

    /** Recebe um .zip já importado que contém .ifo, .idx e .dict/.dict.dz. */
    private String dictImport(String id, String name) throws IOException {
        File out = dir(dicts, id);
        boolean ok = false;
        try {
            ZipFile z = zip(id);
            boolean ifo = false, idx = false, dict = false;
            for (Enumeration<? extends ZipEntry> en = z.entries(); en.hasMoreElements();) {
                ZipEntry e = en.nextElement();
                String n = e.getName().toLowerCase(Locale.ROOT);
                InputStream in = z.getInputStream(e);
                if (n.endsWith(".ifo")) { copy(in, new File(out, "ifo")); ifo = true; }
                else if (n.endsWith(".idx")) { copy(in, new File(out, "idx")); idx = true; }
                else if (n.endsWith(".idx.gz")) { copy(new GZIPInputStream(in), new File(out, "idx")); idx = true; }
                else if (n.endsWith(".dict")) { copy(in, new File(out, "dict")); dict = true; }
                else if (n.endsWith(".dict.dz")) { copy(new GZIPInputStream(in), new File(out, "dict")); dict = true; }
            }
            if (!ifo || !idx || !dict) throw new IOException("O .zip precisa conter os arquivos .ifo, .idx e .dict de um dicionário StarDict.");
            load(id);
            ok = true;
            return "ok";
        } finally {
            closeZip(id); new File(books, id).delete();
            if (!ok) rm(out);
        }
    }
    private static Map<String, String> ifo(File d) throws IOException {
        Map<String, String> m = new HashMap<String, String>();
        for (String l : text(new FileInputStream(new File(d, "ifo"))).split("\r?\n")) {
            int i = l.indexOf('='); if (i > 0) m.put(l.substring(0, i).trim(), l.substring(i + 1).trim());
        }
        return m;
    }
    private String dictList() throws IOException {
        List<String> l = new ArrayList<String>();
        File[] ds = dicts.listFiles();
        if (ds != null) for (File d : ds) if (new File(d, "ifo").exists()) {
            Map<String, String> m = ifo(d);
            l.add("{\"id\":" + q(d.getName()) + ",\"name\":" + q(m.get("bookname")) + ",\"words\":" + q(m.get("wordcount")) + "}");
        }
        return "[" + join(l) + "]";
    }
    private synchronized Dict load(String id) throws IOException {
        Dict d = loaded.get(id);
        if (d != null) return d;
        d = new Dict();
        File dir = new File(dicts, id);
        Map<String, String> m = ifo(dir);
        if ("64".equals(m.get("idxoffsetbits"))) throw new IOException("StarDict com índice de 64 bits não é suportado.");
        if (m.get("sametypesequence") != null) d.types = m.get("sametypesequence");
        d.data = new File(dir, "dict");
        byte[] b = bytes(new FileInputStream(new File(dir, "idx")));
        for (int i = 0; i < b.length;) {
            int e = i; while (e < b.length && b[e] != 0) e++;
            if (e + 8 >= b.length) break;
            String w = new String(b, i, e - i, "UTF-8").toLowerCase(Locale.ROOT);
            long[] prev = d.idx.get(w);
            int k = prev == null ? 0 : prev.length;
            long[] now = prev == null ? new long[2] : Arrays.copyOf(prev, k + 2);
            now[k] = u32(b, e + 1); now[k + 1] = u32(b, e + 5);
            d.idx.put(w, now);
            i = e + 9;
        }
        loaded.put(id, d);
        return d;
    }
    private static long u32(byte[] b, int i) { return (b[i] & 255L) << 24 | (b[i + 1] & 255L) << 16 | (b[i + 2] & 255L) << 8 | (b[i + 3] & 255L); }

    /** Formas a tentar: a palavra e reduções simples de plural em português e inglês. */
    static List<String> forms(String w) {
        w = w.toLowerCase(Locale.ROOT).trim();
        LinkedHashSet<String> s = new LinkedHashSet<String>();
        s.add(w);
        String[][] r = {{"ões", "ão"}, {"ães", "ão"}, {"ais", "al"}, {"éis", "el"}, {"óis", "ol"}, {"ns", "m"}, {"ies", "y"}, {"es", ""}, {"s", ""}, {"ing", ""}, {"ed", ""}};
        for (String[] x : r) if (w.endsWith(x[0]) && w.length() > x[0].length() + 1) s.add(w.substring(0, w.length() - x[0].length()) + x[1]);
        return new ArrayList<String>(s);
    }
    private String dictLookup(String word) throws IOException {
        List<String> out = new ArrayList<String>();
        File[] ds = dicts.listFiles();
        if (ds != null) for (File f : ds) {
            if (!new File(f, "ifo").exists()) continue;
            Dict d = load(f.getName());
            for (String w : forms(word)) {
                long[] hit = d.idx.get(w);
                if (hit == null) continue;
                RandomAccessFile r = new RandomAccessFile(d.data, "r");
                try {
                    for (int i = 0; i < hit.length; i += 2) {
                        byte[] b = new byte[(int) Math.min(hit[i + 1], 1 << 18)];
                        r.seek(hit[i]); r.readFully(b);
                        String t; boolean html;
                        if (d.types.isEmpty()) { int e = 1; while (e < b.length && b[e] != 0) e++; t = new String(b, 1, Math.max(0, e - 1), "UTF-8"); html = b[0] == 'h' || b[0] == 'x' || b[0] == 'g'; }
                        else { t = new String(b, "UTF-8").replace('\0', '\n'); html = "hxg".indexOf(d.types.charAt(0)) >= 0; }
                        out.add("{\"dict\":" + q(ifo(f).get("bookname")) + ",\"word\":" + q(w) + ",\"html\":" + html + ",\"text\":" + q(t) + "}");
                    }
                } finally { r.close(); }
                break;
            }
        }
        return "[" + join(out) + "]";
    }

    // ---------- utilidades ----------
    private static String id(String s) { if (!s.matches("[0-9a-f]{24}")) throw new IllegalArgumentException("id inválido"); return s; }
    private File kvFile(String k) { if (!k.matches("[a-z0-9_]{1,60}")) throw new IllegalArgumentException("chave inválida"); return new File(kv, k + ".json"); }
    private static synchronized void write(File f, byte[] b) throws IOException {
        File t = new File(f.getPath() + ".new");
        FileOutputStream o = new FileOutputStream(t);
        try { o.write(b); o.getFD().sync(); } finally { o.close(); }
        if (!t.renameTo(f)) throw new IOException("falha ao gravar");
    }
    static byte[] bytes(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[1 << 14]; int n;
        try { while ((n = in.read(b)) > 0) o.write(b, 0, n); } finally { in.close(); }
        return o.toByteArray();
    }
    static String text(InputStream in) throws IOException { return new String(bytes(in), "UTF-8"); }
    private static void copy(InputStream in, File f) throws IOException {
        OutputStream o = new BufferedOutputStream(new FileOutputStream(f)); byte[] b = new byte[1 << 14]; int n;
        try { while ((n = in.read(b)) > 0) o.write(b, 0, n); } finally { o.close(); in.close(); }
    }
    private static void rm(File d) { File[] l = d.listFiles(); if (l != null) for (File f : l) f.delete(); d.delete(); }
    private static String msg(Exception e) {
        String m = String.valueOf(e.getMessage());
        if (m.contains("ENOSPC") || m.contains("No space")) return "Sem espaço livre no aparelho.";
        return e.getMessage() == null ? e.getClass().getSimpleName() : m;
    }
    private static String join(List<String> l) { StringBuilder s = new StringBuilder(); for (String x : l) { if (s.length() > 0) s.append(','); s.append(x); } return s.toString(); }
    public static String q(String s) {
        if (s == null) return "\"\"";
        StringBuilder o = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') o.append('\\').append(c);
            else if (c < 32 || c == '\u2028' || c == '\u2029') o.append(String.format("\\u%04x", (int) c));
            else o.append(c);
        }
        return o.append('"').toString();
    }
}
