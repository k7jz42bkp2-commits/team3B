# 설계 메모 — 3B조 공가율 내부평가 계산기

> 팀 PRD ② 블록에서 작성(드라이버 세션, team_plan과 함께) · 목적은 둘 — **두 사람이 같은 파일을 동시에 고치지 않게** 경계를 정하고, **페이지끼리 주고받는 데이터 약속**을 먼저 고정하는 것. 길게 쓰지 않습니다.
> 2인 팀: 가가 = ①·④, 나나 = ②·③. 리뷰 짝 가가↔나나. PRD: `prd/team_prd.md`

## 1. 페이지 지도와 파일 경계

| 역할 | 페이지·하는 일 | 담당 파일 (이 사람만 고친다) | 읽기만 하는 파일 |
|---|---|---|---|
| ① 통합·화면 (가가) | 시작 페이지 — 메뉴, 저장된 데이터 요약(평가 대상 해·단지 수·연도별 원자료 행 수·지역본부 수), 백업 내보내기·가져오기, 비우기 | `tools/index.html`, `tools/assets/common.js`, `tools/assets/style.css`, `tools/assets/hamo.png`(캐릭터 그림), `README.md`, `docs/demo_script.md` | ②·③의 파일 |
| ② 기능 A (나나) | 평가기준 계산기 — 연도별 원자료 CSV 3개 선택 → 단지 목록, 단지코드별 지역본부 지정, 만점·기본점수 입력 → 저장 | `tools/pages/criteria.html`, `tools/assets/criteria.js` | `common.js`, `data/` |
| ③ 기능 B (나나) | 올해 평가 결과 계산기 — 단지별·공급유형별·지역본부별 공가율, 개선율·점수, 가점 입력 → 최종 점수, 검산 일치/불일치 | `tools/pages/result.html`, `tools/assets/result.js` | `common.js`, `data/` |
| ④ 검증·데이터 (가가) | — | `data/team_sample_*.csv`, `tests/acceptance.md`, `tests/run_acceptance.py` | ①②③의 파일 |

`CLAUDE.md` '파일 분담' 표도 이 표와 같게 맞춥니다.

- 임시 담당 변경: 이슈 #13(기능 A 저장 뒤 '기능 B에서 결과 보기' 버튼) 동안만 `tools/pages/criteria.html`·`tools/assets/criteria.js`를 **가가**가 고칩니다(나나 동의, 2026-12-02). 이 PR의 리뷰·승인은 나나가 합니다. #13 PR이 병합되면 두 파일은 다시 ② 나나 담당입니다. 같은 기간 나나는 이 두 파일을 고치지 않습니다.

## 2. 데이터 약속

- localStorage 키: `team3B_app` (이 키 하나만 씁니다 — 같은 PC 브라우저의 다른 웹앱과 섞이지 않게)
- 저장하는 JSON 모양:

| 칸 이름 | 뜻 | 형식 | 쓰는 페이지 | 읽는 페이지 |
|---|---|---|---|---|
| `evalYear` | 평가 대상 해 | 숫자(예: 2025). 직전 2개년 = `evalYear-1`, `evalYear-2` | ② 기능 A | ③ 기능 B, ① 시작 |
| `criteria` | 점수 기준 | 객체 `{fullScore, baseScore}` (숫자, fullScore > baseScore) | ② 기능 A | ③ 기능 B |
| `regions` | 지역본부 이름 목록 | 문자열 배열 | ② 기능 A | ③ 기능 B, ① 시작 |
| `complexes` | 단지 목록과 지역본부 연결 | 객체, 키 = 단지코드, 값 = `{name, region}` (`region`이 `""`이면 미지정) | ② 기능 A | ③ 기능 B, ① 시작 |
| `counts` | 원자료를 줄인 집계 | 배열, 한 건 = `{year, code, supplyType, total, vacant}` (단지·연도·공급유형별 관리호수·공가호수) | ② 기능 A | ③ 기능 B |
| `files` | 연도별 원자료 정보(검산용) | 객체, 키 = 연도 문자열, 값 = `{fileName, rowCount, usedRows, excludedRows}` | ② 기능 A | ③ 기능 B, ① 시작 |
| `bonus` | 지역본부별 가점 | 객체, 키 = 지역본부 이름, 값 = 숫자(없으면 0) | ③ 기능 B | ③ 기능 B |

