package io.github.okukou18.stepsync;

import android.content.Context;
import android.content.pm.PackageManager;
import android.health.connect.*;
import android.health.connect.datatypes.StepsRecord;
import android.os.OutcomeReceiver;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// 手動と自動で同じ集計・送信処理を使います。転送先はこのサイトの専用窓口に固定します。
final class Steps {
    static final ZoneId TOKYO = ZoneId.of("Asia/Tokyo");
    private static final String ENDPOINT =
        "https://cihujznpzlrvbalvnbqe.supabase.co/rest/v1/rpc/receive_step_total";
    private static final Executor NETWORK = Executors.newSingleThreadExecutor();

    static boolean allowed(Context app, String permission) {
        return app.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    // 日本時間の昨日0時から今日0時の直前までを集計。複数の計測元の優先順位は端末に従います。
    static void send(Context app, BooleanSupplier stopped, Consumer<String> done) {
        HealthConnectManager health = app.getSystemService(HealthConnectManager.class);
        Link link = new Link(app);
        String code = link.settings.getString("code", "");
        if (health == null || code.isEmpty() || !allowed(app, HealthPermissions.READ_STEPS)) {
            done.accept("連携設定と歩数の読み取り許可を確認してください。");
            return;
        }
        LocalDate today = LocalDate.now(TOKYO);
        LocalDate day = today.minusDays(1);
        TimeInstantRangeFilter range = new TimeInstantRangeFilter.Builder()
            .setStartTime(day.atStartOfDay(TOKYO).toInstant())
            .setEndTime(today.atStartOfDay(TOKYO).toInstant()).build();
        AggregateRecordsRequest<Long> request = new AggregateRecordsRequest.Builder<Long>(range)
            .addAggregationType(StepsRecord.STEPS_COUNT_TOTAL).build();
        try {
            health.aggregate(request, NETWORK, new OutcomeReceiver<AggregateRecordsResponse<Long>, HealthConnectException>() {
                @Override public void onResult(AggregateRecordsResponse<Long> result) {
                    Long count = result.get(StepsRecord.STEPS_COUNT_TOTAL);
                    String message;
                    try {
                        if (count == null) {
                            message = "昨日の歩数データがありません。ヘルスコネクトを確認してください。";
                        } else if (stopped.getAsBoolean() || !code.equals(link.settings.getString("code", ""))) {
                            return;  // 読み込み中に解除された場合は送らない
                        } else {
                            int status = post(link.read(code), day, count);
                            if (status >= 200 && status < 300) {
                                // 端末側では送信した日付だけ覚え、歩数は残しません。
                                if (code.equals(link.settings.getString("code", ""))) {
                                    link.settings.edit().putString("last", day.toString()).apply();
                                }
                                message = day + " の歩数を送信しました。すでにある記録は変わりません。";
                            } else if (status == 401 || status == 403) {
                                // サイトで解除・再発行されたキーや期限切れのキーで読み取りを続けないようにします。
                                if (code.equals(link.settings.getString("code", ""))) {
                                    link.settings.edit().putBoolean("auto", false).apply();
                                    SyncJob.cancel(app);
                                }
                                message = "連携が無効です。端末の設定を消去し、サイトでキーを再発行してください。";
                            } else {
                                message = "送信できませんでした。日付と設定を確認してください。";
                            }
                        }
                    } catch (Exception error) {
                        message = "通信や連携設定を確認し、もう一度お試しください。";
                    }
                    finish(message);
                }
                @Override public void onError(HealthConnectException error) {
                    finish("歩数を取得できませんでした。権限を確認してください。");
                }
                private void finish(String message) {
                    app.getMainExecutor().execute(() -> {
                        if (!stopped.getAsBoolean()) done.accept(message);
                    });
                }
            });
        } catch (RuntimeException error) {
            done.accept("ヘルスコネクトの設定と権限を確認してください。");
        }
    }

    // 計測時刻・移動経路などは送信しません。別のURLへの転送も禁止します。
    private static int post(JSONObject data, LocalDate date, long count) throws Exception {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
        try {
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(12000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("apikey", data.getString("apikey"));
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            JSONObject body = new JSONObject().put("sync_key", data.getString("sync_key"))
                .put("step_day", date.toString()).put("step_count", count);
            try (OutputStream stream = connection.getOutputStream()) {
                stream.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            return connection.getResponseCode();
        } finally {
            connection.disconnect();
        }
    }
}
