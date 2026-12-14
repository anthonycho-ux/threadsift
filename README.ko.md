[English](README.md) | **한국어**

# threadsift

**Aside Browser와 함께 쓰도록 만든 도구입니다. 진짜 고객이 반응한 글 3개만 1초 만에 추려내고, 브라우저 후속 작업은 Aside에게 넘기세요.**

사업을 해보면 조회수는 얼마든지 속일 수 있다는 걸 금방 압니다. 어떤 글은 1만 명이 봤는데 문의가 0건이고, 어떤 글은 800명만 봤는데 실제 상담 3건이 들어옵니다.

`threadsift`는 Meta Threads에서 **답글(replies), 공유(shares), 인용(quotes)**처럼 돈이 되는 숫자만 1초 만에 뽑아내고, **Aside Browser**가 그 링크를 바로 열어 로그인된 화면에서 실제 댓글·국가 통계(`threads.com/insights`)·후속 응대까지 이어서 처리하게 해줍니다.

![threadsift workflow](assets/threadsift-workflow.svg)

---

## `threadsift` + Aside Browser가 같이 돌아가는 방식

Threads 공식 API는 숫자를 빠르게 뽑아주지만, **누가 댓글을 달았는지, 한국/미국/캐나다 비중이 얼마인지, 로그인된 Threads 화면에서 어떻게 답글을 달지**는 API만으로 해결할 수 없습니다. 이 빈칸을 Aside Browser가 메워줍니다.

```mermaid
flowchart LR
    A["threadsift (1초 숫자 선별)"] -->|"답글·공유 상위 3개 글 추출"| B["Aside Browser (로그인된 브라우저)"]
    B --> C["해당 글 3개만 열어 실제 고객 댓글 읽기"]
    B --> D["threads.com/insights에서 국가·연령 통계 확인"]
    B --> E["답글 초안 작성 또는 터진 주제를 블로그·상품으로 확장"]
```

---

## 사장님들이 이걸 쓰는 이유 3가지

### 1. 돈과 시간 쓰기 전에, 48시간 만에 시장 반응부터 확인

블로그 글 하나 쓰는 데 3시간, 영상 찍는 데 반나절 쓰고 나서 아무 반응 없으면 그게 제일 아깝습니다. 순서를 거꾸로 잡으세요.

```mermaid
flowchart TD
    A["짧은 아이디어 3개 (각 3~4줄)"] --> B["Threads에 먼저 올리기"]
    B --> C["48시간 뒤 Aside로 threadsift 실행"]
    C --> D{"답글이나 공유가 붙었나?"}
    D -- "예 (먹히는 주제)" --> E["블로그·유튜브·영업 제안서로 확장"]
    D -- "아니오 (무반응)" --> F["미련 없이 접기 — 시간·비용 세이브"]
```

- **원칙:** 짧은 글 3개 올리는 데는 10분이면 됩니다. 실제로 답글과 공유가 붙은 주제 1개만 키우고, 나머지는 시작 전에 접어버립니다.

---

### 2. “구경꾼”과 “잠재고객”을 숫자로 가르기

조회수는 그냥 지나가는 발걸음입니다. 반면 **답글과 공유는 관심의 증거**입니다. *"이거 어떻게 하는 거예요?"*, *"우리 가게에도 적용되나요?"* 같은 질문이 달리는 글 하나가, 말없이 스쳐 가는 1만 뷰짜리 글 열 개보다 사업에 훨씬 돈이 됩니다.

---

### 3. 매일 아침 댓글창 뒤지느라 1시간 날리지 마세요

예전 글까지 일일이 눌러보며 누가 질문했는지 찾을 필요가 없습니다. `threadsift`가 1초 만에 **답글이 가장 많이 달린 상위 3개 글**만 추려주면, Aside Browser가 딱 그 3개 대화만 열어서 질문한 고객만 챙겨줍니다.

---

## Aside Browser에 그대로 복사해서 시키는 법 (코딩 불필요)

터미널을 열 필요도 없습니다. **Aside Browser**에 아래 문장을 그대로 붙여넣고 시키세요.

> *"https://github.com/anthonycho-ux/threadsift 를 써서 최근 30일 내 Threads 글 중 답글이랑 공유가 제일 많이 붙은 상위 3개를 뽑아줘. 그다음 로그인된 내 Threads에서 그 글 3개만 열어서 사업이나 서비스에 관심 보인 댓글이 있는지 정리해 주고, threads.com/insights에서 국가별 팔로워 비중도 같이 확인해 줘."*

---

## 기술 설정 (Aside 에이전트 · 개발자 참고용)

- **외부 패키지 0개:** 순수 Node.js(`>=18`) 기본 `fetch`만 사용합니다.
- **계정 전체 지표 (`user-insights`):** 일별 조회수, 답글, 리포스트 추이 및 누적 좋아요, 인용, 팔로워 수 조회.
- **포스트별 지표 (`media --with-metrics`):** 내 원글 각각의 `views`, `likes`, `replies`, `reposts`, `quotes`, `shares` 수집 (리포스트 및 답글 행 제외).
- **토큰 자동 갱신 (`refresh`):** 60일짜리 Threads 토큰 만료가 14일 미만이면 자동 갱신.

### 1. Threads API 토큰 넣기

Meta 개발자 앱에서 **Threads API**(`threads_basic`, `threads_manage_insights`)를 켜고, `.env` 파일(또는 환경변수 `THREADS_ACCESS_TOKEN`)에 저장합니다:

```env
THREADS_ACCESS_TOKEN=your_long_lived_token_here
THREADS_TOKEN_EXPIRES_AT=1799999999
```

*(로컬 `.env`나 환경변수가 없으면 `~/.hermes/.env`를 fallback으로 읽습니다.)*

### 2. 실행 명령어

```bash
# 계정 일별 조회수 및 팔로워 수 확인
node threads-api.mjs user-insights

# 최근 30개 포스트의 조회수·답글·공유·인용 지표 뽑기
node threads-api.mjs media --limit 30 --with-metrics

# 답글 + 공유 + 인용 합산 상위 5개만 추출 (jq 필요)
node threads-api.mjs media --limit 30 --with-metrics \
  | jq -r 'sort_by(-((.replies // 0) + (.shares // 0) + (.quotes // 0))) | .[:5] | .[] | "\(.views // 0) views | \(.replies // 0) replies | \(.shares // 0) shares | \(.permalink)"'

# 60일 토큰 수동 갱신
node threads-api.mjs refresh
```

## 라이선스

MIT