- 예시 1건:

```json
{"evalYear":2025,
 "criteria":{"fullScore":10,"baseScore":4},
 "regions":["가상북부본부"],
 "complexes":{"V001":{"name":"가상1단지","region":"가상북부본부"}},
 "counts":[{"year":2025,"code":"V001","supplyType":"건설임대","total":120,"vacant":3}],
 "files":{"2025":{"fileName":"team_sample_2025.csv","rowCount":120,"usedRows":120,"excludedRows":0}},
 "bonus":{"가상북부본부":0.5}}
```

- 빈 모양(`loadData()`가 저장된 것이 없을 때 돌려줌): `{"evalYear":null,"criteria":{"fullScore":null,"baseScore":null},"regions":[],"complexes":{},"counts":[],"files":{},"bonus":{}}`
- 표본 파일: `data/team_sample_2023.csv`, `data/team_sample_2024.csv`, `data/team_sample_2025.csv` (가상, UTF-8, 평가 대상 해 2025 — 오늘 기준 가장 최근에 끝난 해로 정함)
  - 열: `연도(기준일), 단지명, 단지코드, 동, 호, 공가여부, 공급유형, 상세유형` — 한 행 = 호 하나
  - 공가여부 `1`(공가)/`0`(공가 아님), 공급유형 `건설임대`/`매입임대`
  - `연도(기준일)` 값은 연말 날짜 `YYYY-12-31`(예: `2025-12-31`). 연도 칸과 비교할 때는 앞 4자리를 씁니다 — 열 이름이 '기준일'이고 PRD가 연말 기준이라 날짜로 정함
  - 파일 첫 줄에 UTF-8 BOM이 있습니다(엑셀로 열어 확인하기 위함, 결정 기록의 'CSV 첫 줄 BOM 무시')
  - 행 수: 2023 = 20행, 2024 = 21행, 2025 = 22행. 단지 5개(V001~V005)
- 계산 규칙은 PRD 3-3절을 따릅니다. 공가율(%)은 소수 다섯째 자리까지(여섯째 자리에서 반올림)로 계산하고 그 값으로 개선율·점수를 계산합니다.
- 일부러 넣은 함정 2개 (④가 표본 PR에서 정함, 수용 기준표 AC4에 반영):
  - 함정 1 — `data/team_sample_2024.csv` 12번째 줄(머리글 포함): `V003 301동 203호`의 공가여부가 `Y`. → 계산에서 빼고 2024년 제외 1행 경고. 공가로 세면 V003의 2024년 관리호수·공가호수가 1씩 늘어 결과가 달라짐
  - 함정 2 — `data/team_sample_2025.csv` 5번째 줄(머리글 포함): `V001 101동 104호`의 공가여부가 빈 값. → 계산에서 빼고 2025년 제외 1행 경고. `0`으로 세면 V001의 2025년 관리호수가 1 늘어 결과가 달라짐

## 3. 공통 함수 (`tools/assets/common.js`, ①이 뼈대 PR에서 고정)

| 함수 | 넣는 것 | 돌려주는 것 · 하는 일 |
|---|---|---|
| `loadData()` | — | 2절 키의 JSON 전체(없으면 2절의 빈 모양) |
| `saveData(data)` | JSON 전체 | 2절 키에 통째로 저장 |
| `exportJson()` | — | JSON 백업 파일 내려받기 |
| `importJson(file)` | 백업 파일 | 읽어서 `saveData` |
| `clearData()` | — | 2절 키 지우기('비우기') |

모든 페이지는 이 함수로만 저장소를 씁니다. CSV 읽기·공가율 계산 등 그 밖의 함수는 각 페이지 js에 둡니다.

## 4. 여는 방법

- 배포: GitHub Pages `https://lh-axcamp.github.io/W03C01-team3B/tools/index.html`
- 병합 전 확인: 브랜치 **Code → Download ZIP** → 압축을 풀고 `tools/index.html` 더블클릭
- 파일 검사: `python tests/run_acceptance.py`
