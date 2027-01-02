package dev.photos.starter.core;

import java.util.Set;

/** Acceptance rules for a downloaded update before the system installer is opened. */
public final class ApkRules {
    private ApkRules() {}

    /** Returns null when the candidate may replace the installed app, or the failed rule. */
    public static String reject(
        String installedPackage,
        long installedVersionCode,
        Set<String> installedSigners,
        String candidatePackage,
        long candidateVersionCode,
        Set<String> candidateSigners,
        long announcedVersionCode
    ) {
        if (candidatePackage == null || !candidatePackage.equals(installedPackage)) return "package";
        if (candidateVersionCode != announcedVersionCode) return "version";
        if (candidateVersionCode <= installedVersionCode) return "version";
        if (installedSigners == null || installedSigners.isEmpty()) return "signer";
        if (candidateSigners == null || !candidateSigners.equals(installedSigners)) return "signer";
        return null;
    }
}
