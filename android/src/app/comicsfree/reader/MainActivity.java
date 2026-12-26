package app.comicsfree.reader;

import android.app.Activity;
import android.content.*;
import android.content.pm.ApplicationInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.media.AudioManager;
import android.os.*;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.speech.tts.*;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.*;
import java.util.*;

public class MainActivity extends Activity {
    private static final String HOST = "localhost", ORIGIN = "https://localhost/";
    private static final int PICK = 1, SAVE = 2, FOLDER = 3;
    private static volatile Uri foundTree;
    private static final int EDGE = View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
    private static Core core;
    private Web web;
    private FrameLayout root;
    private boolean immersive;
    private volatile boolean reading;
    private volatile String toOpen = "";
    private String toSave;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (core == null) core = new Core(getFilesDir());
        getWindow().setStatusBarColor(0xFF101820);
        getWindow().setNavigationBarColor(0xFF101820);
        web = new Web(this);
        web.setBackgroundColor(0xFF101820);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient());
        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF101820);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        // O app desenha na tela toda e recua por conta própria: na biblioteca, das barras do sistema; na leitura, só do teclado.
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            public WindowInsets onApplyWindowInsets(View v, WindowInsets i) {
                int b = i.getSystemWindowInsetBottom();
                if (immersive) root.setPadding(0, 0, 0, b);
                else root.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), b);
                web.post(new Runnable() { public void run() { cutout(); } });
                return i.consumeSystemWindowInsets();
            }
        });
        getWindow().getDecorView().setSystemUiVisibility(EDGE);
        setContentView(root);
        web.addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            public void onLayoutChange(View v, int l, int t, int r, int b, int ol, int ot, int or, int ob) { cutout(); }
        });
        web.loadUrl(ORIGIN + "index.html");
        if (b == null) incoming(getIntent());
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); incoming(i); }
    @Override protected void onPause() { js("window.appPause&&appPause()"); super.onPause(); }
    @Override protected void onDestroy() { if (tts != null) tts.shutdown(); web.destroy(); super.onDestroy(); }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.appBack?appBack():false", new ValueCallback<String>() {
            public void onReceiveValue(String v) { if (!"true".equals(v)) moveTaskToBack(true); }
        });
    }
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (reading && (k == KeyEvent.KEYCODE_VOLUME_DOWN || k == KeyEvent.KEYCODE_VOLUME_UP)) {
            if (e.getAction() == KeyEvent.ACTION_DOWN) js("window.appTurn&&appTurn(" + (k == KeyEvent.KEYCODE_VOLUME_DOWN ? 1 : -1) + ")");
            return true;
        }
        return super.dispatchKeyEvent(e);
    }
    /** Quanto a câmera invade a área do app, em pixels CSS. getDisplayCutout é da API 28; o jar de compilação é o 23. */
    private volatile String insets = "0,0,0,0";
    private void cutout() {
        int[] s = new int[4], at = new int[2];
        try {
            if (web.getRootWindowInsets() == null) return;
            Object c = WindowInsets.class.getMethod("getDisplayCutout").invoke(web.getRootWindowInsets());
            if (c != null) { String[] n = {"Top", "Right", "Bottom", "Left"}; for (int i = 0; i < 4; i++) s[i] = (Integer) c.getClass().getMethod("getSafeInset" + n[i]).invoke(c); }
        } catch (Exception e) { return; } // Android 8: sem recorte
        web.getLocationInWindow(at);
        View d = getWindow().getDecorView();
        float k = getResources().getDisplayMetrics().density;
        int[] p = {s[0] - at[1], s[1] - (d.getWidth() - at[0] - web.getWidth()), s[2] - (d.getHeight() - at[1] - web.getHeight()), s[3] - at[0]};
        StringBuilder o = new StringBuilder();
        for (int i = 0; i < 4; i++) { if (i > 0) o.append(','); o.append(Math.round(Math.max(0, p[i]) / k)); }
        if (o.toString().equals(insets)) return;
        insets = o.toString();
        js("window.appInsets&&appInsets('" + insets + "')");
    }
    private void js(final String code) {
        runOnUiThread(new Runnable() { public void run() { if (web != null) web.evaluateJavascript(code, null); } });
    }

    // ---------- arquivos ----------
    private void incoming(Intent i) {
        if (i == null) return;
        if (i.getStringExtra("open") != null) { toOpen = i.getStringExtra("open"); js("window.appOpen&&appOpen()"); return; }
        List<Uri> l = new ArrayList<Uri>();
        if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null) l.add(i.getData());
        if (Intent.ACTION_SEND.equals(i.getAction())) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) l.add(u); }
        if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) { List<Uri> m = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (m != null) l.addAll(m); }
        if (!l.isEmpty()) receive(l);
    }

    /** Percorre a pasta escolhida e as subpastas, sem copiar nada ainda. A varredura em si fica em Core.scan. */
    private void scan(final Uri tree) {
        js("window.appScanning&&appScanning()");
        new Thread() { public void run() {
            final String root = DocumentsContract.getTreeDocumentId(tree);
            core.scan(root, name(DocumentsContract.buildDocumentUriUsingTree(tree, root)), new Core.Folder() {
                public List<Core.Entry> list(String dir) throws Exception {
                    List<Core.Entry> l = new ArrayList<Core.Entry>();
                    Cursor c = getContentResolver().query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, dir), new String[]{
                        DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                        DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE}, null, null, null);
                    if (c == null) throw new IOException("o Android não respondeu");
                    try {
                        while (c.moveToNext()) l.add(new Core.Entry(c.getString(0), c.getString(1),
                            DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2)), c.isNull(3) ? 0 : c.getLong(3)));
                    } finally { c.close(); }
                    return l;
                }
            });
            foundTree = tree;
            js("window.appFound&&appFound()");
        } }.start();
    }
    private void receive(final List<Uri> uris) {
        final List<Core.Pick> l = new ArrayList<Core.Pick>();
        Core.Pick imgs = new Core.Pick(); imgs.names = new ArrayList<String>();
        for (Uri u : uris) {
            String n = name(u);
            if (Core.isPage(n)) { imgs.ids.add(u.toString()); imgs.names.add(n); continue; }
            Core.Pick p = new Core.Pick(); p.name = n; p.ids.add(u.toString()); l.add(p);
        }
        // imagens escolhidas juntas formam um único quadrinho
        if (!imgs.ids.isEmpty()) { imgs.name = "Imagens " + imgs.names.get(0).replaceFirst("\\.[^.]*$", ""); l.add(imgs); }
        take(l, new Core.Opener() { public InputStream open(String id) throws Exception { return stream(Uri.parse(id)); } });
    }
    private void take(final List<Core.Pick> l, final Core.Opener o) {
        js("window.appImporting&&appImporting(" + l.size() + ")");
        new Thread() { public void run() {
            for (Core.Pick p : l) { core.receive(p, o); js("window.appImported&&appImported()"); }
        } }.start();
    }
    private InputStream stream(Uri u) throws Exception {
        InputStream in = getContentResolver().openInputStream(u);
        if (in == null) throw new IOException("O Android não abriu o arquivo.");
        return in;
    }
    private String name(Uri u) {
        try {
            Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null) try { if (c.moveToFirst() && c.getString(0) != null) return c.getString(0); } finally { c.close(); }
        } catch (Exception e) { /* usa o caminho */ }
        String p = u.getLastPathSegment();
        return p == null ? "arquivo" : p.substring(p.lastIndexOf('/') + 1);
    }
    @Override protected void onActivityResult(int rq, int rs, Intent d) {
        super.onActivityResult(rq, rs, d);
        if (rs != RESULT_OK || d == null) return;
        if (rq == PICK) {
            List<Uri> l = new ArrayList<Uri>();
            ClipData c = d.getClipData();
            if (c != null) for (int i = 0; i < c.getItemCount(); i++) l.add(c.getItemAt(i).getUri());
            else if (d.getData() != null) l.add(d.getData());
            receive(l);
        } else if (rq == FOLDER && d.getData() != null) {
            scan(d.getData());
        } else if (rq == SAVE && toSave != null) {
            try {
                OutputStream o = getContentResolver().openOutputStream(d.getData());
                try { o.write(toSave.getBytes("UTF-8")); } finally { o.close(); }
                toast("Notas salvas");
            } catch (Exception e) { toast("Não foi possível salvar: " + e.getMessage()); }
            toSave = null;
        }
    }
    private void toast(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }

    // ---------- ponte com a interface ----------
    private class Bridge {
        @JavascriptInterface public String call(final String m, final String a, final String b, final String c) {
            if (m.equals("insets")) return insets;
            if (m.equals("opened")) { String o = toOpen; toOpen = ""; return o; }
            if (m.equals("plans")) { String r = core.call("put", "plans", a, ""); ReminderReceiver.schedule(getApplicationContext()); return r; }
            if (!m.startsWith("ui.")) return core.call(m, a, b, c);
            runOnUiThread(new Runnable() { public void run() {
                try { ui(m, a, b, c); } catch (ActivityNotFoundException e) { toast("Nenhum aplicativo compatível instalado"); } catch (RuntimeException e) { toast("Não foi possível concluir. Se as notas forem longas, use Salvar em Markdown."); }
            } });
            return "ok";
        }
    }
    private void ui(String m, String a, String b, String c) {
        if (m.equals("ui.pick")) {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            startActivityForResult(i, PICK);
        } else if (m.equals("ui.folder")) {
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), FOLDER);
        } else if (m.equals("ui.take")) { // a = índices escolhidos, separados por vírgula
            final Uri tree = foundTree;
            take(core.chosen(a), new Core.Opener() {
                public InputStream open(String id) throws Exception { return stream(DocumentsContract.buildDocumentUriUsingTree(tree, id)); }
            });
        } else if (m.equals("ui.save")) {
            toSave = b;
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/markdown").putExtra(Intent.EXTRA_TITLE, a), SAVE);
        } else if (m.equals("ui.share")) {
            startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, a).putExtra(Intent.EXTRA_TEXT, b), "Compartilhar notas"));
        } else if (m.equals("ui.copy")) {
            ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Comics Free", a));
        } else if (m.equals("ui.define")) {
            startActivity(Intent.createChooser(new Intent(Intent.ACTION_PROCESS_TEXT).setType("text/plain").putExtra(Intent.EXTRA_PROCESS_TEXT, a).putExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, true), "Consultar em"));
        } else if (m.equals("ui.translate")) {
            Intent i = new Intent(Intent.ACTION_PROCESS_TEXT).setType("text/plain").putExtra(Intent.EXTRA_PROCESS_TEXT, a).putExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, true);
            try { startActivity(new Intent(i).setPackage("com.google.android.apps.translate")); }
            catch (ActivityNotFoundException e) { startActivity(Intent.createChooser(i, "Traduzir com")); }
        } else if (m.equals("ui.speak")) {
            String[] o = c.split("\\|");
            speak(a, b, o[0], Float.parseFloat(o[1]), o[2].equals("1"));
        } else if (m.equals("ui.speakStop")) {
            waiting = null;
            if (tts != null) tts.stop();
            ((AudioManager) getSystemService(AUDIO_SERVICE)).abandonAudioFocus(focus);
        } else if (m.equals("ui.notify")) { // a = "ask" ou "test"
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(NOTIFY) != android.content.pm.PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{NOTIFY}, a.equals("test") ? 6 : 5);
            else notified(a.equals("test"));
        } else if (m.equals("ui.notifySettings")) {
            startActivity(new Intent("android.settings.APP_NOTIFICATION_SETTINGS").putExtra("android.provider.extra.APP_PACKAGE", getPackageName()));
        } else if (m.equals("ui.voiceData")) {
            startActivity(new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA));
        } else if (m.equals("ui.reading")) {
            reading = a.equals("1");
            if (reading) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else if (m.equals("ui.bars")) { // a = cor #rrggbb, b = "hide" | "light" | "dark"
            int col = Color.parseColor(a), v = EDGE;
            immersive = b.equals("hide");
            root.setBackgroundColor(col); web.setBackgroundColor(col);
            getWindow().setStatusBarColor(col); getWindow().setNavigationBarColor(col);
            if (immersive) v |= View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
            else if (b.equals("light")) v |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | 0x10 /* LIGHT_NAVIGATION_BAR, API 26 */;
            getWindow().getDecorView().setSystemUiVisibility(v);
            root.requestApplyInsets();
        }
    }

    private static final String NOTIFY = "android.permission.POST_NOTIFICATIONS";
    private void notified(boolean test) {
        boolean ok = ReminderReceiver.allowed(this);
        js("window.appNotify&&appNotify(" + ok + ")");
        if (ok && test) ReminderReceiver.show(this, "teste", "teste do lembrete", "É assim que o aviso aparece no horário do seu plano.");
    }
    @Override public void onRequestPermissionsResult(int rq, String[] p, int[] g) { if (rq == 5 || rq == 6) notified(rq == 6); }

    // ---------- leitura em voz alta, com o sintetizador do Android ----------
    private TextToSpeech tts;
    private boolean ttsReady;
    private String ttsLang = "";
    private Runnable waiting;
    private final AudioManager.OnAudioFocusChangeListener focus = new AudioManager.OnAudioFocusChangeListener() {
        public void onAudioFocusChange(int f) { // ligação ou outro app com som: pausa
            if (f == AudioManager.AUDIOFOCUS_LOSS || f == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) { if (tts != null) tts.stop(); speech("lost", ""); }
        }
    };
    private void speech(String ev, String id) { js("window.appSpeech&&appSpeech(" + Core.q(ev) + "," + Core.q(id) + ")"); }

    private void speak(final String text, final String id, final String lang, final float rate, final boolean flush) {
        if (!ttsReady) {
            waiting = new Runnable() { public void run() { speak(text, id, lang, rate, flush); } };
            if (tts == null) tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
                public void onInit(final int st) { runOnUiThread(new Runnable() { public void run() {
                    if (st != TextToSpeech.SUCCESS) { if (tts != null) tts.shutdown(); tts = null; waiting = null; speech("novoice", ""); return; }
                    ttsReady = true;
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        public void onStart(String u) { speech("start", u); }
                        public void onDone(String u) { speech("done", u); }
                        public void onError(String u) { speech("error", u); }
                    });
                    Runnable w = waiting; waiting = null;
                    if (w != null) w.run();
                } }); }
            });
            return;
        }
        if (!lang.equals(ttsLang)) {
            int r = tts.setLanguage(Locale.forLanguageTag(lang));
            if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) { ttsLang = ""; speech("novoice", ""); return; }
            ttsLang = lang;
            if (!offlineVoice(Locale.forLanguageTag(lang))) speech("online", "");
        }
        if (flush) ((AudioManager) getSystemService(AUDIO_SERVICE)).requestAudioFocus(focus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        tts.setSpeechRate(rate);
        if (tts.speak(text, flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS) speech("error", id);
    }
    /** Prefere a voz já instalada no aparelho, da mesma região e de melhor qualidade. Falso quando só há voz pela rede. */
    private boolean offlineVoice(Locale l) {
        try {
            Voice now = tts.getVoice();
            if (now != null && !now.isNetworkConnectionRequired()) return true;
            Voice best = null; int top = -1;
            for (Voice v : tts.getVoices()) {
                if (v.isNetworkConnectionRequired() || v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                if (!v.getLocale().getISO3Language().equals(l.getISO3Language())) continue;
                int s = v.getQuality() + (v.getLocale().getCountry().equals(l.getCountry()) ? 1000 : 0);
                if (s > top) { top = s; best = v; }
            }
            if (best == null) return now == null || !now.isNetworkConnectionRequired();
            return tts.setVoice(best) == TextToSpeech.SUCCESS;
        } catch (RuntimeException e) { return true; /* alguns sintetizadores não listam vozes */ }
    }

    private class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String p = u.getPath();
            try {
                Core.Res res = core.open(p);
                if (res != null) return resp(res.mime, null, res.in, true);
                return resp(type(p), "utf-8", getAssets().open("web" + p), false);
            } catch (Exception e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
            }
        }
        private WebResourceResponse resp(String mime, String enc, InputStream in, boolean data) {
            Map<String, String> h = new HashMap<String, String>();
            h.put("Cache-Control", "no-store");
            h.put("X-Content-Type-Options", "nosniff");
            return new WebResourceResponse(mime, enc, 200, "OK", h, in);
        }
        private String type(String p) {
            return p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css"
                : p.endsWith(".wasm") ? "application/wasm" : p.endsWith(".woff2") ? "font/woff2" : p.endsWith(".svg") ? "image/svg+xml" : "text/plain";
        }
        /* API 24+, ausente no jar de compilação 23 */ public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (HOST.equals(u.getHost()) || "blob".equals(u.getScheme()) || "about".equals(u.getScheme())) return false;
            if ("https".equals(u.getScheme()) || "http".equals(u.getScheme()))
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* sem navegador */ }
            return true;
        }
    }

    /** WebView sem o menu de seleção do sistema: a barra de dicionário e destaques é da própria interface. */
    private static class Web extends WebView {
        Web(Context c) { super(c); }
        @Override public ActionMode startActionMode(ActionMode.Callback cb, int type) { return super.startActionMode(new Quiet(cb), type); }
    }
    private static class Quiet extends ActionMode.Callback2 {
        final ActionMode.Callback cb;
        Quiet(ActionMode.Callback cb) { this.cb = cb; }
        public boolean onCreateActionMode(ActionMode m, Menu n) { boolean r = cb.onCreateActionMode(m, n); n.clear(); return r; }
        public boolean onPrepareActionMode(ActionMode m, Menu n) { cb.onPrepareActionMode(m, n); n.clear(); return true; }
        public boolean onActionItemClicked(ActionMode m, MenuItem i) { return cb.onActionItemClicked(m, i); }
        public void onDestroyActionMode(ActionMode m) { cb.onDestroyActionMode(m); }
        @Override public void onGetContentRect(ActionMode m, View v, android.graphics.Rect r) {
            if (cb instanceof ActionMode.Callback2) ((ActionMode.Callback2) cb).onGetContentRect(m, v, r); else super.onGetContentRect(m, v, r);
        }
    }
}
