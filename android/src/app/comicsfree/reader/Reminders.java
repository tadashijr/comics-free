package app.comicsfree.reader;

import java.util.*;

/** Cálculo dos lembretes, em Java puro. Uma linha por plano: id, HH:MM, dias (0=dom), data já cumprida, título, texto, separados por \u0001. */
public class Reminders {
    public static class R { public String id, title, text; int h, m; String days, done; }

    static List<R> parse(String data) {
        List<R> l = new ArrayList<R>();
        for (String s : data.split("\n")) {
            String[] f = s.split("\u0001", -1);
            if (f.length < 6 || !f[1].matches("\\d\\d:\\d\\d") || f[2].isEmpty()) continue;
            R r = new R(); r.id = f[0]; r.h = Integer.parseInt(f[1].substring(0, 2)); r.m = Integer.parseInt(f[1].substring(3)); r.days = f[2]; r.done = f[3]; r.title = f[4]; r.text = f[5];
            l.add(r);
        }
        return l;
    }
    private static String iso(Calendar c) { return String.format(Locale.ROOT, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH)); }
    private static boolean on(R r, Calendar c) { return r.days.indexOf('0' + c.get(Calendar.DAY_OF_WEEK) - 1) >= 0 && !iso(c).equals(r.done); }

    /** Próximo lembrete depois de "now", ou -1. Pula o dia cuja meta já foi cumprida. */
    public static long next(String data, long now, TimeZone tz) {
        long best = -1;
        for (R r : parse(data)) for (int d = 0; d <= 14; d++) {
            Calendar c = Calendar.getInstance(tz, Locale.ROOT); c.setTimeInMillis(now); c.add(Calendar.DAY_OF_MONTH, d);
            c.set(Calendar.HOUR_OF_DAY, r.h); c.set(Calendar.MINUTE, r.m); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0);
            if (c.getTimeInMillis() <= now || !on(r, c)) continue;
            if (best < 0 || c.getTimeInMillis() < best) best = c.getTimeInMillis();
            break;
        }
        return best;
    }
    /** Planos cujo lembrete é exatamente o horário agendado "at". */
    public static List<R> due(String data, long at, TimeZone tz) {
        Calendar c = Calendar.getInstance(tz, Locale.ROOT); c.setTimeInMillis(at);
        List<R> l = new ArrayList<R>();
        for (R r : parse(data)) if (r.h == c.get(Calendar.HOUR_OF_DAY) && r.m == c.get(Calendar.MINUTE) && on(r, c)) l.add(r);
        return l;
    }
}
