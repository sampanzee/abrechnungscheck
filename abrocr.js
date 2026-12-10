// Liest die Posten einer DIAKOVERE-Gehaltsmitteilung aus erkannten Textzeilen (Tesseract).
// Eingabe: Zeilen der linken und rechten Hälfte, jede Zeile { words: [{ text, x0, x1, y0, y1 }] }.
(function (root) {
  "use strict";
  const AMT = /^[-–]?\d{1,3}(?:\.\d{3})*,\d{2}$|^[-–]?\d+,\d{2}$/;
  const num = s => parseFloat(String(s).replace(/[–]/g, "-").replace(/\./g, "").replace(",", "."));
  const lineText = l => l.words.map(w => w.text).join(" ");
  // Posten: Schlüssel, Erkennung (tolerant gegen Lesefehler), Einheit der Menge, Spalte (lfd/vor/beide)
  const ITEMS = [
    { key: "grund", re: /entgel/i, col: "lfd" },
    { key: "kinder", re: /kinderz/i, col: "lfd" },
    { key: "vl", re: /\bVL\b.*zul|VL\s*Zul/i, col: "lfd" },
    { key: "sz", re: /schicht/i, col: "vor" },
    { key: "zg", re: /zeitgut/i, col: "vor" },
    { key: "uezz", re: /[üu]berst/i, col: "vor" },
    { key: "so", re: /sonntag/i, col: "vor" },
    { key: "ft", re: /feiertag|oster|pfingst|mai\s*\/?\s*weihn/i, col: "vor", sum: true },
    { key: "nacht", re: /nachtarb/i, col: "vor" },
    { key: "na", re: /w[äa]hrend\s*B/i, col: "vor", multi: ["na1", "na2"] },
    { key: "bd", re: /bereitschafts/i, col: "vor" },
    { key: "ftbd", re: /FZZ/i, col: "vor", sum: true },
    { key: "bdzz", re: /stufe\s*D\s*3|ZZ\s*Stu/i, col: "vor" },
    { key: "vtz", re: /vertret/i, col: "vor" },
    { key: "nef", re: /einsatz|rettungsd/i, col: "vor", sum: true },
    { key: "krank", re: /kr[kc]\.?\s*-?\s*au|krank.*auf/i, col: "vor" },
    { key: "url", re: /ur[il1]{1,2}\.?\s*-?\s*au|au\s*-?\s*s?chlag/i, col: "vor" },
    { key: "zukSZ", re: /Zu[kK]\W*SZ/i, col: "vor" },
    { key: "zuk", re: /v[eo]rst\W*Z\s*u\s*k|ind\W*verst/i, col: "both" },
    { key: "gwv", re: /\bGWV\b|geldw/i, col: "lfd" },
    { key: "nnl", re: /SV-?\s*Pflicht\s*Z/i, col: "both" },
    { key: "summe", re: /summe\s*ges|gesamtbrut/i, col: "both" }
  ];
  // Wörter nach ihrer Höhe zu Zeilen gruppieren (die Erkennung trennt Text- und Betragsspalten oft in eigene Blöcke)
  function regroup(lines) {
    const words = lines.flatMap(l => l.words).filter(w => w.text && w.text.trim());
    if (!words.length) return [];
    const hs = words.map(w => w.y1 - w.y0).sort((a, b) => a - b), mh = hs[Math.floor(hs.length / 2)] || 20;
    // Schräglage (schief oder gewölbt fotografiert): Neigung je Höhe aus den nächstgelegenen von der Erkennung gefundenen Zeilen
    const sl = lines.map(l => (l.words || []).filter(w => w.text && /[\wäöüÄÖÜ]/.test(w.text))).filter(ws => ws.length >= 2 && /[A-Za-zÄÖÜäöü]{2}/.test(ws[0].text + (ws[1] || {}).text) && /\d,\d\d$/.test(ws[ws.length - 1].text)).map(ws => {
      const a = ws[0], b = ws[ws.length - 1], dx = (b.x0 + b.x1) / 2 - (a.x0 + a.x1) / 2;
      return dx > mh * 10 ? { y: (a.y0 + a.y1) / 2, s: ((b.y0 + b.y1) / 2 - (a.y0 + a.y1) / 2) / dx } : null; }).filter(v => v && Math.abs(v.s) < 0.15);
    const slopeAt = y => { if (sl.length < 3) return 0; const n = sl.slice().sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y)).slice(0, 5).map(v => v.s).sort((a, b) => a - b); return n[Math.floor(n.length / 2)]; };
    const yOf = w => { if (w._y == null) { const cy = (w.y0 + w.y1) / 2, cx = (w.x0 + w.x1) / 2; w._y = cy - slopeAt(cy) * cx; } return w._y; };
    words.sort((a, b) => yOf(a) - yOf(b));
    const out = [];
    for (const w of words) {
      const cy = yOf(w), last = out[out.length - 1];
      if (last && Math.abs(cy - last.cy) < mh * 0.55) { last.words.push(w); last.cy = (last.cy * (last.words.length - 1) + cy) / last.words.length; }
      else out.push({ cy, words: [w] });
    }
    out.forEach(l => l.words.sort((a, b) => a.x0 - b.x0));
    return out;
  }
  const amtTok = w => { const t = w.text.replace(/[^\d,.\-–]/g, ""); return AMT.test(t) && /,\d\d$/.test(t) ? t : null; };
  // Spalten aus den rechten Kanten der Beträge ableiten: ganz rechts "Vormonate", links davon "lfd. Monat"
  function columns(lines) {
    const xs = lines.flatMap(l => l.words).filter(amtTok).map(w => w.x1).sort((a, b) => a - b);
    if (!xs.length) return null;
    const width = Math.max(...lines.flatMap(l => l.words).map(w => w.x1));
    const vor = xs[Math.floor(xs.length * 0.9)];
    const lfdCand = xs.filter(x => x < vor - width * 0.08 && x > vor - width * 0.3);
    const lfd = lfdCand.length ? lfdCand[Math.floor(lfdCand.length / 2)] : vor - width * 0.17;
    return { vor, lfd, width };
  }
  function amounts(l, cols) {
    const out = [];
    for (const w of l.words) {
      const t = amtTok(w); if (!t) continue;
      if (!cols) { out.push({ v: num(t), col: "?" }); continue; }
      const tol = cols.width * 0.05;
      if (Math.abs(w.x1 - cols.vor) < tol) out.push({ v: num(t), col: "vor" });
      else if (Math.abs(w.x1 - cols.lfd) < tol) out.push({ v: num(t), col: "lfd" });
    }
    return out;
  }
  function qtyOf(l) {
    const m = lineText(l).match(/(\d+[.,]\d{2})\s*[*x×%]{1,2}\s*(\d+[.,]\d{2})\s*(Std|Tg|Td)?/i);
    return m ? { rate: num(m[1].replace(".", ",")), q: num(m[2].replace(".", ",")) } : null;
  }
  const pctOf = l => { const m = lineText(l).match(/[*x×]\s*(\d{2,3}[.,]\d{2})\s*%/); return m ? num(m[1].replace(".", ",")) : null; };
  function parseLeft(lines, colsIn) {
    lines = regroup(lines);
    const cols = colsIn || columns(lines.filter(l => ITEMS.some(x => x.re.test(lineText(l))))), res = {}, raw = [];
    const naSeen = [];
    for (let i = 0; i < lines.length; i++) {
      const t = lineText(lines[i]);
      const it = ITEMS.find(x => x.re.test(t)); if (!it) continue;
      if (it.key === "bd" && /zz|stufe/i.test(t)) continue;
      // Betrag auf der Zeile, sonst auf einer der zwei folgenden Zeilen ohne eigenen Posten
      let am = amounts(lines[i], cols);
      for (let k = 1; !am.length && k <= 2 && i + k < lines.length; k++) {
        if (ITEMS.some(x => x.re.test(lineText(lines[i + k])))) break;
        am = amounts(lines[i + k], cols);
      }
      // Summenzeile: Vormonate-Betrag steht manchmal eine Zeile tiefer
      if (it.key === "summe" && !am.some(a => a.col === "vor") && i + 1 < lines.length) am = am.concat(amounts(lines[i + 1], cols).filter(a => a.col === "vor"));
      let q = null, calc = null, satz = null, satzPct = null;
      for (let k = 1; k <= 3 && i + k < lines.length; k++) {
        if (ITEMS.some(x => x.re.test(lineText(lines[i + k])))) break;
        const v = qtyOf(lines[i + k]);
        if (v != null) {
          q = v.q; let pct = pctOf(lines[i + k]);
          if (pct == null && i + k + 1 < lines.length && !ITEMS.some(x => x.re.test(lineText(lines[i + k + 1])))) pct = pctOf(lines[i + k + 1]);
          satz = v.rate; satzPct = pct;
          calc = Math.round(v.rate * v.q * (pct != null ? pct / 100 : 1) * 100) / 100;
          break;
        }
      }
      // Lesefehler im Betrag über Satz × Menge korrigieren
      let alt = null, ok = false;
      if (calc != null && it.col === "vor") {
        const a = am.find(x => x.col === "vor") || am[am.length - 1];
        if (!a) am = [{ v: calc, col: "vor", calc: true }];
        else if (Math.abs(a.v - calc) > 0.02) { alt = calc; a.col = "vor"; }
        else ok = true;
      }
      raw.push({ key: it.key, text: t, am, q, calc, multi: !!it.multi });
      const put = (key, a, qq) => {
        const cur = res[key] || {};
        cur.n = (cur.n || 0) + 1; cur.ok = (cur.ok == null ? true : cur.ok) && ok; if (alt != null) cur.alt = (it.sum && cur.alt != null ? cur.alt : (cur.b || 0)) + alt; else if (cur.alt != null) cur.alt += a.v;
        if (a.col === "lfd" || (a.col === "?" && it.col === "lfd")) cur.lfd = (it.sum && cur.lfd != null ? cur.lfd : 0) + a.v;
        else cur.b = (it.sum && cur.b != null ? cur.b : 0) + a.v;
        if (qq != null) cur.m = (it.sum && cur.m != null ? cur.m : 0) + qq;
        if (satz != null) { cur.satz = satz; cur.satzPct = satzPct; }
        res[key] = cur;
      };
      if (it.multi) { const key = it.multi[Math.min(naSeen.length, 1)]; naSeen.push(1); if (am.length) put(key, am[am.length - 1], q); continue; }
      if (it.col === "both") { am.forEach(a => put(it.key, a, null)); continue; }
      if (am.length) put(it.key, am[am.length - 1], q);
      else if (q != null) res[it.key] = Object.assign(res[it.key] || {}, { m: q });
    }
    // Fallback: Tage-Posten (Satz × Menge Tg), dessen Name nicht lesbar war, ist meist der Urlaubsaufschlag
    if (!res.url) for (let i = 0; i < lines.length; i++) {
      const t = lineText(lines[i]); if (!/\bT[gq]\b/.test(t)) continue;
      const v = qtyOf(lines[i]); if (!v) continue;
      const near = [i - 1, i - 2].filter(k => k >= 0).map(k => lineText(lines[k]));
      if (near.some(x => ITEMS.some(it => it.re.test(x) && it.key !== "url"))) continue;
      res.url = { m: v.q, b: Math.round(v.rate * v.q * 100) / 100, guessed: true };
      break;
    }
    return { res, raw, cols };
  }
  function parseRight(lines) {
    lines = regroup(lines);
    const cols = columns(lines), out = {};
    for (let i = 0; i < lines.length; i++) {
      const t = lineText(lines[i]);
      if (/auszahlungs/i.test(t)) { amounts(lines[i], cols).forEach(a => { out[a.col === "vor" ? "netVor" : "netLfd"] = a.v; }); }
      if (/summe\s*ges|gesa?n?mtbrut/i.test(t)) { let am = amounts(lines[i], cols); if (!am.some(a => a.col === "vor") && i + 1 < lines.length) am = am.concat(amounts(lines[i + 1], cols).filter(a => a.col === "vor")); am.forEach(a => { out[a.col === "vor" ? "summeVor" : "summeLfd"] = a.v; }); }
      const mo = t.match(/f[üu]r\s+(Januar|Februar|M[äa]rz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s+(20\d\d)/i);
      if (mo && !out.monatKey) { const M = ["januar","februar","märz","april","mai","juni","juli","august","september","oktober","november","dezember"]; const i = M.indexOf(mo[1].toLowerCase().replace("marz", "märz")); if (i >= 0) { out.monatKey = mo[2] + "-" + String(i + 1).padStart(2, "0"); out.monat = mo[1] + " " + mo[2]; } }
      if (/Jobrad/i.test(t) && !/GWV/i.test(t)) { const am = amounts(lines[i], null); if (am.length) out.jobrad = am[am.length - 1].v; }
      if (/Sachbezug/i.test(t)) { const am = amounts(lines[i], null); if (am.length) out.sachbezug = am[am.length - 1].v; }
      if (/berweisungs/i.test(t)) { const am = amounts(lines[i], null); if (am.length) out.ueberw = am[am.length - 1].v; }
    }
    return out;
  }
  const fmt = v => v == null ? "" : v.toFixed(2).replace(".", ",");
  // Ergebnis im Format der App: { key: { m, b } }, plus Summenabgleich
  function toAbr(left, right) {
    const r = left.res, abr = {};
    for (const k of ["grund", "kinder"]) if (r[k] && (r[k].lfd != null || r[k].b != null)) abr[k] = { b: fmt(r[k].lfd != null ? r[k].lfd : r[k].b) };
    for (const k of ["sz", "zg", "uezz", "so", "ft", "nacht", "na1", "na2", "bd", "bdzz", "ftbd", "vtz", "nef", "url", "krank"]) if (r[k]) { abr[k] = { m: r[k].m != null ? fmt(r[k].m) : "", b: fmt(r[k].b != null ? r[k].b : r[k].lfd) }; if (r[k].ok) abr[k].ok = true; if (r[k].alt != null) abr[k].alt = fmt(r[k].alt); if (r[k].guessed) abr[k].guessed = true; if (r[k].satz != null) { abr[k].s = fmt(r[k].satz); if (r[k].satzPct != null && Math.abs(r[k].satzPct - 100) > 0.01) abr[k].sp = fmt(r[k].satzPct); } }
    r.summe = r.summe || {};
    if (right.summeLfd != null) r.summe.lfd = right.summeLfd;
    if (right.summeVor != null) r.summe.b = right.summeVor;
    if (r.summe.lfd != null && r.grund && r.grund.lfd != null) {
      const vl = r.vl && r.vl.lfd != null ? r.vl.lfd : 0, kinder = Math.round((r.summe.lfd - r.grund.lfd - vl) * 100) / 100;
      // nur korrigieren, wenn eine Kinderzulage-Zeile gelesen wurde; ohne Zeile gibt es keine Kinderzulage
      if ((abr.kinder || r.kinder) && kinder >= 0 && kinder <= 700 && (!abr.kinder || Math.abs(parseFloat(abr.kinder.b.replace(",", ".")) - kinder) > 0.02)) abr.kinder = { b: fmt(kinder) };
    }
    if (r.summe && r.summe.lfd != null) abr.summeLfd = { b: fmt(r.summe.lfd) };
    if (r.zuk) { if (r.zuk.lfd != null) abr.zukL = { b: fmt(r.zuk.lfd) }; if (r.zuk.b != null) abr.zukV = { b: fmt(r.zuk.b) }; }
    if (r.zukSZ && r.zukSZ.b != null) abr.zukSZ = { b: fmt(r.zukSZ.b) };
    const gwv = r.gwv ? (r.gwv.lfd != null ? r.gwv.lfd : r.gwv.b) : right.sachbezug;
    if (gwv != null) abr.gwv = { b: fmt(Math.abs(gwv)) };
    if (right.jobrad != null) abr.jobrad = { b: fmt(Math.abs(right.jobrad)) };
    if (r.nnl) { if (r.nnl.lfd != null) abr.nnlL = { b: fmt(r.nnl.lfd) }; if (r.nnl.b != null) abr.nnlV = { b: fmt(r.nnl.b) }; }
    if (right.netLfd != null) abr.netLfd = { b: fmt(right.netLfd) };
    if (right.netVor != null) abr.netVor = { b: fmt(right.netVor) };
    // Summenabgleich Vormonate
    const sumVor = Object.entries(abr).filter(([k]) => !["grund", "kinder", "netLfd", "netVor", "nnlL", "nnlV", "summeLfd"].includes(k)).reduce((s, [, v]) => s + (parseFloat(String(v.b).replace(",", ".")) || 0), 0);
    const VOR = ["sz", "zg", "uezz", "so", "ft", "nacht", "na1", "na2", "bd", "bdzz", "ftbd", "vtz", "nef", "url", "krank"];
    const val = k => abr[k] ? parseFloat(String(abr[k].b).replace(",", ".")) || 0 : 0;
    const sumOf = () => Math.round(VOR.reduce((s, k) => s + val(k), 0) * 100) / 100;
    const check = { sumVor: sumOf(), summeVor: r.summe.b != null ? r.summe.b : null, summeLfd: r.summe.lfd != null ? r.summe.lfd : null, ueberw: right.ueberw != null ? right.ueberw : null };
    // Summe passt nicht: einen Posten durch Satz × Menge ersetzen, wenn die Summe dann stimmt
    if (check.summeVor != null && Math.abs(check.sumVor - check.summeVor) >= 0.02) {
      for (const k of VOR) if (abr[k] && abr[k].alt) { const old = abr[k].b; abr[k].b = abr[k].alt; if (Math.abs(sumOf() - check.summeVor) < 0.02) { delete abr[k].alt; break; } abr[k].b = old; }
      check.sumVor = sumOf();
    }
    check.okVor = check.summeVor != null && Math.abs(check.sumVor - check.summeVor) < 0.02;
    if (check.okVor) VOR.forEach(k => { if (abr[k]) abr[k].ok = true; });
    const nl = abr.netLfd ? val("netLfd") : null, nv = abr.netVor ? val("netVor") : null;
    check.okNet = check.ueberw != null && nl != null && nv != null && Math.abs(nl + nv - check.ueberw) < 0.02;
    if (check.okNet) { abr.netLfd.ok = abr.netVor.ok = true; }
    const lfd = (abr.grund ? val("grund") : NaN) + (abr.kinder ? val("kinder") : 0) + (r.vl && r.vl.lfd != null ? r.vl.lfd : 0) + (abr.gwv ? val("gwv") : 0);
    check.okLfd = check.summeLfd != null && Math.abs(lfd - check.summeLfd) < 0.02;
    if (check.okLfd && abr.gwv) abr.gwv.ok = true;
    return { abr, check };
  }
  // Persönliche Merkmale für die Einrichtung (Kopf der Gehaltsmitteilung und Abzüge)
  function parseProfile(leftLines, rightLines) {
    const T = [...regroup(leftLines), ...regroup(rightLines)].map(l => lineText(l).replace(/(\d)\s+,(\d)/g, "$1,$2"));
    const P = {}, find = re => { for (const t of T) { const m = t.match(re); if (m) return m; } return null; };
    const amt = re => { const m = find(re); return m ? Math.abs(num(m[1])) : null; };
    for (let i = 0; i < T.length; i++) {
      if (/Tar-?Grp/i.test(T[i]) && T[i + 1]) { const m = T[i + 1].match(/\bA\s*(IV|III|II|I)\b\.?\s+\S+\s+(\d{1,2})\b/); if (m) { P.grp = "A " + m[1]; P.stf = String(+m[2]); } }
      if (/TZ-?Z/i.test(T[i]) && T[i + 1]) { const m = T[i + 1].match(/(\d{1,2},\d{2,4})/); if (m) P.woStd = Math.round(num(m[1]) * 100) / 100; }
      if (/\d{2}\.\d{2}\.\d{2}\b/.test(T[i]) && /\d{8}[A-Z]\d{3}|\d{11,12}/.test(T[i])) {
        const after = T[i].split(/\d{8}[A-Z]\d{3}|\d{11,12}/)[1] || "", toks = after.split(/[\s|\\'!]+/).filter(Boolean);
        const st = toks.find(t => /^[1-6]$/.test(t)); if (st) P.stkl = st;
        const kf = toks.find(t => /^\d,\d$/.test(t)); if (kf) P.zkf = num(kf);
        P.kist = toks.some(t => /^(ev|rk|ak|lt|rf|fr)$/i.test(t)) ? "9" : "0";
      }
    }
    const pv = find(/PV-?Satz\s*(\d,\d{2})/i); if (pv) { const v = num(pv[1]); P.pvSatz = v; const map = { 1.8: 1, 1.55: 2, 1.3: 3, 1.05: 4, 0.8: 5 }; if (v >= 2.3) { P.pvKinder = 0; P.pvKinderlos = true; } else if (map[v] != null) { P.pvKinder = map[v]; P.pvKinderlos = false; } }
    P.entgelt = amt(/JLL\s*Entgelt\s+(-?[\d.]+,\d{2})/i);
    P.kinderzulage = amt(/Kinderzul\w*\s+(-?[\d.]+,\d{2})/i);
    P.vl = amt(/VL[\s-]*Zulage\s+(-?[\d.]+,\d{2})/i);
    P.schichtzulage = amt(/Schichtzul\w*\s+(-?[\d.]+,\d{2})/i);
    P.nnn = amt(/NNN\s*Zuschuss\D*?(-?[\d.]+,\d{2})/i);
    P.nnlL = amt(/NNL\s*SV-?Pflicht\w*\D*?(-?[\d.]+,\d{2})/i);
    P.kvAN = amt(/AN-?Beitrag\s*zur\s*KV\s+(-?[\d.]+,\d{2})/i);
    P.zbAN = amt(/AN-?Beitrag\s*zum\s*ZB\s+(-?[\d.]+,\d{2})/i);
    P.rvAN = amt(/AN-?Beitrag\s*zur\s*RV\s+(-?[\d.]+,\d{2})/i);
    P.bveGesamt = amt(/Gesamtbeitrag\s*BVE\s+(-?[\d.]+,\d{2})/i);
    P.pkvKV = amt(/Zusch\S*\s*frei\S*\s*KV\s+(-?[\d.]+,\d{2})/i);
    P.pkvPV = amt(/Zusch\S*\s*frei\S*\s*PV\s+(-?[\d.]+,\d{2})/i);
    P.jobrad = amt(/LR\s*Jobrad\s+(-?[\d.]+,\d{2})/i);
    P.zvAN = amt(/AN-?Beitrag\s*ZV\s+(-?[\d.]+,\d{2})/i);
    P.unterstuetzung = amt(/Unterst\S*Kasse\s+(-?[\d.]+,\d{2})/i);
    P.vwl = amt(/Vw-?Leistung\s+(-?[\d.]+,\d{2})/i);
    const kk = find(/\b(AOK|TK|Techniker|Barmer|DAK|IKK|KKH|HEK|hkk|BKK|Knappschaft)\b[^|]*/i); if (kk) P.kasse = kk[0].replace(/\s+(ZV|zw|zVx|ZVK).*$/i, "").trim();
    Object.keys(P).forEach(k => { if (P[k] == null || Number.isNaN(P[k])) delete P[k]; });
    return P;
  }
  // Umbruch: passt die linke Spalte nicht aufs Blatt, geht sie oben rechts weiter (bis „Summe Gesamtbrutto“)
  function continuation(L, rightLines) {
    const rl = regroup(rightLines), iS = rl.findIndex(l => /summe\s*ges|gesa?n?mtbrut/i.test(lineText(l)));
    if (iS <= 0) return;
    const cont = rl.slice(0, iS), fi = cont.findIndex(l => ITEMS.some(x => x.re.test(lineText(l))));
    const head = fi < 0 ? cont : cont.slice(0, fi), last = L.raw[L.raw.length - 1];
    // „Satz × Menge“ oben rechts gehört zum letzten Posten links, wenn dort keine Menge steht
    if (last && last.q == null && !last.multi && L.res[last.key]) {
      for (let k = 0; k < head.length; k++) {
        const v = qtyOf(head[k]); if (!v) continue;
        let pct = pctOf(head[k]); if (pct == null && k + 1 < head.length) pct = pctOf(head[k + 1]);
        const calc = Math.round(v.rate * v.q * (pct != null ? pct / 100 : 1) * 100) / 100, cur = L.res[last.key];
        cur.m = v.q; cur.satz = v.rate; cur.satzPct = pct;
        const b = cur.b != null ? cur.b : cur.lfd;
        if (b == null) cur.b = calc; else if (Math.abs(b - calc) <= 0.02) cur.ok = true; else cur.alt = calc;
        last.q = v.q; last.calc = calc; break;
      }
    }
    if (fi >= 0) {
      const C = parseLeft(cont.slice(fi), columns(rl));
      for (const [k, v] of Object.entries(C.res)) {
        if (C.res[k].guessed) continue;
        if (!L.res[k]) { L.res[k] = v; continue; }
        const cur = L.res[k]; // gleicher Posten auf beiden Seiten: addieren
        if (v.b != null) cur.b = (cur.b || 0) + v.b; if (v.lfd != null) cur.lfd = (cur.lfd || 0) + v.lfd; if (v.m != null) cur.m = (cur.m || 0) + v.m; cur.ok = cur.ok && v.ok;
      }
      L.raw.push(...C.raw);
    }
  }
  function parse(leftLines, rightLines) { const L = parseLeft(leftLines), R = parseRight(rightLines); continuation(L, rightLines); return Object.assign(toAbr(L, R), { raw: L.raw, monatKey: R.monatKey || null, monat: R.monat || null, profil: parseProfile(leftLines, rightLines) }); }
  // Mehrere Lesedurchgänge zusammenführen: bestätigte Werte (Satz × Menge, Summen) zuerst, sonst Mehrheit.
  // "sure": bestätigt oder in zwei Durchgängen gleich gelesen.
  function combine(results) {
    if (results.length === 1) { const r = results[0]; Object.values(r.abr).forEach(v => { v.sure = !!v.ok; }); return r; }
    const keys = [...new Set(results.flatMap(r => Object.keys(r.abr)))], abr = {};
    for (const k of keys) {
      const c = results.map(r => r.abr[k]).filter(Boolean);
      const okC = c.find(v => v.ok);
      const cnt = new Map(); c.forEach(v => cnt.set(v.b, (cnt.get(v.b) || 0) + 1));
      const best = okC || c.slice().sort((a, b) => cnt.get(b.b) - cnt.get(a.b))[0];
      const m = c.map(v => v.m).find(x => x) || best.m || "";
      abr[k] = Object.assign({}, best, { m, sure: !!okC || cnt.get(best.b) >= 2 });
    }
    const check = Object.assign({}, results.find(r => r.check.okVor) ? results.find(r => r.check.okVor).check : results[0].check);
    // Merkmale: je Feld der häufigste gelesene Wert
    const profil = {}; [...new Set(results.flatMap(r => Object.keys(r.profil || {})))].forEach(k => { const cnt = new Map(); results.forEach(r => { if (r.profil && r.profil[k] != null) { const v = JSON.stringify(r.profil[k]); cnt.set(v, (cnt.get(v) || 0) + 1); } }); profil[k] = JSON.parse([...cnt.entries()].sort((a, b) => b[1] - a[1])[0][0]); });
    const mk = results.find(r => r.monatKey);
    return { abr, check, raw: results[0].raw, monatKey: mk ? mk.monatKey : null, monat: mk ? mk.monat : null, profil };
  }
  const allSure = r => Object.entries(r.abr).every(([k, v]) => k === "summeLfd" || v.ok) && r.check.okVor && (r.check.ueberw == null || r.check.okNet);
  root.AbrOCR = { parseProfile, parse, parseLeft, parseRight, combine, allSure };
})(typeof window !== "undefined" ? window : globalThis);
