package dev.photos.starter;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import dev.photos.starter.core.SpaRoutes;
import java.util.Map;

/**
 * Serves each bundled module's own index.html for its client-side routes, so reloading
 * https://localhost/documents/... opens Documents instead of the root Photos app.
 */
final class SpaWebViewClient extends BridgeWebViewClient {
    private final Bridge bridge;

    SpaWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (request.isForMainFrame() && "GET".equalsIgnoreCase(request.getMethod()) && isLocal(url)) {
            String module = SpaRoutes.moduleFor(url.getPath());
            if (module != null) {
                Uri index = url.buildUpon().encodedPath(SpaRoutes.indexPath(module)).query(null).fragment(null).build();
                return bridge.getLocalServer().shouldInterceptRequest(new RewrittenRequest(request, index));
            }
        }
        return super.shouldInterceptRequest(view, request);
    }

    private boolean isLocal(Uri url) {
        Uri app = Uri.parse(bridge.getLocalUrl());
        return url.getHost() != null && url.getHost().equalsIgnoreCase(app.getHost()) &&
            String.valueOf(url.getScheme()).equalsIgnoreCase(app.getScheme());
    }

    private static final class RewrittenRequest implements WebResourceRequest {
        private final WebResourceRequest original;
        private final Uri url;

        RewrittenRequest(WebResourceRequest original, Uri url) {
            this.original = original;
            this.url = url;
        }

        @Override
        public Uri getUrl() {
            return url;
        }

        @Override
        public boolean isForMainFrame() {
            return original.isForMainFrame();
        }

        @Override
        public boolean isRedirect() {
            return original.isRedirect();
        }

        @Override
        public boolean hasGesture() {
            return original.hasGesture();
        }

        @Override
        public String getMethod() {
            return original.getMethod();
        }

        @Override
        public Map<String, String> getRequestHeaders() {
            return original.getRequestHeaders();
        }
    }
}
