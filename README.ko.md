[English](README.md) | **한국어**

# threadsift

**고객이 진짜 원하는 걸 감으로 찍지 마세요. 조회수 허수 말고, 실제 문의와 공유가 붙는 글만 골라냅니다.**

사업을 해보면 조회수는 얼마든지 속일 수 있다는 걸 금방 압니다. 어떤 글은 1만 명이 봤는데 문의가 0건이고, 어떤 글은 800명만 봤는데 실제 상담 3건이 들어옵니다.

`threadsift`는 Meta Threads 계정에서 **답글(replies), 공유(shares), 인용(quotes)**처럼 진짜 고객 반응만 뽑아주는 간단한 도구입니다. 개발을 모르셔도 상관없습니다. 이 페이지 링크를 직원이나 AI 비서에게 던져주고 그대로 실행해 달라고 하시면 됩니다.

![threadsift workflow](assets/threadsift-workflow.svg)

---

## 사장님들이 이걸 쓰는 이유 3가지

### 1. 돈과 시간 쓰기 전에, 48시간 만에 시장 반응부터 확인

블로그 글 하나 쓰는 데 3시간, 영상 찍는 데 반나절, 랜딩 페이지 만드는 데 며칠씩 쓰고 나서 아무 반응 없으면 그게 제일 아깝습니다. 순서를 거꾸로 잡으세요.

```mermaid
flowchart TD
    A["짧은 아이디어 3개 (각 3~4줄)"] --> B["Threads에 먼저 올리기"]
    B --> C["48시간 뒤 threadsift로 반응 확인"]
    C --> D{"답글이나 공유가 붙었나?"}
    D -- "예 (먹히는 주제)" --> E["블로그·유튜브·영업 제안서로 확장"]
    D -- "아니오 (무반응)" --> F["미련 없이 접기 — 시간·비용 세이브"]
```

- **원칙:** 짧은 글 3개 올리는 데는 10분이면 됩니다. 실제로 답글과 공유가 붙은 주제 1개만 키우고, 나머지는 시작 전에 접어버립니다.

---

### 2. “구경꾼”과 “잠재고객”을 숫자로 가르기

조회수는 그냥 지나가는 발걸음입니다. 반면 **답글과 공유는 관심의 증거**입니다. *"이거 어떻게 하는 거예요?"*, *"우리 가게에도 적용되나요?"* 같은 질문이 달리는 글 하나가, 말없이 스쳐 가는 1만 뷰짜리 글 열 개보다 사업에 훨씬 돈이 됩니다.

```mermaid
flowchart LR
    V["최근 30일 올린 글 전체"] --> S["threadsift로 답글 + 공유 순 정렬"]
    S --> R["조회수만 높고 답글 0개 -> 구경거리"]
    S --> C["답글 + 공유가 몰리는 글 -> 진짜 고객 수요"]
```

---

### 3. 매일 아침 댓글창 뒤지느라 1시간 날리지 마세요

예전 글까지 일일이 눌러보며 누가 질문했는지 찾을 필요가 없습니다. `threadsift`가 1초 만에 **답글이 가장 많이 달린 상위 3개 글**만 추려줍니다. 사장님은 딱 그 3개 링크만 열어서 질문한 고객만 챙기시면 됩니다.

---

## 코딩을 몰라도 쓰는 법

직접 명령어를 치실 필요 없습니다. 이 저장소 주소를 복사해서 쓰시는 AI 비서(Claude, ChatGPT, Hermes 등)나 담당 개발자에게 이렇게 시키면 됩니다.

> *"내 Threads 토큰으로 `threadsift` 세팅하고, 최근 30일 글 중에서 답글이랑 공유가 제일 많이 붙은 상위 5개 뽑아서 보여줘."*

---

## 기술 설정 (개발자 · AI 비서 참고용)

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
