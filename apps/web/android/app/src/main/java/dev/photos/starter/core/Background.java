package dev.photos.starter.core;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Small shared pool so blocking plugin work never runs on the single Capacitor plugin thread. */
public final class Background {
    private static final ExecutorService IO = Executors.newFixedThreadPool(3);

    private Background() {}

    public static void run(Runnable task) {
        IO.execute(task);
    }
}
