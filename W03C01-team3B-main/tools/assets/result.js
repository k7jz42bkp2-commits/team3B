/* 기능 B — 올해 평가 결과 계산기 (③ 담당).
 * 저장소는 common.js의 loadData/saveData로만 씁니다. 이 페이지가 쓰는 칸은 bonus 하나입니다(design.md 2절).
 */
(function () {
  "use strict";

  var REVIEW = "담당 검토 후 확정";

  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === "text") e.textContent = attrs[k];
        else e.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) { e.appendChild(c); });
    return e;
  }

  function isNum(v) {
    return typeof v === "number" && isFinite(v);
  }

  // 평가 대상 해, 직전 1년, 직전 2년
  function yearsOf(data) {
    return [data.evalYear, data.evalYear - 1, data.evalYear - 2];
  }

  // 계산에 필요한 것이 저장돼 있는지 본다. 빠진 것 목록(없으면 빈 배열)
  function missingParts(data) {
    var miss = [];
    if (!isNum(data.evalYear)) {
      miss.push("평가 대상 해");
    } else {
      yearsOf(data).forEach(function (y) {
        if (!data.files || !data.files[String(y)]) miss.push(y + "년 원자료");
      });
    }
    var c = data.criteria || {};
    if (!isNum(c.fullScore) || !isNum(c.baseScore)) miss.push("만점·기본점수");
    else if (!(c.fullScore > c.baseScore)) miss.push("만점·기본점수(만점이 기본점수보다 커야 함)");
    if (!Array.isArray(data.counts) || data.counts.length === 0) miss.push("원자료 집계");
    if (!data.complexes || Object.keys(data.complexes).length === 0) miss.push("단지 목록");
    return miss;
  }

  function renderSummary(data) {
    var box = document.getElementById("summary");
    box.textContent = "";
    var miss = missingParts(data);
    if (miss.length) {
      box.appendChild(el("p", { "class": "error",
        text: "계산하지 않았습니다. 기능 A(평가기준 계산기)에서 먼저 저장하세요. 빠진 것: " + miss.join(", ") }));
      box.appendChild(el("p", {}, [el("a", { href: "criteria.html", text: "평가기준 계산기로 가기" })]));
      return false;
    }
    var y = yearsOf(data);
    var rows = [
      ["평가 대상 해", String(y[0])],
      ["비교 연도(직전 1년·직전 2년)", y[1] + " · " + y[2]],
      ["만점 · 기본점수", data.criteria.fullScore + " · " + data.criteria.baseScore],
      ["지역본부 수", String((data.regions || []).length)],
      ["단지 수", String(Object.keys(data.complexes).length)]
    ];
    var tbody = el("tbody", {}, rows.map(function (r) {
      return el("tr", {}, [el("th", { text: r[0] }), el("td", { text: r[1] })]);
    }));
    box.appendChild(el("table", {}, [tbody]));
    box.appendChild(el("p", { "class": "muted", text: "기준을 바꾸려면 기능 A에서 고쳐 저장한 뒤 이 페이지를 다시 여세요. 결과는 \"" + REVIEW + "\"입니다." }));
    return true;
  }

  // ---- R2: 집계와 공가율 --------------------------------------------------

  // 소수 d자리까지 반올림(0에서 먼 쪽으로). 지수 표기로 반올림해 1.005 같은 부동소수 오차를 피한다
  function roundTo(x, d) {
    var sign = x < 0 ? -1 : 1, a = Math.abs(x);
    if (String(a).indexOf("e") >= 0) return sign * Number(a.toFixed(d)); // 아주 작거나 큰 수
    return sign * Number(Math.round(Number(a + "e" + d)) + "e-" + d);
  }

  // 공가율(%)은 소수 다섯째 자리까지(여섯째 자리 반올림) — PRD 3-3
  function round5(x) {
    return roundTo(x, 5);
  }

  // 공가율(%) — 관리호수가 0이면 null(0으로 나누지 않음)
  function vacancyRate(vacant, total) {
    if (!(total > 0)) return null;
    return round5(vacant / total * 100);
  }

  function regionOfCode(data, code) {
    var c = data.complexes[code];
    return c && c.region ? String(c.region).trim() : "";
  }

  // 지역본부 목록: 저장된 regions 순서 + 단지에 지정됐는데 목록에 없는 이름
  function regionList(data) {
    var list = [], seen = {};
    (data.regions || []).concat(Object.keys(data.complexes).sort().map(function (c) {
      return regionOfCode(data, c);
    })).forEach(function (r) {
      if (r && !seen[r]) { seen[r] = true; list.push(r); }
    });
    return list;
  }

  // 키별·연도별 {total, vacant} 합계. keyFn이 ""를 돌려주면 그 건은 더하지 않는다
  function sumBy(data, keyFn) {
    var out = {};
    data.counts.forEach(function (k) {
      var key = keyFn(k);
      if (!key) return;
      var y = String(k.year);
      out[key] = out[key] || {};
      out[key][y] = out[key][y] || { total: 0, vacant: 0 };
      out[key][y].total += Number(k.total) || 0;
      out[key][y].vacant += Number(k.vacant) || 0;
    });
    return out;
  }

  function aggregate(data) {
    return {
      byComplex: sumBy(data, function (k) { return k.code; }),
      bySupply: sumBy(data, function (k) { return k.supplyType; }),
      byRegion: sumBy(data, function (k) { return regionOfCode(data, k.code); })
    };
  }

  function fmtRate(r) {
    return r === null ? "—" : r.toFixed(5);
  }

  // 행 = [이름 칸들..., 연도별 합계 객체] 로 3개년 표를 그린다
  function yearTable(years, headNames, rows) {
    var head1 = el("tr", {}, headNames.map(function (h) {
      return el("th", { rowspan: "2", text: h });
    }).concat(years.map(function (y) {
      return el("th", { colspan: "3", text: y + "년" });
    })));
    var head2 = el("tr", {}, []);
    years.forEach(function () {
      ["관리호수", "공가호수", "공가율(%)"].forEach(function (h) {
        head2.appendChild(el("th", { "class": "num", text: h }));
      });
    });
    var body = el("tbody", {}, rows.map(function (r) {
      var tr = el("tr", {}, r.names.map(function (n) { return el("td", { text: n }); }));
      years.forEach(function (y) {
        var s = (r.sums || {})[String(y)] || { total: 0, vacant: 0 };
        tr.appendChild(el("td", { "class": "num", text: String(s.total) }));
        tr.appendChild(el("td", { "class": "num", text: String(s.vacant) }));
        tr.appendChild(el("td", { "class": "num", text: fmtRate(vacancyRate(s.vacant, s.total)) }));
      });
      return tr;
    }));
    return el("table", {}, [el("thead", {}, [head1, head2]), body]);
  }

  function put(id, node) {
    var box = document.getElementById(id);
    box.textContent = "";
    box.appendChild(node);
  }

  function renderWarnings(data, years) {
    var box = document.getElementById("warnings");
    box.textContent = "";
    var codes = {};
    Object.keys(data.complexes).forEach(function (c) { codes[c] = true; });
    data.counts.forEach(function (k) { codes[k.code] = true; });
    var none = Object.keys(codes).sort().filter(function (c) { return !regionOfCode(data, c); });
    if (none.length) {
      box.appendChild(el("p", { "class": "warn", text: "지역본부 미지정 단지 " + none.length + "개: " +
        none.map(function (c) { return c + (data.complexes[c] ? "(" + data.complexes[c].name + ")" : ""); }).join(", ") +
        " — 지역본부 합계에서 뺐습니다. 기능 A에서 지정하세요." }));
    }
    years.forEach(function (y) {
      var f = data.files[String(y)] || {};
      var n = Number(f.excludedRows) || 0;
      if (n > 0) {
        box.appendChild(el("p", { "class": "warn", text: y + "년 원자료(" + (f.fileName || "") + "): 공가여부가 1·0이 아닌 행 " +
          n + "행을 계산에서 뺐습니다(원자료 " + f.rowCount + "행 중 집계 " + f.usedRows + "행). 행 위치는 기능 A 경고에서 볼 수 있습니다." }));
      }
    });
    if (!box.firstChild) box.appendChild(el("p", { "class": "ok", text: "경고 없음" }));
  }

  function renderRates(data, years, agg) {
    put("byComplex", yearTable(years, ["단지코드", "단지명", "지역본부"],
      Object.keys(agg.byComplex).sort().map(function (c) {
        var info = data.complexes[c] || {};
        return { names: [c, info.name || "", regionOfCode(data, c) || "미지정"], sums: agg.byComplex[c] };
      })));
    put("bySupply", yearTable(years, ["공급유형"],
      Object.keys(agg.bySupply).sort().map(function (t) {
        return { names: [t], sums: agg.bySupply[t] };
      })));
    put("byRegion", yearTable(years, ["지역본부"],
      regionList(data).map(function (r) {
        return { names: [r], sums: agg.byRegion[r] };
      })));
  }

  // ---- R3: 개선율·점수·가점·최종 점수 --------------------------------------

  // 지역본부 하나의 평가. 공가율은 round5 값, 평균·개선율·점수는 반올림하지 않은 값(표시할 때만 반올림)
  function scoreRegion(sums, years, criteria) {
    var rate = years.map(function (y) {
      var s = (sums || {})[String(y)];
      return s ? vacancyRate(s.vacant, s.total) : null;
    });
    var full = criteria.fullScore, base = criteria.baseScore;
    var out = { rate: rate[0], avg: null, imp: null, score: null, note: "" };
    if (rate[0] === null || rate[1] === null || rate[2] === null) {
      out.note = "자료 없음(관리호수 0인 해가 있어 계산하지 않음)";
      return out;
    }
    out.avg = (rate[1] + rate[2]) / 2;
    if (out.avg === 0) {
      out.score = full;
      out.note = "직전 2개년 평균 0% → 만점";
      return out;
    }
    out.imp = (out.avg - rate[0]) / out.avg * 100;
    if (out.imp >= 30) {
      out.score = full;
      out.note = "개선율 +30% 이상 → 만점";
    } else if (out.imp <= -30) {
      out.score = base;
      out.note = "개선율 −30% 이하 → 기본점수";
    } else {
      out.score = base + (full - base) * (out.imp + 30) / 60;
    }
    return out;
  }

  // 가점 입력값 → {value} 또는 {error}. 빈칸은 0
  function parseBonus(text) {
    var t = String(text).trim();
    if (t === "") return { value: 0 };
    var n = Number(t);
    if (!isFinite(n)) return { error: "숫자가 아닙니다" };
    return { value: n };
  }

  function finalScore(score, bonus, full) {
    if (score === null) return null;
    return Math.min(score + bonus, full);
  }

  function fmt2(x) {
    return x === null ? "—" : roundTo(x, 2).toFixed(2);
  }

  function savedBonus(data, region) {
    var b = (data.bonus || {})[region];
    return isNum(b) ? b : 0;
  }

  function renderScores(data, years, agg) {
    var full = data.criteria.fullScore;
    var head = ["지역본부", "올해 공가율(%)", "직전 2개년 평균(%)", "개선율(%)", "점수", "가점", "최종 점수", "비고", "확정 여부"];
    var thead = el("thead", {}, [el("tr", {}, head.map(function (h, i) {
      return el("th", { "class": i >= 1 && i <= 6 ? "num" : "", text: h });
    }))]);
    var tbody = el("tbody", {}, regionList(data).map(function (r) {
      var s = scoreRegion(agg.byRegion[r], years, data.criteria);
      var bonus = savedBonus(data, r);
      var fin = finalScore(s.score, bonus, full);
      var notes = s.note ? [s.note] : [];
      if (s.score !== null && s.score + bonus > full) notes.push("점수 + 가점 > 만점 → 만점");
      var input = el("input", { type: "text", "class": "bonus", "data-region": r, value: String(bonus), size: "6" });
      return el("tr", {}, [
        el("td", { text: r }),
        el("td", { "class": "num", text: fmtRate(s.rate) }),
        el("td", { "class": "num", text: s.avg === null ? "—" : round5(s.avg).toFixed(5) }),
        el("td", { "class": "num", text: fmt2(s.imp) }),
        el("td", { "class": "num", text: fmt2(s.score) }),
        el("td", { "class": "num" }, [input]),
        el("td", { "class": "num", text: fmt2(fin) }),
        el("td", { text: notes.join(" / ") }),
        el("td", { text: REVIEW })
      ]);
    }));
    put("scoreTable", el("table", {}, [thead, tbody]));
  }

  // 가점 저장: 숫자인 칸만 bonus에 반영하고, 숫자가 아닌 칸은 반영하지 않고 안내한다
  function onBonusSave() {
    var data = loadData();
    var bonus = Object.assign({}, data.bonus || {});
    var bad = [];
    Array.prototype.forEach.call(document.querySelectorAll("#scoreTable input.bonus"), function (inp) {
      var r = inp.getAttribute("data-region");
      var res = parseBonus(inp.value);
      if (res.error) bad.push(r + "(\"" + inp.value + "\")");
      else bonus[r] = res.value;
    });
    data.bonus = bonus;
    var ok = saveData(data);
    render(data);
    var box = document.getElementById("bonusMsg");
    box.textContent = "";
    if (!ok) {
      box.appendChild(el("p", { "class": "error", text: "브라우저 저장소에 저장하지 못했습니다." }));
      return;
    }
    if (bad.length) {
      box.appendChild(el("p", { "class": "warn", text: "가점이 숫자가 아니어서 반영하지 않은 지역본부: " + bad.join(", ") +
        " — 이전 값을 그대로 두었습니다. 숫자로 다시 넣으세요." }));
    }
    box.appendChild(el("p", { "class": "ok", text: "숫자인 가점을 저장하고 최종 점수를 다시 계산했습니다. 결과는 \"" + REVIEW + "\"입니다." }));
  }

  // ---- R4: 검산 -----------------------------------------------------------

  // 그 해 합계 {total, vacant} — groups는 sumBy 결과
  function yearTotal(groups, y) {
    var t = { total: 0, vacant: 0 };
    Object.keys(groups).forEach(function (k) {
      var s = groups[k][String(y)];
      if (s) { t.total += s.total; t.vacant += s.vacant; }
    });
    return t;
  }

  // 연도별 검산 항목 [{year, item, values:[[이름, 값]...], ok}]
  function buildChecks(data, years, agg) {
    // 지역본부별 합계(미지정 포함) — 미지정은 따로 묶어 더한다
    var byRegionAll = sumBy(data, function (k) { return regionOfCode(data, k.code) || "(미지정)"; });
    var list = [];
    years.forEach(function (y) {
      var f = data.files[String(y)] || {};
      var raw = Number(f.usedRows);
      var cx = yearTotal(agg.byComplex, y);
      var rg = yearTotal(byRegionAll, y);
      var un = (byRegionAll["(미지정)"] || {})[String(y)] || { total: 0, vacant: 0 };
      var sp = yearTotal(agg.bySupply, y);
      var unNote = " (미지정 " + un.total + "호 포함)";
      list.push({ year: y, item: "관리호수: 원자료 행 수 = 단지별 합계 = 지역본부별 합계",
        values: [["원자료 행 수(집계)", raw], ["단지별 합계", cx.total], ["지역본부별 합계" + unNote, rg.total]],
        ok: raw === cx.total && cx.total === rg.total });
      list.push({ year: y, item: "공가호수: 단지별 합계 = 지역본부별 합계",
        values: [["단지별 합계", cx.vacant], ["지역본부별 합계 (미지정 " + un.vacant + "호 포함)", rg.vacant]],
        ok: cx.vacant === rg.vacant });
      list.push({ year: y, item: "공급유형별 관리호수 합계 = 전체 관리호수",
        values: [["공급유형별 합계", sp.total], ["전체 관리호수(원자료 행 수)", raw]],
        ok: sp.total === raw });
    });
    return list;
  }

  function renderChecks(data, years, agg) {
    var list = buildChecks(data, years, agg);
    var thead = el("thead", {}, [el("tr", {}, ["연도", "항목", "대조한 값", "결과"].map(function (h) {
      return el("th", { text: h });
    }))]);
    var tbody = el("tbody", {}, list.map(function (c) {
      return el("tr", {}, [
        el("td", { text: String(c.year) }),
        el("td", { text: c.item }),
        el("td", { text: c.values.map(function (v) { return v[0] + " " + v[1]; }).join(" / ") }),
        el("td", {}, [el("span", { "class": c.ok ? "badge ok" : "badge bad", text: c.ok ? "일치" : "불일치" })])
      ]);
    }));
    put("checks", el("table", {}, [thead, tbody]));
    document.getElementById("checks").appendChild(el("p", { "class": "muted",
      text: "원자료의 공가여부 1 행 수는 저장 모양(design.md 2절 files)에 없어 공가호수는 단지별·지역본부별 합계끼리만 대조합니다." }));

    var bad = list.filter(function (c) { return !c.ok; });
    var warn = document.getElementById("checkWarn");
    warn.textContent = "";
    if (bad.length) {
      warn.appendChild(el("p", { "class": "error", text: "검산 불일치 " + bad.length + "건: " +
        bad.map(function (c) { return c.year + "년 " + c.item; }).join(", ") +
        " — 아래 결과를 그대로 쓰지 말고 5절 검산과 기능 A의 원자료를 확인하세요. 결과는 \"" + REVIEW + "\"입니다." }));
    }
  }

  function render(data) {
    var years = yearsOf(data);
    var agg = aggregate(data);
    renderChecks(data, years, agg);
    renderWarnings(data, years);
    renderRates(data, years, agg);
    renderScores(data, years, agg);
  }

  function init() {
    var data = loadData();
    var ready = renderSummary(data);
    document.getElementById("resultArea").hidden = !ready;
    if (!ready) return;
    render(data);
    document.getElementById("bonusSaveBtn").addEventListener("click", onBonusSave);
  }

  init();
})();
