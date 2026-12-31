# 00 DRAW v5 독립 재현과 내부 증거 대조

## 누구에게 어떤 자료를 줄 것인가

- 시민에게는 발급된 QR과 공개 대상으로 승인된 자료만 제공한다. 웹에서 현재 상태와 원본 일치 여부를 살필 수 있다.
- 검토자는 승인된 감사 ZIP에서 `proof.json`과 공개 PDF·엑셀을 안전한 별도 디렉터리에 추출한다. 정정·승계가 있었으면 각 회차 자료도 확보한다.
- 기관 감사자는 추가로 권한이 제한된 기관 감사 자료를 받아 별도 기기에서 대조한다. 이 파일에는 직무, 내부 공고 정보와 계정 식별값이 남는다. 인터넷에 게시하거나 공개 ZIP에 섞지 않는다.

독립 재현에 사용하는 파일은 `tools/independent-v5.mjs`, `tools/noble-bls12-381.mjs`, `tools/NOBLE-LICENSES.txt`다. 기관 감사에는 `tools/office-v5.mjs`도 필요하다. 신뢰하는 경로로 배포 버전과 도구 파일을 대조한 뒤 Node.js 24가 설치된 감사 단말에서 실행한다. 패키지 설치는 필요하지 않다. 시민의 웹 조회에는 이 도구가 필요하지 않다.

## 신뢰 기준 준비

발급기관이 독립된 경로로 고지한 Ed25519 공개키를 SPKI DER 형식의 Base64로 받아 별도 `trust.json`을 작성한다. 스스로 진위를 확인하려는 ZIP 속 `issuer.json`을 그대로 신뢰하거나, 기관의 개인키를 사용하지 않는다. 예시 문자열은 실제 공개키로 교체한다.

```json
{
  "issuerKeys": ["이전 발급 공개키", "현재 발급 공개키"],
  "currentIssuer": "현재 발급 공개키",
  "agencyKeys": ["별도 기관 승인 공개키"],
  "services": {
    "AUTHORITY": "기관 승인 서비스 공개키",
    "CLOSE": "접수 책임자 서비스 공개키",
    "ANCHOR": "독립 보관 서비스 공개키",
    "WITNESS": "입회 확인 서비스 공개키"
  }
}
```

- 확인한 발급키만 `issuerKeys`에 넣는다. 폐기·분실·유출 이력이 있는 키의 신뢰 기간과 사고 대응은 기관이 따로 확인한다. `currentIssuer`는 실시간 조회에 필요하며 발급키 목록에 있어야 한다.
- 승인키가 적용된 공고는 `agencyKeys`가 필요하다. 해당 서명이 필수인 검토에서는 `"requireAgency": true`를 추가한다. `services`는 기관 내부 검토에 사용한다. 공고가 입회를 요구할 때만 WITNESS 키가 필요하다.
- 독립적인 공고문과 대조하려면 `expectedPublished`에 공고 고정 ID를, `expectedProject`와 `expectedCode`에 사업 ID와 회차 확인코드를 지정한다. 여러 회차를 한 번에 확인할 때는 단일 회차를 지정하는 `expectedCode`를 생략한다.

## 검토자가 수행할 공개 자료 검사

저장소의 `apps/draw`에서 실행하는 예다. 파일 경로는 확보한 자료에 맞게 바꾼다.

```bash
node tools/independent-v5.mjs proof.json trust.json
node tools/independent-v5.mjs proof.json trust.json --pdf issued.pdf --xlsx issued.xlsx
node tools/independent-v5.mjs proof.json trust.json --number 발급번호 --previous prior/proof.json
node tools/independent-v5.mjs proof.json trust.json --live
```

기본 실행은 외부 통신을 하지 않는다. 발급기관의 서명과 상태 기록, 예약한 quicknet 회차 및 BLS 서명, 추첨 위치와 공개 순위를 별도로 계산한다. 자료가 누락되었거나 서명·원본 대조가 다르면 판정을 보류한다.

