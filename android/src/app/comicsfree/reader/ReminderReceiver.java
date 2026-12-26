package app.comicsfree.reader;

import android.app.*;
import android.content.*;
import android.os.Build;
import java.io.*;
import java.util.*;

/** Mostra o lembrete no horário e agenda o seguinte. Também reagenda ao reiniciar o aparelho ou mudar o relógio. */
public class ReminderReceiver extends BroadcastReceiver {
    private static final String CHANNEL = "leitura", ALARM = "app.comicsfree.reader.LEMBRETE";

    @Override public void onReceive(Context c, Intent i) {
        if (ALARM.equals(i.getAction())) {
            long at = i.getLongExtra("at", 0);
            for (Reminders.R r : Reminders.due(data(c), at, TimeZone.getDefault())) show(c, r.id, r.title, r.text);
        }
        schedule(c);
    }
    private static String data(Context c) {
        File f = new File(c.getFilesDir(), "kv/plans.json");
        try { return f.exists() ? Core.text(new FileInputStream(f)) : ""; } catch (IOException e) { return ""; }
    }
    static void schedule(Context c) {
        long at = Reminders.next(data(c), System.currentTimeMillis(), TimeZone.getDefault());
        AlarmManager m = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent p = PendingIntent.getBroadcast(c, 1, new Intent(c, ReminderReceiver.class).setAction(ALARM).putExtra("at", at), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (at < 0) m.cancel(p); else m.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
    }
    /** Canais de notificação são da API 26 e o jar de compilação é o 23: daí a reflexão. */
    static void show(Context c, String id, String title, String text) {
        NotificationManager n = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            Class<?> ch = Class.forName("android.app.NotificationChannel");
            Object o = ch.getConstructor(String.class, CharSequence.class, int.class).newInstance(CHANNEL, "Lembretes de leitura", 3 /* IMPORTANCE_DEFAULT */);
            NotificationManager.class.getMethod("createNotificationChannel", ch).invoke(n, o);
            Notification.Builder b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(c, CHANNEL);
            Intent open = new Intent(c, MainActivity.class).setAction("app.comicsfree.reader.ABRIR." + id).putExtra("open", id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            b.setSmallIcon(R.drawable.ic_leitura).setColor(0xFF0086B8).setContentTitle("Hora de ler: " + title).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, id.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            n.notify(id.hashCode(), b.build());
        } catch (Exception e) { android.util.Log.e("ComicsFree", "lembrete", e); }
    }
    static boolean allowed(Context c) {
        NotificationManager n = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        try { return (Boolean) NotificationManager.class.getMethod("areNotificationsEnabled").invoke(n); } catch (Exception e) { return true; }
    }
}
