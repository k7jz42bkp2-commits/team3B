/* 기능 A 평가기준 계산기 — docs/design.md 1절 ② 담당.
 * 저장소는 common.js의 loadData·saveData로만 쓴다(이 라운드는 아직 저장하지 않음).
 * CSV 읽기·검사 함수는 이 파일에만 둔다.
 */
(function () {
  "use strict";

  var REQUIRED = ["연도(기준일)", "단지명", "단지코드", "동", "호", "공가여부", "공급유형", "상세유형"];
  var SLOT_LABELS = ["평가 대상 해", "직전 1년", "직전 2년"];
  var SLOT_OFFSETS = [0, 1, 2];

  // 칸별 불러온 결과 { fileName, rows: [객체...] } — 아직 저장 전 메모
  var loaded = [null, null, null];
  // 저장소에 있던(또는 방금 저장한) 값 — CSV를 다시 고르지 않은 연도는 여기서 가져온다
  var saved = loadData();
  // 단지코드 → 지역본부(입력값). 표를 다시 그려도 유지한다
  var regionOf = {};

  // 따옴표를 처리하는 CSV 읽기. 첫 줄 BOM은 무시한다. 돌려주는 값: 줄(칸 배열)의 배열
  function parseCsv(text) {
    text = String(text).replace(/^﻿/, "");
    var rows = [], row = [], cell = "", inQ = false, i, ch;
    for (i = 0; i < text.length; i++) {
      ch = text.charAt(i);
      if (inQ) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { cell += '"'; i++; } else { inQ = false; }
        } else { cell += ch; }
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === ",") {
        row.push(cell); cell = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text.charAt(i + 1) === "\n") i++;
        row.push(cell); cell = "";
        rows.push(row); row = [];
      } else { cell += ch; }
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    // 완전히 빈 줄은 버린다
    return rows.filter(function (r) { return !(r.length === 1 && r[0].trim() === ""); });
  }

  // 검사: 필수 열 → 연도 일치. 성공 {rows}, 실패 {error}
  function readCsvText(text, expectYear) {
    var table = parseCsv(text);
    if (table.length === 0) return { error: "빈 파일입니다. 불러오지 않았습니다." };
    var head = table[0].map(function (h) { return h.trim(); });
    var missing = REQUIRED.filter(function (c) { return head.indexOf(c) < 0; });
    if (missing.length) {
      return { error: "필수 열이 없습니다: " + missing.join(", ") + ". 불러오지 않았습니다." };
    }
    var idx = {};
    REQUIRED.forEach(function (c) { idx[c] = head.indexOf(c); });
    var rows = [], bad = {}, badCount = 0;
    table.slice(1).forEach(function (cells) {
      var o = {};
      REQUIRED.forEach(function (c) { o[c] = (cells[idx[c]] === undefined ? "" : cells[idx[c]]).trim(); });
      var y = o["연도(기준일)"].slice(0, 4);
      if (y !== String(expectYear)) {
        badCount++;
        bad[o["연도(기준일)"] === "" ? "(빈 값)" : o["연도(기준일)"]] = true;
      }
      rows.push(o);
    });
    if (badCount) {
      return { error: "파일 안 연도(기준일)가 " + expectYear + "년이 아닙니다(" +
        Object.keys(bad).slice(0, 3).join(", ") + " 등 " + badCount + "행). 불러오지 않았습니다." };
    }
    return { rows: rows };
  }

  // 공가여부가 1·0인 행만 집계한다. 집계: 단지·공급유형별 관리호수(total)·공가호수(vacant)
  // 반환: { used, excluded:[{code,dong,ho,value}], counts:[{year,code,supplyType,total,vacant}], names:{코드:단지명}, rowsByCode:{코드:사용 행 수} }
  function summarize(rows, year) {
    var out = { used: 0, excluded: [], counts: [], names: {}, rowsByCode: {} };
    var map = {};
    rows.forEach(function (r) {
      var v = r["공가여부"];
      if (v !== "1" && v !== "0") {
        out.excluded.push({ code: r["단지코드"], dong: r["동"], ho: r["호"], value: v });
        return;
      }
      out.used++;
      var code = r["단지코드"];
      if (!(code in out.names)) out.names[code] = r["단지명"];
      out.rowsByCode[code] = (out.rowsByCode[code] || 0) + 1;
      var key = code + "\u0001" + r["공급유형"];
      if (!map[key]) {
        map[key] = { year: year, code: code, supplyType: r["공급유형"], total: 0, vacant: 0 };
        out.counts.push(map[key]);
      }
      map[key].total++;
      if (v === "1") map[key].vacant++;
    });
    return out;
  }

  function esc(t) {
    return String(t).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  // 연도 칸 i의 자료: 방금 고른 CSV가 우선, 없으면 저장된 값(files·counts·complexes), 둘 다 없으면 null
  function slotInfo(i, years) {
    var l = loaded[i];
    if (l) {
      return { fresh: true, fileName: l.fileName, rowCount: l.rows.length, used: l.summary.used,
        excludedCount: l.summary.excluded.length, excluded: l.summary.excluded,
        counts: l.summary.counts, names: l.summary.names, rowsByCode: l.summary.rowsByCode };
    }
    var y = years ? years[i] : null;
    var f = y === null ? null : saved.files[String(y)];
    if (!f) return null;
    var counts = saved.counts.filter(function (c) { return c.year === y; });
    var names = {}, rows = {};
    counts.forEach(function (c) {
      var cx = saved.complexes[c.code];
      names[c.code] = cx ? cx.name : c.code;
      rows[c.code] = (rows[c.code] || 0) + c.total;
    });
    return { fresh: false, fileName: f.fileName, rowCount: f.rowCount, used: f.usedRows,
      excludedCount: f.excludedRows, excluded: [], counts: counts, names: names, rowsByCode: rows };
  }

  // 단지 목록 표 — 불러온 연도들의 집계를 합쳐 단지코드 순으로 보여 준다
  function renderComplexes() {
    var years = slotYears();
    var box = el("complexes");
    var info = [0, 1, 2].map(function (i) { return slotInfo(i, years); });
    var done = [0, 1, 2].filter(function (i) { return info[i]; });
    if (!years || done.length === 0) {
      box.innerHTML = '<p class="muted">CSV를 고르면 단지 목록이 여기에 나옵니다.</p>';
      return;
    }
    var names = {}, codes = {};
    done.forEach(function (i) {
      var sm = info[i];
      Object.keys(sm.names).forEach(function (c) {
        codes[c] = true;
        if (!(c in names)) names[c] = sm.names[c];
      });
    });
    var list = Object.keys(codes).sort();
    var html = "";
    // 연도별 제외 행 경고
    done.forEach(function (i) {
      var ex = info[i].excluded;
      if (!info[i].fresh && info[i].excludedCount) {
        html += '<p class="warn">' + years[i] + "년 제외 " + info[i].excludedCount +
          "행 — 공가여부가 1·0이 아니라 집계에서 뺐습니다(저장된 값. CSV를 다시 고르면 행 내용을 볼 수 있습니다).</p>";
      }
      if (ex.length) {
        html += '<p class="warn">' + years[i] + "년 제외 " + ex.length + "행 — 공가여부가 1·0이 아니라 집계에서 뺐습니다: " +
          ex.slice(0, 5).map(function (e) {
            return esc(e.code + " " + e.dong + " " + e.ho + " (값 " + (e.value === "" ? "빈 값" : "'" + e.value + "'") + ")");
          }).join(", ") + (ex.length > 5 ? " 외 " + (ex.length - 5) + "행" : "") + "</p>";
      }
    });
    if (done.length < 3) {
      html += '<p class="muted">아직 ' + (3 - done.length) + "개 연도 파일을 고르지 않았습니다.</p>";
    }
    html += '<p class="muted">연도별 행 수 = 공가여부 1·0으로 집계에 쓴 행 수(제외 행은 뺌)</p>';
    html += "<table><thead><tr><th>단지코드</th><th>단지명</th>";
    years.forEach(function (y) { html += '<th class="num">' + y + "년 행 수</th>"; });
    html += "<th>지역본부</th></tr></thead><tbody>";
    list.forEach(function (c) {
      html += "<tr><td>" + esc(c) + "</td><td>" + esc(names[c]) + "</td>";
      years.forEach(function (y, i) {
        html += '<td class="num">' + (info[i] ? (info[i].rowsByCode[c] || 0) : "-") + "</td>";
      });
      html += '<td><input type="text" class="region" data-code="' + esc(c) + '" value="' +
        esc(regionOf[c] || "") + '" placeholder="예: 가상북부본부" list="regionList"></td></tr>';
    });
    html += "</tbody></table><datalist id=\"regionList\">" + knownRegions().map(function (r) {
      return '<option value="' + esc(r) + '">';
    }).join("") + "</datalist>";
    box.innerHTML = html;
    updateRegionWarn();
  }

  function knownRegions() {
    var seen = {}, out = [];
    Object.keys(regionOf).forEach(function (c) {
      var r = regionOf[c].trim();
      if (r && !seen[r]) { seen[r] = true; out.push(r); }
    });
    return out;
  }

  // 불러온 단지(코드→이름)
  function loadedComplexes() {
    var names = {};
    var years = slotYears();
    [0, 1, 2].forEach(function (i) {
      var l = slotInfo(i, years);
      if (!l) return;
      Object.keys(l.names).forEach(function (c) { if (!(c in names)) names[c] = l.names[c]; });
    });
    return names;
  }

  // 지역본부가 비어 있는 단지 목록을 경고로 보여 준다
  function updateRegionWarn() {
    var names = loadedComplexes();
    var none = Object.keys(names).sort().filter(function (c) { return !(regionOf[c] || "").trim(); });
    var box = el("regionWarn");
    if (Object.keys(names).length === 0 || none.length === 0) {
      box.className = "";
      box.textContent = "";
      return;
    }
    box.className = "warn";
    box.textContent = "지역본부가 비어 있는 단지 " + none.length + "개: " + none.join(", ") +
      " — 저장은 되지만 지역본부 합계에서는 빠집니다.";
  }

  // 저장할 JSON을 만든다(저장소는 건드리지 않음). prev의 ②가 아닌 칸(bonus)은 그대로 둔다.
  // 성공 {data}, 실패 {error}
  function buildSaved(prev, input) {
    var base = parseInt(input.evalYear, 10);
    if (!(base >= 2000 && base <= 2100)) return { error: "평가 대상 해를 넣으세요." };
    var years = [base, base - 1, base - 2];
    for (var i = 0; i < 3; i++) {
      if (!input.slots[i]) return { error: years[i] + "년 CSV를 먼저 불러오세요." };
    }
    var fs = String(input.fullScore).trim(), bs = String(input.baseScore).trim();
    if (fs === "" || bs === "") return { error: "만점과 기본점수를 모두 넣으세요." };
    var full = Number(fs), basic = Number(bs);
    if (!isFinite(full) || !isFinite(basic)) return { error: "만점과 기본점수는 숫자로 넣으세요." };
    if (full <= basic) return { error: "만점은 기본점수보다 커야 합니다(만점 " + full + " ≤ 기본점수 " + basic + ")." };

    var complexes = {}, counts = [], files = {}, regions = [], seen = {};
    input.slots.forEach(function (l, i) {
      Object.keys(l.names).forEach(function (c) {
        if (!complexes[c]) complexes[c] = { name: l.names[c], region: (input.regionOf[c] || "").trim() };
      });
      counts = counts.concat(l.counts);
      files[String(years[i])] = { fileName: l.fileName, rowCount: l.rowCount,
        usedRows: l.used, excludedRows: l.excludedCount };
    });
    Object.keys(complexes).sort().forEach(function (c) {
      var r = complexes[c].region;
      if (r && !seen[r]) { seen[r] = true; regions.push(r); }
    });
    var data = Object.assign({}, prev, {
      evalYear: base, criteria: { fullScore: full, baseScore: basic },
      regions: regions, complexes: complexes, counts: counts, files: files
    });
    return { data: data };
  }

  function onSave() {
    var yrs = slotYears();
    var res = buildSaved(loadData(), {
      evalYear: el("evalYear").value, fullScore: el("fullScore").value, baseScore: el("baseScore").value,
      slots: [0, 1, 2].map(function (i) { return slotInfo(i, yrs); }), regionOf: regionOf
    });
    var box = el("saveMsg");
    if (res.error) {
      box.className = "error";
      box.textContent = "저장하지 않았습니다. " + res.error;
      showGoResult(false);
      return;
    }
    if (!saveData(res.data)) {
      box.className = "error";
      box.textContent = "브라우저 저장소에 저장하지 못했습니다.";
      showGoResult(false);
      return;
    }
    unsaved = false;
    showGoResult(true);
    saved = res.data;
    loaded = [null, null, null];   // 저장한 값이 이제 기준이다
    renderSlots();
    showSavedMsgs();
    renderComplexes();
    var none = Object.keys(res.data.complexes).filter(function (c) { return !res.data.complexes[c].region; });
    box.className = none.length ? "warn" : "ok";
    box.textContent = "저장했습니다 — 단지 " + Object.keys(res.data.complexes).length + "개, 지역본부 " +
      res.data.regions.length + "개" + (none.length ? " (지역본부 미지정 " + none.length + "개)" : "") +
      ". 평가 결과는 담당 검토 후 확정입니다.";
  }

  // '기능 B에서 결과 보기' 링크 — 저장이 성공했을 때만 보인다(#13)
  function showGoResult(on) {
    el("goResult").hidden = !on;
    updateUnsavedHint();
  }

  // 저장하지 않은 변경 안내 — 버튼이 보일 때(저장된 기준이 있을 때)만 의미가 있다(#13)
  var unsaved = false;
  function markUnsaved() {
    unsaved = true;
    updateUnsavedHint();
  }
  function updateUnsavedHint() {
    el("unsavedHint").hidden = !(unsaved && !el("goResult").hidden);
  }

  // 기능 B가 계산할 수 있을 만큼 저장돼 있는가: 평가 대상 해·만점·기본점수·원자료 집계
  function hasSavedCriteria(d) {
    return typeof d.evalYear === "number" &&
      typeof d.criteria.fullScore === "number" &&
      typeof d.criteria.baseScore === "number" &&
      d.counts.length > 0;
  }

  function el(id) { return document.getElementById(id); }

  function slotYears() {
    var base = parseInt(el("evalYear").value, 10);
    if (!(base >= 2000 && base <= 2100)) return null;
    return SLOT_OFFSETS.map(function (o) { return base - o; });
  }

  function setMsg(i, cls, text) {
    var box = el("msg" + i);
    box.className = cls;
    box.textContent = text;
  }

  function renderSlots() {
    var years = slotYears();
    var html = "";
    SLOT_LABELS.forEach(function (label, i) {
      html += '<div class="slot"><p><label>' + label + ' <strong id="yr' + i + '">' +
        (years ? years[i] + "년" : "(해를 먼저 입력)") + '</strong> ' +
        '<input type="file" id="file' + i + '" accept=".csv,text/csv"' + (years ? "" : " disabled") + '></label></p>' +
        '<p id="msg' + i + '" class="muted">파일을 고르세요.</p></div>';
    });
    el("slots").innerHTML = html;
    SLOT_LABELS.forEach(function (_, i) {
      el("file" + i).addEventListener("change", function (ev) { markUnsaved(); onPick(i, ev.target.files[0]); });
    });
    el("yearHint").textContent = years
      ? "직전 1년 = " + years[1] + "년, 직전 2년 = " + years[2] + "년"
      : "해를 넣으면 직전 1년·직전 2년이 정해집니다.";
  }

  function onPick(i, file) {
    var years = slotYears();
    loaded[i] = null;
    renderComplexes();
    if (!file || !years) return;
    var reader = new FileReader();
    reader.onload = function () {
      var res = readCsvText(reader.result, years[i]);
      if (res.error) {
        el("file" + i).value = "";
        setMsg(i, "error", file.name + ": " + res.error);
        renderComplexes();
        return;
      }
      var sm = summarize(res.rows, years[i]);
      loaded[i] = { fileName: file.name, rows: res.rows, summary: sm };
      setMsg(i, sm.excluded.length ? "warn" : "ok",
        file.name + " — " + res.rows.length + "행 읽음, 집계 " + sm.used + "행, 제외 " + sm.excluded.length + "행");
      renderComplexes();
    };
    reader.onerror = function () {
      setMsg(i, "error", "파일을 읽지 못했습니다.");
    };
    reader.readAsText(file, "utf-8");
  }

  // 고른 CSV가 없는 칸에는 저장된 파일 정보를 보여 준다
  function showSavedMsgs() {
    var years = slotYears();
    [0, 1, 2].forEach(function (i) {
      var inf = slotInfo(i, years);
      if (inf && !inf.fresh) {
        setMsg(i, "muted", "저장된 파일: " + inf.fileName + " — " + inf.rowCount + "행(집계 " + inf.used +
          "행, 제외 " + inf.excludedCount + "행). 바꾸려면 다시 고르세요.");
      }
    });
  }

  var appliedYear = el("evalYear").value;   // 마지막으로 반영한 해(같은 값이면 파일 선택 결과를 지우지 않는다)

  function onYearChange() {
    if (el("evalYear").value === appliedYear) return;
    appliedYear = el("evalYear").value;
    loaded = [null, null, null];   // 해가 바뀌면 이전 파일 검사 결과는 무효
    renderSlots();
    showSavedMsgs();
    renderComplexes();
  }

  el("complexes").addEventListener("input", function (ev) {
    var t = ev.target;
    if (t && t.className === "region") {
      regionOf[t.getAttribute("data-code")] = t.value;
      updateRegionWarn();
    }
  });
  el("saveBtn").addEventListener("click", onSave);
  // 값을 고치면 '저장하지 않은 변경' 안내(#13) — 파일 선택은 renderSlots에서 건다
  el("complexes").addEventListener("input", markUnsaved);
  ["evalYear", "fullScore", "baseScore"].forEach(function (id) {
    el(id).addEventListener("input", markUnsaved);
  });
  el("evalYear").addEventListener("change", onYearChange);
  el("evalYear").addEventListener("input", function () {
    if (slotYears() || el("evalYear").value === "") onYearChange();
  });
  // 열 때: 저장된 값을 화면에 채운다
  if (saved.evalYear !== null) el("evalYear").value = saved.evalYear;
  appliedYear = el("evalYear").value;
  if (saved.criteria.fullScore !== null) el("fullScore").value = saved.criteria.fullScore;
  if (saved.criteria.baseScore !== null) el("baseScore").value = saved.criteria.baseScore;
  Object.keys(saved.complexes).forEach(function (c) { regionOf[c] = saved.complexes[c].region || ""; });
  renderSlots();
  showSavedMsgs();
  renderComplexes();
  showGoResult(hasSavedCriteria(saved));   // 이미 저장된 기준이 있으면 처음부터 보인다(#13)
})();
