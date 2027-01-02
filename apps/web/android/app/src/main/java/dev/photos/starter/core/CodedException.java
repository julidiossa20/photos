package dev.photos.starter.core;

/** A failure carrying one of the shared error codes from {@link NetErrors}. */
public class CodedException extends Exception {
    private final String code;

    public CodedException(String code, String message) {
        super(message);
        this.code = code;
    }

    public CodedException(String code, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
    }

    public String getCode() {
        return code;
    }
}
