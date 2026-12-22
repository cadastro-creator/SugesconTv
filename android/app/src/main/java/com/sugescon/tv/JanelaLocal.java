package com.sugescon.tv;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.net.http.SslError;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;

/**
 * Janela por cima da página da TV para programas da rede interna (http ou https://IP:porta).
 * Só abre endereços internos e só aparece depois que a página carregou.
 */
@SuppressLint({"ViewConstructor", "SetJavaScriptEnabled"})
final class JanelaLocal extends WebView {
    private static final long TENTAR_DE_NOVO_MS = 10000;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private String endereco = "";
    private boolean falhou;

    private final Runnable tentarDeNovo = new Runnable() {
        @Override
        public void run() {
            falhou = false;
            loadUrl(endereco);
        }
    };

    JanelaLocal(Context c) {
        super(c);
        setBackgroundColor(Color.BLACK);
        setFocusable(false); // o controle remoto continua falando com o app
        setVisibility(View.INVISIBLE);
        WebSettings s = getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pedido) {
                return !RedeLocal.permitido(pedido.getUrl().toString());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest pedido) {
                String url = pedido.getUrl().toString();
                // Sem criptografia, só dentro da rede interna.
                if (url.regionMatches(true, 0, "http:", 0, 5) && !RedeLocal.permitido(url)) {
                    return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                }
                return null;
            }

            /** Na rede interna o https costuma ter certificado próprio (não reconhecido): aceita só lá. */
            @Override
            @SuppressLint("WebViewClientOnReceivedSslError")
            public void onReceivedSslError(WebView v, SslErrorHandler resposta, SslError erro) {
                if (RedeLocal.permitido(erro.getUrl())) resposta.proceed();
                else resposta.cancel();
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest pedido, WebResourceError erro) {
                if (!pedido.isForMainFrame() || endereco.isEmpty()) return;
                falhou = true;
                setVisibility(View.INVISIBLE);
                handler.removeCallbacks(tentarDeNovo);
                handler.postDelayed(tentarDeNovo, TENTAR_DE_NOVO_MS);
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (!falhou && !endereco.isEmpty() && !"about:blank".equals(url)) setVisibility(View.VISIBLE);
            }
        });
    }

    /** Abre o endereço (o mesmo de novo = recarrega); vazio ou de fora da rede interna fecha. */
    void abrir(String url) {
        if (url == null || !RedeLocal.permitido(url)) {
            fechar();
            return;
        }
        handler.removeCallbacks(tentarDeNovo);
        falhou = false;
        if (url.equals(endereco) && getVisibility() == View.VISIBLE) {
            reload();
            return;
        }
        endereco = url;
        setVisibility(View.INVISIBLE);
        loadUrl(url);
    }

    void fechar() {
        handler.removeCallbacks(tentarDeNovo);
        setVisibility(View.INVISIBLE);
        if (endereco.isEmpty()) return;
        endereco = "";
        loadUrl("about:blank");
    }

    @Override
    public void destroy() {
        handler.removeCallbacksAndMessages(null);
        super.destroy();
    }
}
