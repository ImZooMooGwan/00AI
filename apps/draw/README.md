# 온라인 무작위 선정 시스템

[추첨 및 발급](https://00ai.kr/draw/) · [승인 관리](https://00ai.kr/draw/admin) · [인증서 공개 조회](https://00ai.kr/draw/verify) · [서명된 모의 결과](https://00ai.kr/draw/verify/149362ED7B23FC6F1A?number=RS-20261230-C9C42149D871-V1)

## 배포와 검증

- 포털의 `apps/portal/worker/draw`와 `apps/portal/public/draw`를 기존 포털 배포 작업으로 배포한다. 앱에서 발급하면 QR에 `https://00ai.kr/draw/verify/{확인코드}?number={발급번호}`가 들어간다. 모바일 조회에 로그인은 필요하지 않다. QR을 복사한 문서는 화면의 발급번호와 공개 결과를 대조하고 PDF 또는 XLSX 파일의 해시를 비교해 확인한다.
- 브라우저가 기존 [발급 서버](https://draw-verify.hayahoyeho.chatgpt.site)의 API에 직접 연결한다. 00ai.kr에서만 교차 출처 접근을 허용하며 쿠키나 리디렉션을 사용하지 않는다. 영수증 서명에 포함된 원래 주소와 기존 QR은 유지한다. 서버 원본은 이 디렉터리의 registry와 drizzle에 있다. GitHub에서 포털을 배포해도 독립 운영 중인 서명 서버와 D1 데이터는 갱신되지 않는다.
- Node 24로 `apps/draw`에서 `node tests/registry.mjs`와 `node tests/portal.mjs`를 실행한다. 운영 배포 후 `https://draw-verify.hayahoyeho.chatgpt.site/api/status`와 위의 모의 결과, 견본 PDF 대조를 확인한다.

## 운영

- 온라인 발급에는 서로 다른 역할별 토큰과 사용자가 정한 백업 암호가 필요하다. /draw/sample.pdf 는 가상 명단으로 별도 서명한 견본이다.
- 배포 원점은 registry/core.mjs의 BASE로 고정한다. 발급 후 주소를 바꾸면 기존 QR이 열리지 않는다. 발급과 취소는 서버에서 권한을 구분한다. 원본 명단, 대응표, 공개 문서 파일과 암호화 백업은 업무 담당자가 직접 보관한다. 서버에는 담당자가 공개로 승인한 메타데이터, 모집 단위별 인원, 난수와 당첨 인덱스, 발급 파일 검증값, 공개 결과와 승인·처리 이력이 남는다. 개인정보와 내부 자료를 제목·사업 ID·공개번호·사유 등에 적지 않는다. 명단 비공개 옵션은 공개번호를 보내지 않는다.
- D1의 DB 바인딩과 drizzle 마이그레이션을 사용한다. 같은 회차의 일련번호 충돌은 일괄 작업을 롤백한다. drand quicknet은 사전 예약한 한 라운드만 사용한다. BLS 검증에 실패하면 같은 라운드에서 보류한다. registry/beacon.mjs는 drand-client 1.4.2 기반이며 라이선스는 같은 폴더를 참고한다.
- 비밀 환경변수 DRAW_SIGNING_KEY는 Ed25519 PKCS#8 DER를 base64로 저장한다. DRAW_PUBLIC_KEY는 SPKI DER의 base64 변환값이다. 개인키를 저장소나 브라우저에 두지 않는다. 키를 교체하기 전 기존 검증키와 서명 이력에 대한 마이그레이션을 설계한다. DRAW_OPERATOR와 DRAW_APPROVER는 역할별 32바이트 난수의 base64url 무패딩 문자열을 SHA-256으로 해시한 소문자 16진값이다. 토큰 노출 시 새 난수를 발급하고 해당 환경변수만 교체한 다음 재배포한다. 토큰은 개인별 신원 보증을 제공하지 않는다.
- node tests/registry.mjs 로 합성 자료와 drand의 검증된 과거 회차를 이용해 발급·정정·취소·접근 통제를 시험한다. 서비스 상태는 https://draw-verify.hayahoyeho.chatgpt.site/api/status, 외부 난수 수신과 검증은 https://draw-verify.hayahoyeho.chatgpt.site/api/drand-status 에서 확인한다. 자동 파기 일정은 설정하지 않았다. 실무 적용 전에 공개 범위와 보존 기한, 백업, 내부 승인 기준을 정한다.
