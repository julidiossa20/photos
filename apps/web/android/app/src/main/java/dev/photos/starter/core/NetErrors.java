package dev.photos.starter.core;

import java.net.ConnectException;
import java.net.NoRouteToHostException;
import java.net.PortUnreachableException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.security.cert.CertPathValidatorException;
import java.security.cert.CertificateException;
import javax.net.ssl.SSLException;

/** Maps network failures and HTTP statuses to the error codes shared with the WebView. */
public final class NetErrors {
    public static final String CANCELLED = "cancelled";
    public static final String PERMISSION_DENIED = "permission_denied";
    public static final String UNAVAILABLE = "unavailable";
    public static final String NOT_FOUND = "not_found";
    public static final String INVALID = "invalid";
    public static final String NETWORK = "network";
    public static final String TLS = "tls";
    public static final String DNS = "dns";
    public static final String UNREACHABLE = "unreachable";
    public static final String TIMEOUT = "timeout";
    public static final String AUTH = "auth";
    public static final String SERVER = "server";
    public static final String INTEGRITY = "integrity";
    public static final String STORAGE_FULL = "storage_full";

    private NetErrors() {}

    /** Classifies a transport failure as dns, tls, timeout, unreachable, storage_full or network. */
    public static String classify(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof UnknownHostException) return DNS;
            if (
                cause instanceof SSLException ||
                cause instanceof CertificateException ||
                cause instanceof CertPathValidatorException
            ) return TLS;
            if (cause instanceof SocketTimeoutException) return TIMEOUT;
            if (
                cause instanceof ConnectException ||
                cause instanceof NoRouteToHostException ||
                cause instanceof PortUnreachableException
            ) return UNREACHABLE;
            if (cause.getMessage() != null && cause.getMessage().contains("ENOSPC")) return STORAGE_FULL;
        }
        return NETWORK;
    }

    /** Same as classify, but folds timeout into network because plugin errors have no timeout code. */
    public static String pluginCode(Throwable error) {
        String code = classify(error);
        return TIMEOUT.equals(code) ? NETWORK : code;
    }

    public static String forStatus(int status) {
        if (status == 401 || status == 403) return AUTH;
        if (status == 404 || status == 410) return NOT_FOUND;
        if (status == 413 || status == 507) return STORAGE_FULL;
        if (status >= 400 && status < 500 && status != 408 && status != 429) return INVALID;
        return SERVER;
    }

    /** Whether a later attempt may succeed without user action. */
    public static boolean transientStatus(int status) {
        return status == 408 || status == 429 || (status >= 500 && status != 507);
    }
}
