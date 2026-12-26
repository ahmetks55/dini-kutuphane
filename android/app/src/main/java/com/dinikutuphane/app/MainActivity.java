package com.dinikutuphane.app;

import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /**
     * Geri tusu: WebView history KULLANILMAZ.
     *
     * Eski mantik wv.canGoBack() -> wv.goBack() ile history'ye bagliydi;
     * offline modda her klasor gezinmesi history.pushState ile yigini
     * buyuttugu icin goBack() yigini bozuyordu. Sonuc: kullanici geri
     * tusuna basinca uygulama klasor yerine cikiyordu.
     *
     * Geri tusunun TEK yetkilisi JS tarafidir (dknativeback ->
     * handleBackButton: acik modal -> ust klasor -> cikis onayi).
     *
     * IKI GIRIS YOLU var, ikisi de ayni dispatchDkNativeBack()'e gider:
     *
     *  1) Android 16+ / targetSdk 36: onBackPressed CAGRILMAZ (predictive
     *     back zorunlu). Sistem geriyi OnBackPressedDispatcher uzerinden
     *     yonlendirir; orada kayitli callback YOKSA varsayilan davranis
     *     activity'yi onaysiz kapatir. Isin tam da burada kopuyordu:
     *     cikis onayi onBackPressed icinde oldugu icin Android 16'da
     *     hic gosterilmiyordu. OnOnBackPressedCallback bu yolu kapatir.
     *
     *  2) Eski Android (veya enableOnBackInvokedCallback=false opt-out'u):
     *     onBackPressed override'i devrede.
     *
     * Bir basista YALNIZCA biri calisir (override super cagirmaz,
     * dispatcher'i gectigi icin callback'e ulasamaz) -> cift tetikleme olmaz.
     *
     * JS henuz hazir degilse (ilk sayfa yuklemesi) varsayilan kapanisa
     * dusulur; super.onBackPressed() KULLANILMAZ cunku dispatcher'a donup
     * callback'i tekrar cagirir -> sonsuz dongu olur.
     */
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv != null) {
            wv.addJavascriptInterface(new DkJsBridge(this), "dkBridge");
        }
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    dispatchDkNativeBack();
                }
            }
        );
    }

    /** Eski Android / opt-out yolu. */
    @Override
    public void onBackPressed() {
        dispatchDkNativeBack();
    }

    /** Geri tusunun tek uygulayicisi: JS'e dknativeback gonderir. */
    private void dispatchDkNativeBack() {
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) {
            finish();
            return;
        }
        wv.evaluateJavascript(
            "(function(){if(window.__DKREADY__){window.dispatchEvent(new CustomEvent('dknativeback',{}));return '1';}return '0';})()",
            value -> {
                if (!"\"1\"".equals(value)) {
                    runOnUiThread(() -> finish());
                }
            }
        );
    }
}
