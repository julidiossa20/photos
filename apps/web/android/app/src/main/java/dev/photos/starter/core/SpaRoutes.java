package dev.photos.starter.core;

/** Decides which bundled frontend answers a navigation inside https://localhost. */
public final class SpaRoutes {
    private static final String[] MODULES = { "auth", "documents", "home" };

    private SpaRoutes() {}

    /** Returns the module whose index.html serves the path, or null for files and the root app. */
    public static String moduleFor(String path) {
        if (path == null) return null;
        for (String module : MODULES) {
            String prefix = "/" + module;
            if (!path.equals(prefix) && !path.startsWith(prefix + "/")) continue;
            String last = path.substring(path.lastIndexOf('/') + 1);
            return last.contains(".") ? null : module;
        }
        return null;
    }

    public static String indexPath(String module) {
        return "/" + module + "/index.html";
    }
}
