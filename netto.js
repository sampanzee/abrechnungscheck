// Netto-Schätzung je Abrechnung: laufender Monat + aufgerollte Zulagen der Vormonate. Werte 2026, Beträge in Euro.
(function (root) {
  "use strict";
  const L = root.Lohnsteuer;
  const SV = { 2026: { BBGKV: 5812.50, BBGRV: 8450, KV: 7.3, AV: 1.3 } };
  const c = v => Math.round(v * 100 + 1e-7) / 100;
  function pvAN(p) { if (p.pvKinderlos) return 2.4; return 1.8 - Math.min(4, Math.max(0, (p.pvKinder || 0) - 1)) * 0.25; }
  function lstOpts(p, jahr) { return { jahr, stkl: p.stkl, zkf: p.zkf, kvz: p.kvz, pvKinder: p.pvKinder, pvKinderlos: p.pvKinderlos, rv: true, av: true, kist: p.kist, pkv: p.pkv, pkvBeitrag: p.pkvBasis || p.pkvBeitrag, pkvZuschuss: p.pkvZuschuss }; }
  // Sozialversicherung (Arbeitnehmeranteil) auf ein SV-Brutto, optional nur der Teil oberhalb von "schon"
  function sv(p, jahr, brutto, schon) {
    const S = SV[jahr] || SV[2026]; schon = schon || 0;
    const kvB = Math.max(0, Math.min(brutto + schon, S.BBGKV) - Math.min(schon, S.BBGKV));
    const rvB = Math.max(0, Math.min(brutto + schon, S.BBGRV) - Math.min(schon, S.BBGRV));
    const r = { kv: 0, zb: 0, pv: 0, av: c(rvB * S.AV / 100), rv: 0, bve: 0, bveZuschuss: 0 };
    if (!p.pkv) { r.kv = c(kvB * S.KV / 100); r.zb = c(kvB * p.kvz / 200); r.pv = c(kvB * pvAN(p) / 100); }
    if (p.versorgungswerk) { r.bve = c(rvB * p.bveSatz / 100); r.bveZuschuss = c(r.bve / 2); }
    else r.rv = c(rvB * 9.3 / 100);
    r.summe = c(r.kv + r.zb + r.pv + r.av + r.rv + r.bve - r.bveZuschuss);
    return r;
  }
  // nnlL/nnlV: steuerfreie, aber sozialversicherungspflichtige ZV-Umlage („NNL SV-PflichtZV“), lfd. Monat / Vormonate
  // a: { jahr, entgelt, kinder, vl, arbeitsJahr, entgeltArbeitsmonat, kinderArbeitsmonat, vlArbeitsmonat, zulagenStpfl, zulagenFrei, zeitguthaben }
  function abrechnung(p, a) {
    const zvAN = v => c(v * (p.zvSatz || 0) / 100);
    // laufender Monat
    // zukL/zukV/zukSZ: individuell versteuerte ZV-Umlage („ind-verstZUK“, „IndV-Zuk-SZ“), wird versteuert, aber nicht ausgezahlt
    // gwv: geldwerter Vorteil Jobrad (versteuert, als Sachbezug wieder einbehalten); jobrad: Leasingrate, vom Netto abgezogen
    const zukL = a.zukL || 0, zukV = a.zukV || 0, zukSZ = a.zukSZ || 0, gwv = a.gwv || 0, jobrad = a.jobrad || 0;
    const bruttoL = c(a.entgelt + a.kinder + a.vl);
    const zvL = zvAN(a.entgelt - jobrad); // Jobrad-Leasing mindert das ZV-pflichtige Entgelt (geprüft an einer Abrechnung: 1,3 % × (Entgelt − Leasingrate))
    const stpflL = c(bruttoL + zukL + gwv - (p.entgeltumwandlung || 0) - zvL);
    const tL = L.monat(lstOpts(p, a.jahr), stpflL, 0);
    const svL = sv(p, a.jahr, c(stpflL + (a.nnlL || 0)), 0);
    // PKV: Zuschuss kommt steuerfrei dazu; den Beitrag zieht nur ab, wer ihn über den Arbeitgeber zahlt
    const pkvNetto = p.pkv ? c((p.pkvZuschuss || 0) - (p.pkvUeberAG ? (p.pkvBeitrag || 0) : 0)) : 0;
    const auszL = c(bruttoL - tL.lst - tL.soli - tL.kist - svL.summe - zvL - (p.entgeltumwandlung || 0) - (p.vwlSparrate || 0) + (p.agZuschussFrei || 0) + pkvNetto - jobrad);
    // Vormonate: aufgerollt im Arbeitsmonat
    const stpflArb = c(a.entgeltArbeitsmonat + a.kinderArbeitsmonat + a.vlArbeitsmonat + (a.zukArb != null ? a.zukArb : zukL) + gwv - (p.entgeltumwandlung || 0) - zvAN(a.entgeltArbeitsmonat - jobrad));
    const zvV = zvAN(a.zulagenStpfl - (a.zulagenNichtZV || 0) + a.zeitguthaben);
    const nz = c(a.zulagenStpfl + zukV - zvV);
    const o = lstOpts(p, a.arbeitsJahr);
    const t0 = L.monat(o, stpflArb, 0), t1 = L.monat(o, stpflArb + nz, 0);
    let lstV = c(t1.lst - t0.lst), soliV = c(t1.soli - t0.soli), kistV = c(t1.kist - t0.kist);
    const sonst = c(a.zeitguthaben + zukSZ);
    if (sonst > 0) { const s = L.monat(o, stpflArb + nz, sonst, (stpflArb + nz) * 12); lstV = c(lstV + s.lstSonst); soliV = c(soliV + s.soliSonst); kistV = c(kistV + s.kistSonst); }
    const svV = sv(p, a.arbeitsJahr, c(nz + sonst + (a.nnlV || 0)), stpflArb);
    const bruttoV = c(a.zulagenStpfl + a.zulagenFrei + a.zeitguthaben);
    const auszV = c(bruttoV - lstV - soliV - kistV - svV.summe - zvV);
    return { lfd: { brutto: bruttoL, lst: tL.lst, soli: tL.soli, kist: tL.kist, sv: svL, zv: zvL, ausz: auszL },
             vor: { brutto: bruttoV, lst: lstV, soli: soliV, kist: kistV, sv: svV, zv: zvV, ausz: auszV },
             ueberweisung: c(auszL + auszV) };
  }
  root.Netto = { abrechnung, sv, SV };
})(typeof window !== "undefined" ? window : globalThis);
