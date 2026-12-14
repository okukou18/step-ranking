package io.github.okukou18.stepsync;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.health.connect.HealthPermissions;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.*;
import org.json.JSONObject;

// 連携設定と許可は必ず本人のボタン操作から始めます。
public final class MainActivity extends Activity {
    private static final int READ = 1, BACKGROUND = 2;
    private Link link;
    private LinearLayout panel;
    private TextView status;
    private Button send;
    private boolean privacy;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);  // 設定画面を履歴の画像に残さない
        link = new Link(this);
        ScrollView scroll = new ScrollView(this);
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(panel);
        scroll.setBackgroundColor(Color.rgb(243, 249, 245));
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            // 上部の時計と下部の操作バー、キーボードを避けます。
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });
        setContentView(scroll);
        int pad = dp(22);
        panel.setPadding(pad, pad, pad, pad);
        privacy = "android.intent.action.VIEW_PERMISSION_USAGE".equals(getIntent().getAction());
        show();
    }

    private void show() {
        panel.removeAllViews();
        text("歩数連携", 28);
        text("歩数ランキング　｜　ヘルスコネクト", 15);
        text("許可した歩数のうち、日本時間の昨日の合計だけを読み、日付と一緒に歩数ランキングのSupabaseへ送ります。歩数はチーム順位に反映され、管理者も確認できます。", 16);
        text("連携キーはこの端末で暗号化します。サイトからログアウトしても、連携の解除または期限切れまで自動送信が続きます。解除しても記録は残ります。", 15);
        if (privacy) return;  // 権限説明から開いたときは、個人の設定は表示しない
        String id = link.settings.getString("id", "");
        if (id.isEmpty()) {
            text("サイトの「歩数連携」で「Android用の設定をコピー」を押し、ここに貼り付けてください。", 16);
            EditText field = new EditText(this);
            field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            field.setSaveEnabled(false);
            field.setHint("設定を貼り付け");
            panel.addView(field);
            button("ユーザーIDを確認", v -> pair(field));
        } else {
            text("ユーザーID　" + id, 21);
            send = button("昨日を送信", v -> manual());
            if (Build.VERSION.SDK_INT >= 35) {
                text("自動送信にはバックグラウンドでの読み取り許可が必要です。毎朝5時以降、通信できるときに前日分を送信します。", 15);
                boolean enabled = link.settings.getBoolean("auto", false);
                button(enabled ? "自動送信を停止" : "自動送信を開始", v -> automatic(enabled));
            }
            button("この端末の設定を消去", v -> new AlertDialog.Builder(this)
                .setMessage("自動送信を止めて端末からキーを消します。サイトの「連携を解除」も押してください。")
                .setNegativeButton("戻る", null)
                .setPositiveButton("消去", (d, which) -> {
                    link.settings.edit().clear().apply();
                    SyncJob.cancel(this);
                    show();
                }).show());
        }
        status = text("", 16);
        String last = link.settings.getString("last", "");
        if (!last.isEmpty()) status.setText("最後に送った記録　" + last);
    }

    // アカウントを間違えないよう、保存前に数字のIDを再確認します。
    private void pair(EditText field) {
        try {
            JSONObject data = Link.parse(field.getText().toString().trim());
            String id = data.getString("sync_key").split("-")[0];
            new AlertDialog.Builder(this).setMessage("ユーザーID " + id + " の歩数を連携しますか？")
                .setNegativeButton("戻る", null)
                .setPositiveButton("連携する", (d, which) -> {
                    try {
                        link.save(data);
                        field.setText("");
                        show();
                    } catch (Exception error) {
                        status.setText("この端末に保存できませんでした。");
                    }
                }).show();
        } catch (Exception error) {
            status.setText("サイトのAndroid用の設定をもう一度コピーしてください。");
        }
    }

    private void manual() {
        if (!Steps.allowed(this, HealthPermissions.READ_STEPS)) {
            requestPermissions(new String[]{HealthPermissions.READ_STEPS}, READ);
            return;
        }
        status.setText("昨日の歩数を確認しています…");
        send.setEnabled(false);
        Steps.send(this, () -> isDestroyed(), message -> {
            show();  // 連携キーが失効したときは自動送信ボタンの表示も更新
            status.setText(message);
        });
    }

    private void automatic(boolean enabled) {
        if (enabled) {
            link.settings.edit().putBoolean("auto", false).apply();
            SyncJob.cancel(this);
            show();
            status.setText("自動送信を停止しました。");
        } else if (!Steps.allowed(this, HealthPermissions.READ_STEPS)) {
            status.setText("先に「昨日を送信」で歩数の読み取りを許可してください。");
        } else if (!Steps.allowed(this, HealthPermissions.READ_HEALTH_DATA_IN_BACKGROUND)) {
            requestPermissions(new String[]{HealthPermissions.READ_HEALTH_DATA_IN_BACKGROUND}, BACKGROUND);
        } else if (SyncJob.start(this)) {
            link.settings.edit().putBoolean("auto", true).apply();
            show();
            status.setText("自動送信を開始しました。");
        } else status.setText("自動送信を予約できませんでした。");
    }

    // 許可が得られた操作だけを続けます。
    @Override public void onRequestPermissionsResult(int action, String[] names, int[] granted) {
        super.onRequestPermissionsResult(action, names, granted);
        if (granted.length == 0 || granted[0] != PackageManager.PERMISSION_GRANTED) {
            status.setText("許可されていません。対応端末ではヘルスコネクトの「アプリの権限」を確認してください。");
        } else if (action == READ) manual();
        else if (action == BACKGROUND) automatic(false);
    }

    // 端末の画面密度に合わせて文字とボタンの余白を調整します。
    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private TextView text(String message, int size) {
        TextView label = new TextView(this);
        label.setTextColor(Color.rgb(12, 68, 58));
        label.setTextSize(size);
        label.setText(message);
        label.setPadding(0, dp(8), 0, dp(10));
        panel.addView(label);
        return label;
    }

    private Button button(String title, View.OnClickListener action) {
        Button button = new Button(this);
        button.setText(title);
        button.setTextColor(Color.WHITE);
        button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(8, 100, 81)));
        button.setMinHeight(dp(60));
        button.setOnClickListener(action);
        panel.addView(button);
        return button;
    }
}
