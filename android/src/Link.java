package io.github.okukou18.stepsync;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

// サイトで発行した連携情報だけを端末内で暗号化します。歩数やログイン情報は保存しません。
final class Link {
    private static final String ALIAS = "step-sync";
    final SharedPreferences settings;
    Link(Context context) {
        settings = context.getSharedPreferences("link", Context.MODE_PRIVATE);
    }

    // 本人が貼り付けた設定から送信に必要な2つの値だけを取り出します。
    static JSONObject parse(String text) throws Exception {
        JSONObject data = new JSONObject(text);
        String token = data.getString("sync_key");
        String api = data.getString("apikey");
        if (!token.matches("[1-9][0-9]{0,9}-[0-9a-f]{64}") ||
            !api.matches("(sb_publishable_|eyJ)[a-zA-Z0-9._-]{10,2048}")) {
            throw new IllegalArgumentException();
        }
        return new JSONObject().put("sync_key", token).put("apikey", api);
    }

    // 暗号化の鍵はAndroidの保護領域で作り、アプリの外には持ち出しません。
    private SecretKey deviceKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
        return generator.generateKey();
    }

    // 保存時は毎回異なる乱数を使い、端末内には暗号化済みの値とユーザー番号を残します。
    void save(JSONObject data) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, deviceKey());
        byte[] encrypted = cipher.doFinal(data.toString().getBytes(StandardCharsets.UTF_8));
        settings.edit().clear()
            .putString("id", data.getString("sync_key").split("-")[0])
            .putString("code", Base64.encodeToString(encrypted, Base64.NO_WRAP))
            .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)).apply();
    }

    // 送信するときだけ連携キーを読み戻します。
    JSONObject read(String code) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        byte[] iv = Base64.decode(settings.getString("iv", ""), Base64.NO_WRAP);
        cipher.init(Cipher.DECRYPT_MODE, deviceKey(), new GCMParameterSpec(128, iv));
        byte[] raw = cipher.doFinal(Base64.decode(code, Base64.NO_WRAP));
        return parse(new String(raw, StandardCharsets.UTF_8));
    }
}
