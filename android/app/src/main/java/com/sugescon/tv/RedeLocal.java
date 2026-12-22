package com.sugescon.tv;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Diz se um endereço é da rede interna (mesma regra de ehIpInterno em links.js). */
final class RedeLocal {
    // Sem zeros à esquerda: o navegador leria "010.x" como número octal (outro endereço).
    private static final String N = "(0|[1-9]\\d{0,2})";
    private static final Pattern IPV4 = Pattern.compile(N + "\\." + N + "\\." + N + "\\." + N);

    private RedeLocal() {}

    /** http:// ou https:// com IP 10.x, 172.16-31.x ou 192.168.x (qualquer porta). */
    static boolean permitido(String url) {
        try {
            URI u = new URI(url);
            String esquema = u.getScheme();
            if (!"http".equalsIgnoreCase(esquema) && !"https".equalsIgnoreCase(esquema)) return false;
            if (u.getRawUserInfo() != null || u.getHost() == null) return false;
            Matcher m = IPV4.matcher(u.getHost());
            if (!m.matches()) return false;
            int[] p = new int[4];
            for (int i = 0; i < 4; i++) {
                p[i] = Integer.parseInt(m.group(i + 1));
                if (p[i] > 255) return false;
            }
            return p[0] == 10 || (p[0] == 172 && p[1] >= 16 && p[1] <= 31) || (p[0] == 192 && p[1] == 168);
        } catch (URISyntaxException e) {
            return false;
        }
    }
}
