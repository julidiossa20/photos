package dev.photos.starter.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.SSLHandshakeException;
import org.junit.Test;

public class CoreRulesTest {
    @Test
    public void spaRoutesServeModuleIndexOnlyForPagesWithoutExtension() {
        assertEquals("documents", SpaRoutes.moduleFor("/documents/library/42"));
        assertEquals("auth", SpaRoutes.moduleFor("/auth"));
        assertEquals("home", SpaRoutes.moduleFor("/home/"));
        assertNull(SpaRoutes.moduleFor("/documents/assets/index-abc.js"));
        assertNull(SpaRoutes.moduleFor("/homework/list"));
        assertNull(SpaRoutes.moduleFor("/gallery"));
        assertEquals("/home/index.html", SpaRoutes.indexPath("home"));
    }

    @Test
    public void netErrorsClassifyTransportFailuresThroughCauses() {
        assertEquals(NetErrors.DNS, NetErrors.classify(new IOException(new UnknownHostException("x"))));
        assertEquals(NetErrors.TLS, NetErrors.classify(new SSLHandshakeException("bad cert")));
        assertEquals(NetErrors.UNREACHABLE, NetErrors.classify(new ConnectException("refused")));
        assertEquals(NetErrors.TIMEOUT, NetErrors.classify(new SocketTimeoutException()));
        assertEquals(NetErrors.NETWORK, NetErrors.pluginCode(new SocketTimeoutException()));
        assertEquals(NetErrors.STORAGE_FULL, NetErrors.classify(new IOException("write failed: ENOSPC")));
        assertEquals(NetErrors.NETWORK, NetErrors.classify(new IOException("reset")));
    }

    @Test
    public void netErrorsMapStatusesAndRetryability() {
        assertEquals(NetErrors.AUTH, NetErrors.forStatus(401));
        assertEquals(NetErrors.NOT_FOUND, NetErrors.forStatus(404));
        assertEquals(NetErrors.STORAGE_FULL, NetErrors.forStatus(413));
        assertEquals(NetErrors.INVALID, NetErrors.forStatus(422));
        assertEquals(NetErrors.SERVER, NetErrors.forStatus(503));
        assertTrue(NetErrors.transientStatus(429));
        assertTrue(NetErrors.transientStatus(502));
        assertFalse(NetErrors.transientStatus(507));
        assertFalse(NetErrors.transientStatus(400));
    }

    @Test
    public void backoffGrowsExponentiallyUpToTheCapAndStopsAfterEightAttempts() {
        assertEquals(30_000L, Backoff.delayMillis(1));
        assertEquals(60_000L, Backoff.delayMillis(2));
        assertEquals(240_000L, Backoff.delayMillis(4));
        assertEquals(Backoff.MAX_MILLIS, Backoff.delayMillis(50));
        assertFalse(Backoff.exhausted(7));
        assertTrue(Backoff.exhausted(8));
    }

    @Test
    public void chunkPlanClampsServerChunksAndLimitsTheLastPut() {
        assertEquals(ChunkPlan.DEFAULT_CHUNK, ChunkPlan.chunkSize(0));
        assertEquals(ChunkPlan.MIN_CHUNK, ChunkPlan.chunkSize(1));
        assertEquals(ChunkPlan.MAX_CHUNK, ChunkPlan.chunkSize(Long.MAX_VALUE));
        assertEquals(100, ChunkPlan.nextLength(0, 100, 1000));
        assertEquals(40, ChunkPlan.nextLength(960, 1000, 100));
        assertEquals(0, ChunkPlan.nextLength(1000, 1000, 100));
        try {
            ChunkPlan.nextLength(1001, 1000, 100);
            fail("An offset past the end must be rejected");
        } catch (IllegalArgumentException expected) {
            // expected
        }
    }

    @Test
    public void apkRulesRequireSamePackageSignerAndAnnouncedNewerVersion() {
        Set<String> signer = Collections.singleton("aa");
        assertNull(ApkRules.reject("app", 5, signer, "app", 6, signer, 6));
        assertEquals("package", ApkRules.reject("app", 5, signer, "other", 6, signer, 6));
        assertEquals("version", ApkRules.reject("app", 5, signer, "app", 6, signer, 7));
        assertEquals("version", ApkRules.reject("app", 6, signer, "app", 6, signer, 6));
        assertEquals("signer", ApkRules.reject("app", 5, signer, "app", 6, Collections.singleton("bb"), 6));
        Set<String> rotated = new HashSet<>(Arrays.asList("aa", "bb"));
        assertEquals("signer", ApkRules.reject("app", 5, signer, "app", 6, rotated, 6));
        assertEquals("signer", ApkRules.reject("app", 5, Collections.<String>emptySet(), "app", 6, signer, 6));
    }