| 결과 항목 | 판단 범위 |
|---|---|
| `asOf`, `snapshot` | 서명된 상태 기록을 만든 시점과 그때의 발급 상태. 정정 전 문서는 superseded, 취소된 문서는 revoked다. |
| `scope` | full은 선정 위치·번호·순위 대조, linked는 직전 순번 승계, replacement는 무작위 대체다. summary는 개별 번호를 확인할 수 없고 sealed-order는 비공개 순번의 연결을 확인한다. |
| `matched` | 명시적으로 제출한 파일의 바이트 수와 SHA-256 일치. 목록이 비어 있으면 원본 파일을 검사하지 않았다. |
| `previousChecked` | 직전 회차의 서명, 연결과 상태 증거를 대조했다. 더 앞선 모든 회차의 개별 검증에는 각 회차 자료가 필요하다. |
| `current` | not-checked는 온라인 조회 생략, unavailable은 서비스 조회 불가다. 현재 유효하다는 의미는 둘 다 없다. |
| `officeEvidence` | 기관형은 내부 증거를 별도로 확인한다. 개인 발급이나 구형 회차에 기관의 사후 승인을 부여하지 않는다. |

`--number`를 생략하면 제출된 증거의 최종 발급번호를 검사한다. 과거 발급본은 해당 번호와 당시 파일을 지정한다. v4 후속 회차에서 직전 발급 기록이 빠졌다면 `--previous`로 이전 회차의 증거를 전달한다.

`--live`를 선택하면 공개 확인코드만 고정된 발급부의 조회 주소로 보낸다. 현재 기관 키로 서명한 상태 응답이 감사 단말 시각 기준 5분 범위에 있고 기존 이력과 이어지는지 대조한다. 단말 시계가 틀리거나 자료가 일치하지 않으면 보류한다. 조회 시점 이후의 취소·정정은 다시 확인해야 한다.

## 기관 전용 내부 대조

```bash
node tools/office-v5.mjs internal.json trust.json
node tools/office-v5.mjs internal.json trust.json first/proof.json second/proof.json
```

기관 감사 자료는 공고별 `registration`, `events`, `evidence`를 담는다. 기관 등록 검증과 마감본 대조, 독립 보관, 해당 시 입회 증거의 서명과 문서 연결을 검사한다. 발급한 각 회차의 최종 공개 자료를 함께 전달하면 봉인값·예약 난수·선정 결과·발급 파일 명세까지 연결한다. 한 회차에 정정이 여러 번이면 그 회차의 마지막 상태 자료 한 벌을 사용한다.

`gaps`가 비어 있지 않으면 누락·보류 항목을 확인한다. 동일 시스템의 다른 사업도 일련번호를 사용하므로 번호 사이가 벌어진 사실만으로 특정 회차 누락을 확정하지 않는다. 제출된 내역에 보이지 않는 최초 시도나 마지막 취소 등은 이 파일만으로 입증할 수 없다. 기관이 독립 보관 대장의 전체 건수와 최종 시각을 별도로 대조한다.

| 종료 코드 | 조치 |
|---|---|
| 0 | 선택한 범위의 대조 통과. 현재 효력·원본·기관 증거는 각각의 출력 범위를 확인한다. |
| 1 | 증거 오류 또는 지정한 입력으로 판정 불가. 원본과 신뢰 기준을 다시 확보한다. |
| 2 | 온라인 조회 불가 또는 기관 기록에 확인할 항목이 남았다. |
| 3 | 정정 전 또는 취소된 문서다. 현재 상태를 발급기관에서 확인한다. |

## 독립성의 범위와 시험 방법

두 도구는 운영 추첨기, 발급 서버 모듈, 포털 검증기와 기존 감사 도구를 호출하지 않는다. 공개된 입력 형식에 따라 Node 내장 암호 라이브러리와 별도 보관한 표준 BLS 라이브러리로 서명 및 선정 순서를 계산한다. BLS 라이브러리는 v4에서 이미 사용한 drand-client 1.4.2 배포본 안의 MIT 허가 @noble/curves와 @noble/hashes ESM 코드만 분리했다. 해당 코드의 라이선스를 함께 보관한다. 별도 구현과 동일 계열 라이브러리 사용에 따른 한계를 외부 검토자에게 알린다.

```bash
node tests/independent-v5.mjs
node tests/office-v5.mjs
node tests/city-v5.mjs
```

테스트용 서명과 합성 자료로 호환성, 정정 전 번호, 취소 상태, 과거 공개키, 변경 파일, 응답 중단, 승계·유형 이월과 증거 누락을 확인한다. 테스트가 외부기관의 검토나 독립 입회를 대신하지 않는다. 공개자료로 확인할 수 없는 개인 신원, 자격과 제외 사유는 별도 권한으로 접수 원장에 대조한다.
