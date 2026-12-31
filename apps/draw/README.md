# 공공 선정 시스템 00 DRAW

[시작 화면](https://00ai.kr/draw/) · [추첨 업무](https://00ai.kr/draw/work) · [승인 관리](https://00ai.kr/draw/admin) · [공개 조회](https://00ai.kr/draw/verify)

## 업무와 공개 조회

포털에서 **업무 로그인** 또는 **승인 관리**를 누르면 [발급 서버](https://draw-verify.hayahoyeho.chatgpt.site)의 로그인 화면으로 이동한다. @korea.kr 메일을 등록한 ChatGPT 계정으로 로그인한다. 공직자통합메일 비밀번호를 직접 받지 않는다. 이름·연락처 등 개인정보를 사업명이나 공개번호에 포함하지 않는다.

- 업무 화면과 이력·쓰기 API는 발급 서버의 인증 계층에서 제공하는 사용자 ID와 이메일을 모두 검사한다. 정확히 @korea.kr인 계정만 허용한다. 하위 도메인과 유사 주소를 거부한다.
- 실행·발급에는 실행자 토큰, 승인·취소·승인 이력에는 승인자 토큰이 추가로 필요하다. 모의추첨과 오프라인 신규 발급 경로는 제공하지 않는다.
- 휴대폰에서 인증서 QR을 스캔하면 00ai.kr에서 로그인 없이 공개 결과와 발급·정정·취소 상태를 확인한다. 인쇄물은 발급번호와 내용을 대조하고, 전자 파일은 원본 대조에서 검증한다. 기존 견본은 예시라는 경고와 함께 조회만 가능하다.

## 배포

포털은 `apps/portal/worker/draw`의 시작·조회 화면을 제공한다. `/draw/work`와 `/draw/admin`은 고정된 발급 서버 주소로 보낸다. 포털은 브라우저에서 전달한 계정 헤더를 신뢰하지 않는다. 인증 처리와 발급은 기존 사이트의 별도 배포로 관리한다. `registry/host.mjs`는 인증 헤더를 제거하고 검증한 값만 주입하는 호스팅 계층 뒤에서만 실행한다. 인터넷에 직접 노출된 서버에 그대로 연결하지 않는다.

공통 자산은 포털의 `public/draw`에서, 업무 서식은 `worker/draw`에서 관리한다. 발급 서버의 `public/draw`와 `views`에 동기화하고 `makeRegistryHost({frame, publicPage, css})`로 묶는다. 발급 서버는 기존 공개 검증키·전자서명·D1을 유지한다. 정적 자산과 무관하게 서버가 각 작업의 계정과 역할을 검사한다. CORS는 공개 조회용 GET에만 허용한다.

Node 24로 `apps/draw`에서 `node tests/gate.mjs && node tests/registry.mjs && node tests/portal.mjs`를 실행한다.

## 운영

- 온라인 발급에는 사용자가 정한 백업 암호가 필요하다.
- 배포 원점은 registry/core.mjs의 BASE로 고정한다. 발급 후 주소를 바꾸면 기존 QR이 열리지 않는다. 발급과 취소는 서버에서 권한을 구분한다. 원본 명단, 대응표, 공개 문서 파일과 암호화 백업은 업무 담당자가 직접 보관한다. 서버에는 담당자가 공개로 승인한 메타데이터, 모집 단위별 인원, 난수와 당첨 인덱스, 발급 파일 검증값, 공개 결과와 승인·처리 이력이 남는다. 개인정보와 내부 자료를 제목·사업 ID·공개번호·사유 등에 적지 않는다. 명단 비공개 옵션은 공개번호를 보내지 않는다.
- D1의 DB 바인딩과 drizzle 마이그레이션을 사용한다. 같은 회차의 일련번호 충돌은 일괄 작업을 롤백한다. drand quicknet은 사전 예약한 한 라운드만 사용한다. BLS 검증에 실패하면 같은 라운드에서 보류한다. registry/beacon.mjs는 drand-client 1.4.2 기반이며 라이선스는 같은 폴더를 참고한다.
- 비밀 환경변수 DRAW_SIGNING_KEY는 Ed25519 PKCS#8 DER를 base64로 저장한다. DRAW_PUBLIC_KEY는 SPKI DER의 base64 변환값이다. 개인키를 저장소나 브라우저에 두지 않는다. 키를 교체하기 전 기존 검증키와 서명 이력에 대한 마이그레이션을 설계한다. DRAW_OPERATOR와 DRAW_APPROVER는 역할별 32바이트 난수의 base64url 무패딩 문자열을 SHA-256으로 해시한 소문자 16진값이다. 토큰 노출 시 새 난수를 발급하고 해당 환경변수만 교체한 다음 재배포한다. 토큰은 개인별 신원 보증을 제공하지 않는다.
- node tests/registry.mjs 로 합성 자료와 drand의 검증된 과거 회차를 이용해 발급·정정·취소·접근 통제를 시험한다. 서비스 상태는 https://draw-verify.hayahoyeho.chatgpt.site/api/status, 외부 난수 수신과 검증은 https://draw-verify.hayahoyeho.chatgpt.site/api/drand-status 에서 확인한다. 자동 파기 일정은 설정하지 않았다. 실무 적용 전에 공개 범위와 보존 기한, 백업, 내부 승인 기준을 정한다.
