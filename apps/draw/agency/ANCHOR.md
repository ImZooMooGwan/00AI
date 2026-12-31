# 독립 보관 서비스 설치와 인수 기준

`anchor.mjs`는 00 DRAW v5의 공고별 기록을 별도 기관이 통제하는 Amazon S3에 저장하는 선택형 연동 모듈이다. 기관의 보안 검토와 기록 관리 승인을 받아야 한다. 특정 리전, 계약, 기관 적합성 또는 보관 기간은 확정하지 않았다. 일반 추첨과 시민 QR 조회에는 AWS 자격증명이 필요하지 않다.

## 설치 전 확인

1. 기관에서 포털 운영자와 분리된 보관 담당자 및 계정을 지정한다. 실제 사용할 저장 위치, 복제·위탁 범위, 접근 기록, 보유 기간과 폐기 방식을 승인한다. **COMPLIANCE로 지정한 버전은 보유 기간을 단축하거나 기간 중에 삭제할 수 없다.** 기관의 승인을 받기 전에는 합성 자료로도 실제 저장소에 쓰지 않는다. 이 모듈은 버킷을 생성하거나 설정을 변경하지 않는다.
2. 담당자는 기존 비공개 범용 S3 버킷의 버전 관리, Object Lock, 퍼블릭 액세스 차단과 저장 암호화를 확인한다. 서비스 전용 경로를 환경별로 구분한다. 해당 경로에는 다른 작성자를 두지 않는다. 조건부 생성 `If-None-Match: *`와 COMPLIANCE, 승인한 최소·최대 보유 기간을 버킷 정책으로 강제한다. 새 버전 및 삭제 마커 생성으로 현재 객체가 달라질 수 있으므로 조건 없는 쓰기, 삭제, 수명 주기와 복제에 의한 변경을 통제한다.
3. Node.js 24를 사용하는 독립 보관 서버에서 기관이 검토한 AWS SDK for JavaScript v3의 `@aws-sdk/client-s3` 버전을 정확히 고정해 설치한다. 의존성 잠금 파일을 해당 서버 배포본에서 관리한다. SDK는 서비스가 시작될 때 서버의 IAM 역할 등 외부 자격증명 공급자를 사용한다. 포털·브라우저·저장소에 AWS 키나 서명 개인키를 전달하지 않는다.
4. 서비스 역할의 권한은 버킷 상태 조회 `s3:GetBucketVersioning`, `s3:GetBucketObjectLockConfiguration`, 전용 경로 목록 `s3:ListBucketVersions`, 객체별 `s3:PutObject`, `s3:PutObjectRetention`, `s3:GetObjectVersion`, `s3:GetObjectRetention`으로 제한한다. SSE-KMS를 사용하면 담당 부서가 해당 키의 필요한 권한도 검토한다. 삭제·관리·정책 수정 권한을 앱에 주지 않는다.
5. 인증된 서버의 ANCHOR 처리부에서만 아래와 같이 호출한다. 서비스 서명키와 서명 작업은 이 모듈 밖에서 관리한다.

```js
import {createAnchor} from './anchor.mjs';
const record = await createAnchor({bucket, region, owner, prefix, retentionDays});
// 각 회차 요청을 인증하고 입력 지문을 확인한 다음 호출한다.
const evidence = await record(input);
```

`owner`는 12자리 버킷 소유 계정 문자열이다. `prefix`는 영문·숫자·밑줄·하이픈으로 구성한 경로이며 하위 경로 구분자는 슬래시다. `retentionDays`는 승인받은 양의 정수다. 저장 요청은 해당 일수에 통신 여유 10초를 더한다. 기관이 승인한 최대 기간에 맞는지 확인한다. 포털 연동 서비스의 공개키는 독립 경로로 검증해 등록한다.

## 저장과 감사

- 요청에는 v5의 회차·시도·단계·봉인값 등 허용된 필드만 받는다. 원명부, 메일, 로그인 정보, 포기 사유 원문 및 대응표를 저장하지 않는다. `<prefix>/<ref>/<sequence>.json`에는 평면 객체의 키를 오름차순 정렬한 UTF-8 JSON을 저장한다. 같은 경로에서 다른 내용, 다수 버전, 삭제 마커 또는 불완전한 목록을 발견하면 중지한다.
- 성공 전후 고정된 객체 버전, SHA-256, 전체 바이트, 저장 시각, COMPLIANCE와 보유 종료 시점을 대조한다. 기존 객체는 같은 내용을 확인한 경우만 재사용한다. 응답 유실이나 동시 요청 충돌 시 동일한 순서·회차로만 재시도한다. 서명 문서에는 `immutable`, `storedAt`, `retainUntil`, `versionHash`, `reference`를 기록한다. 시간은 UTC 기준 밀리초, 해시는 소문자 16진수 SHA-256이다. 포털은 참조 지문만 공개한다.
- 별도 감사자는 저장소에서 원래 버전을 찾아 검증한다. 버전 ID의 UTF-8 바이트를 해시한 값이 `versionHash`다. `reference`는 배열 `["00DRAW/anchor/s3/v1",owner,region,bucket,key,versionHash,객체바이트해시,storedAt,retainUntil]`을 공백 없는 JSON UTF-8로 인코딩한 해시다. 오프라인 서명 확인과 별도로 보관 대장의 회차별 누락·추가·중복 여부를 대조한다.
- 난수 예약은 quicknet의 지정 회차와 공개 예정 시각이 일치해야 한다. 0회차로 표시된 순번 승계는 난수를 쓰지 않는다. 서버 시계를 동기화하고 기관이 신뢰할 시각 증빙 요건을 심사한다. S3 수정 시각은 독립 공인 시각인증서를 대신하지 않는다. 이 모듈은 최대 6초 동안 대기하며 공개 0.5초 전부터 새 기록 쓰기를 시작하지 않는다. 이미 전송된 요청이 늦게 저장되는 경우에도 성공을 확인하거나 발표를 허용하지 않는다. 양쪽 기록을 보존하고 해당 회차를 보류한다.

## 시험과 인수

저장소 루트에서 `node apps/draw/tests/anchor-v51.mjs`를 실행한다. 이 시험은 격리된 모의 저장소로 경합, 통신 유실, 바이트·기간·버전 불일치 및 지연을 확인한다. 실제 운영 인수에는 별도 계정에서 승인된 합성 기록을 써서 다시 읽고, 접근 권한과 삭제 제한을 확인한 기록이 필요하다. 예약부터 수신 증거까지의 왕복 시간과 장애 복구를 측정한 뒤 기관 담당자가 결과를 결재한다. 실서비스 접근 권한이 없으면 운영 확인은 보류한다.

## AWS 공식 기술 문서

- [Object Lock의 보유 방식과 버전](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html)
- [조건부 쓰기 및 동시 요청](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)
- [PutObject의 조건·버전·체크섬](https://docs.aws.amazon.com/AmazonS3/latest/API/API_PutObject.html) · [GetObject의 보유 상태](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html)
- [Object Lock 권한과 관리](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-managing.html) · [S3 API별 필수 권한](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-with-s3-policy-actions.html)
