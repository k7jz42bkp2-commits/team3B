/* 공통 저장 함수 — docs/design.md 2·3절 (① 담당).
 * 모든 페이지는 이 다섯 함수로만 저장소를 씁니다: loadData, saveData, exportJson, importJson, clearData
 * 저장소 밖의 함수(CSV 읽기·계산·화면 그리기)는 각 페이지 js에 둡니다.
 */
(function () {
  "use strict";

  var STORAGE_KEY = "team3B_app";

  // design.md 2절의 빈 모양 — 부를 때마다 새 객체를 만든다(페이지끼리 같은 객체를 나눠 쓰지 않게)
  function emptyShape() {
    return {
      evalYear: null,
      criteria: { fullScore: null, baseScore: null },
      regions: [],
      complexes: {},
      counts: [],
      files: {},
      bonus: {}
    };
  }

  function isObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  // 2절 칸이 모두 맞는 모양이면 "" , 아니면 무엇이 틀렸는지 돌려준다
  function shapeProblem(d) {
    if (!isObject(d)) return "JSON 전체가 객체가 아닙니다";
    if (!(d.evalYear === null || typeof d.evalYear === "number")) return "evalYear가 숫자(또는 null)가 아닙니다";
    if (!isObject(d.criteria)) return "criteria가 없거나 객체가 아닙니다";
    if (!Array.isArray(d.regions)) return "regions가 없거나 배열이 아닙니다";
    if (!isObject(d.complexes)) return "complexes가 없거나 객체가 아닙니다";
    if (!Array.isArray(d.counts)) return "counts가 없거나 배열이 아닙니다";
    if (!isObject(d.files)) return "files가 없거나 객체가 아닙니다";
    if (!isObject(d.bonus)) return "bonus가 없거나 객체가 아닙니다";
    return "";
  }

  // 저장된 JSON 전체. 없거나 읽을 수 없으면 2절의 빈 모양. 빠진 칸은 빈 모양의 값으로 채운다.
  function loadData() {
    var raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      return emptyShape();
    }
    if (!raw) return emptyShape();
    var data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return emptyShape();
    }
    if (!isObject(data)) return emptyShape();
    var base = emptyShape();
    Object.keys(base).forEach(function (k) {
      if (data[k] === undefined) data[k] = base[k];
    });
    return data;
  }

  // JSON 전체를 키 하나에 통째로 저장. 성공하면 true, 저장소를 쓸 수 없으면 false.
  function saveData(data) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  // 저장된 JSON 전체를 백업 파일(team3B_app_backup_YYYYMMDD.json)로 내려받는다.
  function exportJson() {
    var text = JSON.stringify(loadData(), null, 2);
    var blob = new Blob([text], { type: "application/json" });
    var now = new Date();
    var ymd = String(now.getFullYear()) +
      String(now.getMonth() + 1).padStart(2, "0") +
      String(now.getDate()).padStart(2, "0");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = STORAGE_KEY + "_backup_" + ymd + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // 백업 파일을 읽어 2절 모양이 맞으면 saveData. Promise — 성공: 저장한 데이터 / 실패: 안내 문구(Error.message)
  function importJson(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error("가져올 파일을 고르세요."));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var text = String(reader.result || "").replace(/^﻿/, "");
        var data;
        try {
          data = JSON.parse(text);
        } catch (e) {
          reject(new Error("JSON 파일이 아닙니다. 가져오지 않았습니다."));
          return;
        }
        var problem = shapeProblem(data);
        if (problem) {
          reject(new Error("백업 모양이 다릅니다(" + problem + "). 가져오지 않았습니다."));
          return;
        }
        if (!saveData(data)) {
          reject(new Error("브라우저 저장소에 저장하지 못했습니다."));
          return;
        }
        resolve(data);
      };
      reader.onerror = function () {
        reject(new Error("파일을 읽지 못했습니다."));
      };
      reader.readAsText(file, "utf-8");
    });
  }

  // 키를 지운다('비우기'). 확인 묻기는 화면(index.html)에서 한다.
  function clearData() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      /* 저장소를 쓸 수 없으면 지울 것도 없다 */
    }
  }

  window.loadData = loadData;
  window.saveData = saveData;
  window.exportJson = exportJson;
  window.importJson = importJson;
  window.clearData = clearData;
})();
