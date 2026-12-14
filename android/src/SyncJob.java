package io.github.okukou18.stepsync;

import android.app.job.*;
import android.content.ComponentName;
import android.content.Context;
import android.health.connect.HealthPermissions;
import java.time.ZonedDateTime;

// OSの予約機能に任せることで、アプリを開いていない間も電池や通信状態に合わせて動作します。
public final class SyncJob extends JobService {
    private static final int JOB = 1;
    private volatile JobParameters running;

    static boolean start(Context app) {
        JobInfo job = new JobInfo.Builder(JOB, new ComponentName(app, SyncJob.class))
            .setPeriodic(3 * 60 * 60 * 1000L)  // 約3時間ごとに前日分の送信が必要か確認
            .setPersisted(true)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build();
        return app.getSystemService(JobScheduler.class).schedule(job) == JobScheduler.RESULT_SUCCESS;
    }

    static void cancel(Context app) {
        app.getSystemService(JobScheduler.class).cancel(JOB);
    }

    @Override public boolean onStartJob(JobParameters job) {
        Link link = new Link(this);
        ZonedDateTime now = ZonedDateTime.now(Steps.TOKYO);
        // 朝5時までは計測アプリの同期を待ちます。送信済みの日は読み取りも省きます。
        if (now.getHour() < 5 || !link.settings.getBoolean("auto", false)
                || now.minusDays(1).toLocalDate().toString().equals(link.settings.getString("last", ""))
                || !Steps.allowed(this, HealthPermissions.READ_HEALTH_DATA_IN_BACKGROUND)
                || !Steps.allowed(this, HealthPermissions.READ_STEPS)) return false;
        running = job;
        Steps.send(this, () -> job != running || !link.settings.getBoolean("auto", false), message -> {
            if (job == running) {
                running = null;
                jobFinished(job, false);
            }
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters job) {
        running = null;
        return false;  // 通信が切れた場合は次回の予約で再確認します。
    }
}
