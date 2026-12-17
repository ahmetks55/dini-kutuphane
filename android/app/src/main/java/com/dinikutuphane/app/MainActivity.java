package com.dinikutuphane.app;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView wv = getBridge().getWebView();
        if (wv != null) {
            wv.addJavascriptInterface(new DkJsBridge(this), "dkBridge");
        }
    }

    /**
     * Geri tusu: WebView history KULLANILMAZ.
     *
     * Eski mantik wv.canGoBack() -> wv.goBack() ile history'ye bagliydi;
     * offline modda her klasor gezinmesi history.pushState ile yigini
     * buyuttugu icin goBack() yigini bozuyor, popstate handler'i es zamanli
     * olarak hem klasore cikiyor hem cikis onayi gosteriyordu. Sonuc:
     * kullanici geri tusuna basinca uygulama klasor yerine cikiyordu.
     *
     * Artik geri tusunun TEK yetkilisi JS tarafidir (dknativeback ->
     * handleBackButton: acik modal -> ust klasor -> cikis onayi).
     * JS henuz hazir degilse (ilk sayfa yuklemesi) varsayilana dusulur.
     */
    @Override
    public void onBackPressed() {
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) {
            super.onBackPressed();
            return;
        }
        wv.evaluateJavascript(
            "(function(){if(window.__DKREADY__){window.dispatchEvent(new CustomEvent('dknativeback',{}));return '1';}return '0';})()",
            value -> {
                if (!"\"1\"".equals(value)) {
                    runOnUiThread(() -> super.onBackPressed());
                }
            });
    }
}
