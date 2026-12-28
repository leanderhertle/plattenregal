// Der Genie-Effekt als Rueckwaertsabbildung: Jeder Bildpunkt rechnet aus, welche Stelle
// des Fensters dort liegt. Das gibt glatte Kurven ohne Gitter und braucht nur ein Rechteck.
cbuffer K : register(b0) {
    float2 flaeche;   // Groesse der Zeichenflaeche in Pixeln
    float2 a;         // Fenster entlang der Flugrichtung: Anfang, Ende
    float2 c;         // Fenster quer dazu: Anfang, Ende
    float ziel_a;     // Ziel entlang der Flugrichtung
    float ziel_c;     // Ziel quer dazu
    float ziel_halb;  // halbe Breite am Ziel
    float kurve;      // 0 = gerade Kanten, 1 = ganz zum Ziel gebogen
    float vorn;       // Fortschritt der Kante, die dem Ziel naeher ist
    float hinten;     // Fortschritt der anderen Kante
    float deckung;
    float schatten;
    int richtung;     // 0 unten, 1 oben, 2 rechts, 3 links
    float rand;       // Platz um das Fenster fuer den Schatten
};
Texture2D bild : register(t0);
SamplerState glatt : register(s0);

// Fuer Ziele oben und links laeuft die Flugrichtung rueckwaerts, deshalb das Vorzeichen.
float2 nach_ac(float2 p) {
    if (richtung == 0) return float2(p.y, p.x);
    if (richtung == 1) return float2(-p.y, p.x);
    if (richtung == 2) return float2(p.x, p.y);
    return float2(-p.x, p.y);
}
float2 nach_xy(float2 q) {
    if (richtung == 0) return float2(q.y, q.x);
    if (richtung == 1) return float2(q.y, -q.x);
    if (richtung == 2) return float2(q.x, q.y);
    return float2(-q.x, q.y);
}

float4 vs(uint id : SV_VertexID) : SV_Position {
    float oben = min(a.x, ziel_a) - rand, unten = max(a.y, ziel_a) + rand;
    float links = min(c.x, ziel_c - ziel_halb) - rand, rechts = max(c.y, ziel_c + ziel_halb) + rand;
    float2 p = nach_xy(float2((id & 1) ? unten : oben, (id & 2) ? rechts : links));
    return float4(p.x / flaeche.x * 2 - 1, 1 - p.y / flaeche.y * 2, 0, 1);
}

float4 ps(float4 pos : SV_Position) : SV_Target {
    float2 q = nach_ac(pos.xy);
    float lo = lerp(a.x, ziel_a, hinten), hi = lerp(a.y, ziel_a, vorn);
    if (hi < lo) { float t = hi; hi = lo; lo = t; }
    float laenge = max(hi - lo, 0.001);

    float k = saturate((q.x - a.x) / max(ziel_a - a.x, 1));
    float e = k * k * (3 - 2 * k) * kurve;
    float l = lerp(c.x, ziel_c - ziel_halb, e), r = lerp(c.y, ziel_c + ziel_halb, e);
    float breite = max(r - l, 0.001);

    float2 st = float2((q.x - lo) / laenge, (q.y - l) / breite);
    // Zurueck in die Lage des Bildes.
    float2 uv = richtung == 0 ? float2(st.y, st.x)
              : richtung == 1 ? float2(st.y, 1 - st.x)
              : richtung == 2 ? float2(st.x, st.y)
                              : float2(1 - st.x, st.y);
    float2 quer = float2(0, 1 / breite), laengs = float2(1 / laenge, 0);
    float2 du = richtung < 2 ? float2(quer.y, 0) : float2(laengs.x, 0);
    float2 dv = richtung < 2 ? float2(0, laengs.x) : float2(0, quer.y);
    float4 f = bild.SampleGrad(glatt, saturate(uv), du, dv);

    float kante = saturate(q.x - lo + 0.5) * saturate(hi - q.x + 0.5)
                * saturate(q.y - l + 0.5) * saturate(r - q.y + 0.5);
    f *= kante;

    // Weicher Schatten, damit das Fenster beim Start nicht ploetzlich flach wirkt.
    float2 d = float2(max(max(lo - q.x, q.x - hi), 0), max(max(l - q.y, q.y - r), 0));
    float s = schatten * exp(-dot(d, d) / 260.0) * (1 - kante);
    return float4(f.rgb, f.a + s * (1 - f.a)) * deckung;
}
