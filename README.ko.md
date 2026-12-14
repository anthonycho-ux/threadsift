[English](README.md) | **한국어**

# threadsift

의존성 0개 순수 Node.js CLI — Meta Threads의 허수 조회수(`views`) 속에서 진짜 전환 신호(`replies`, `shares`, `quotes`)만 체로 걸러냅니다.

숫자부터 똑바로 보죠. 조회수는 쌉니다. 한 달에 70만 뷰가 나와도 답글이나 공유 없이 구경만 하다 가면 빈손입니다. `threadsift`는 공식 Threads Graph API에 직접 붙어서 헛된 박수 대신 실제 반응을 측정하고, 안 될 주제는 시작 전에 미리 접어버릴 수 있게 만들어 줍니다.

![threadsift workflow](assets/threadsift-workflow.svg)

---

## 실전 활용법 3가지

### 1. 콘텐츠 Kill-Gate (감으로 3시간 날리지 마세요)

누가 볼지도 모르는데 블로그 본편에 3시간, 유튜브 녹화에 2시간씩 태우는 건 하수나 하는 짓입니다. 먼저 3~4줄짜리 훅 3개만 판에 던져놓고, 48시간 뒤 숫자가 말하게 하세요.

```mermaid
flowchart TD
    A["짧은 훅 아이디어 3개 (각 3~4줄)"] --> B["Threads에 먼저 투하"]
    B --> C["48시간 뒤 실행: threadsift media --with-metrics"]
    C --> D{"replies + shares 반응?"}
    D -- "터짐 (승자)" --> E["블로그 본편 + 유튜브 데모 제작"]
    D -- "반응 0% (탈락)" --> F["즉시 폐기 — 3시간 세이브"]
```

- **원칙:** 짧은 글 3개 테스트하는 데는 10분도 안 걸립니다. 실제로 `replies`와 `shares`가 붙은 1개만 본편으로 키우고, 나머지는 미련 없이 접습니다.

---

### 2. “구경꾼 글” vs “돈 되는 글” 가르기

`views` 숫자는 눈속임을 잘합니다. 가벼운 이슈나 뉴스 코멘트는 조회수만 크게 터지고 사람은 안 남습니다. 반면 실무에 꽂히는 글은 조회수가 중간이라도 답글과 공유가 붙습니다.

```mermaid
flowchart LR
    V["최근 30일 포스트"] --> S["threadsift media --limit 30 --with-metrics"]
    S --> R["조회수만 높고 답글 없음 -> 구경꾼 소음"]
    S --> C["답글 + 공유 밀도 높음 -> 진짜 전환 자산"]
```

조회수 순위가 아니라 **replies + shares + quotes** 합산 상위 5개만 바로 뽑으려면 이렇게 돌리면 됩니다:

```bash
threadsift media --limit 30 --with-metrics \
  | jq -r 'sort_by(-((.replies // 0) + (.shares // 0) + (.quotes // 0))) | .[:5] | .[] | "\(.views // 0) views | \(.replies // 0) replies | \(.shares // 0) shares | \(.permalink)"'
```

---

### 3. API 선별 + 브라우저 잠재고객 채굴 (B2B 리드 레이더)

모든 글의 댓글창을 손으로 뒤지고 있으면 오전이 다 날아갑니다. 일을 두 단계로 쪼개세요.

1. `threadsift media --limit 20 --with-metrics`를 돌려 **답글(`replies`) 상위 3개 포스트**만 1초 만에 추려냅니다.
2. 그 3개 링크만 브라우저로 열어서, 실제로 사업·업무 자동화·세팅 고민을 묻는 사람만 확인합니다.

---

## 주요 기능

- **의존성 0개:** 순수 Node.js(`>=18`) 기본 `fetch`만 사용합니다. 설치하다 꼬일 게 없습니다.
- **계정 전체 맥박 확인 (`user-insights`):** 일별 `views`, `replies`, `reposts` 추이와 누적 `likes`, `quotes`, `followers_count` 조회.
- **포스트별 신호 추출 (`media --with-metrics`):** 최근 원글의 `views`, `likes`, `replies`, `reposts`, `quotes`, `shares` 수집 (`REPOST_FACADE` 및 답글 행 자동 제외).
- **토큰 자동 갱신 (`refresh`):** 60일짜리 Threads 토큰 만료가 14일 미만으로 남으면 실행 시 자동으로 새 토큰을 받아 `.env`에 저장합니다 (토큰 값 출력 안 함).

---

## 설치 및 설정

1. Meta 개발자 앱에서 **Threads API**를 활성화합니다 (`threads_basic`, `threads_manage_insights`).
2. 현재 폴더의 `.env` 파일(또는 환경변수 `THREADS_ACCESS_TOKEN`)에 토큰을 넣습니다:

```env
THREADS_ACCESS_TOKEN=your_long_lived_token_here
THREADS_TOKEN_EXPIRES_AT=1799999999
```

*(로컬 `.env`나 환경변수가 없으면 `~/.hermes/.env`를 fallback으로 읽습니다.)*

---

## 사용법

Node로 바로 실행하거나 `npm link`로 전역 등록해서 쓸 수 있습니다:

```bash
# 계정 전체 일별 조회수 및 팔로워 수
node threads-api.mjs user-insights

# 최근 30개 포스트의 조회수·답글·공유·인용 지표
node threads-api.mjs media --limit 30 --with-metrics

# 특정 Unix 타임스탬프 이후 포스트만 조회
node threads-api.mjs media --since 1733011200 --limit 50 --with-metrics

# 60일 토큰 수동 강제 갱신
node threads-api.mjs refresh
```

`user-insights` 응답 예시:

```json
{
 "views": {
  "total": null,
  "daily": [
   { "value": 2072, "end": "2026-12-13T08:00:00+0000" },
   { "value": 3443, "end": "2026-12-14T08:00:00+0000" }
  ]
 },
 "likes": { "total": 29, "daily": [] },
 "replies": { "total": 8, "daily": [] },
 "followers_count": { "total": 3590, "daily": [] }
}
```

`npm link` 연결 시:

```bash
threadsift user-insights
threadsift media --limit 20 --with-metrics
```

## 라이선스

MIT