    @Test
    public void originsAcceptOnlyBareHttpsOrigins() {
        assertEquals("https://photos.example", Origins.normalize(" https://Photos.Example/ "));
        assertEquals("https://photos.example:8443", Origins.normalize("https://photos.example:8443"));
        assertEquals("https://photos.example", Origins.normalize("https://photos.example:443"));
        for (String bad : new String[] {
            "http://photos.example", "https://photos.example/api", "https://user@photos.example", "https://photos.example?x=1", "photos.example",
        }) {
            try {
                Origins.normalize(bad);
                fail("Accepted " + bad);
            } catch (IllegalArgumentException expected) {
                // expected
            }
        }
    }

    @Test
    public void originsResolvePathsAndCompareOrigins() {
        assertEquals("https://p.example/api/v1/x", Origins.resolve("https://p.example", "/api/v1/x"));
        assertEquals("https://cdn.example/a", Origins.resolve("https://p.example", "https://cdn.example/a"));
        try {
            Origins.resolve("https://p.example", "//evil.example/a");
            fail("Protocol-relative URLs must be rejected");
        } catch (IllegalArgumentException expected) {
            // expected
        }
        assertTrue(Origins.sameOrigin("https://P.example:443/api", "https://p.example"));
        assertFalse(Origins.sameOrigin("https://p.example.evil/api", "https://p.example"));
        assertFalse(Origins.sameOrigin("http://p.example/api", "https://p.example"));
        assertEquals(32, Origins.storageKey("https://p.example").length());
    }

    @Test
    public void jwtClaimsReadExpiryInMilliseconds() {
        assertEquals(1_700_000_000_000L, JwtClaims.expiresAtMillis("{\"sub\":\"u\",\"exp\": 1700000000}"));
        assertEquals(-1, JwtClaims.expiresAtMillis("{\"sub\":\"u\"}"));
        assertEquals(-1, JwtClaims.expiresAtMillis(null));
    }

    @Test
    public void instantsRoundTripIsoAndEpochValues() {
        assertEquals("1970-01-01T00:00:01.500Z", Instants.toIso(1500));
        assertEquals(1500, Instants.parse("1970-01-01T00:00:01.500Z"));
        assertEquals(3_600_000L, Instants.parse("1970-01-01T02:00:00+01:00"));
        assertEquals(42, Instants.parse(42));
        assertEquals(42, Instants.parse("42"));
        assertEquals(-1, Instants.parse("tomorrow"));
        assertEquals(-1, Instants.parse(null));
    }

    @Test
    public void pdfWriterProducesConsistentCrossReferenceOffsets() throws IOException {
        byte[] jpeg = "fake-jpeg-bytes".getBytes(StandardCharsets.US_ASCII);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (PdfWriter writer = new PdfWriter(bytes)) {
            writer.addJpegPage(new ByteArrayInputStream(jpeg), jpeg.length, 1200, 1600);
            writer.addJpegPage(new ByteArrayInputStream(jpeg), jpeg.length, 1600, 1200);
            writer.finish();
            assertEquals(2, writer.pageCount());
        }
        String pdf = new String(bytes.toByteArray(), StandardCharsets.ISO_8859_1);
        assertTrue(pdf.startsWith("%PDF-1.4"));
        assertTrue(pdf.endsWith("%%EOF\n"));
        assertTrue(pdf.contains("/Count 2"));
        assertTrue(pdf.contains("/MediaBox [0 0 842.00 595.00]"));

        int xref = pdf.lastIndexOf("\nxref\n") + 1;
        Matcher start = Pattern.compile("startxref\\n(\\d+)").matcher(pdf);
        assertTrue(start.find());
        assertEquals(xref, Integer.parseInt(start.group(1)));
        Matcher entries = Pattern.compile("(\\d{10}) 00000 n ").matcher(pdf.substring(xref));
        int object = 1;
        while (entries.find()) {
            int offset = Integer.parseInt(entries.group(1));
            assertTrue("object " + object, pdf.startsWith(object + " 0 obj\n", offset));
            object++;
        }
        assertEquals(9, object);
    }

    @Test
    public void pdfWriterRejectsAJpegShorterThanDeclared() {
        try (PdfWriter writer = new PdfWriter(new ByteArrayOutputStream())) {
            writer.addJpegPage(new ByteArrayInputStream(new byte[3]), 4, 10, 10);
            fail("A truncated JPEG must fail");
        } catch (IOException expected) {
            // expected
        }
    }
}