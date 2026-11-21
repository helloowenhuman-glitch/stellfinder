# Stellfinder

스텔라이브의 공연, 굿즈, 콜라보, 오프라인 행사를 월간 캘린더로 정리하는 팬 프로젝트입니다. 정기 방송 일정은 표시하지 않습니다.

## VS Code에서 시작하기

1. VS Code에서 이 폴더를 엽니다.
2. 추천 확장 프로그램 설치 알림이 나타나면 설치합니다.
3. `.env.example`을 복사해 `.env.local` 파일을 만들고 필요한 값을 채웁니다.
4. VS Code 터미널에서 아래 명령을 실행합니다.

```bash
npm run dev
```

5. 브라우저에서 `http://localhost:3000`을 엽니다.

## 자주 쓰는 명령

```bash
# 단위 테스트
npm run test:run

# 코드 품질 검사
npm run lint

# 프로덕션 빌드 확인
npm run build

# 브라우저 E2E 테스트
npm run test:e2e
```

## 환경 변수

| 이름 | 용도 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 프로젝트 URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 브라우저에서 쓰는 공개 키 |
| `SUPABASE_SERVICE_ROLE_KEY` | 수집 작업에서만 쓰는 서버 전용 키 |
| `CLAUDE_WEBHOOK_SECRET` | Claude 루틴이 자동 등록 API를 호출할 때 사용하는 전용 비밀 키 |

`SUPABASE_SERVICE_ROLE_KEY`, `CLAUDE_WEBHOOK_SECRET`은 브라우저 코드, Git, Claude 대화에 절대 넣지 않습니다.

## Claude 루틴 자동 등록

Claude 루틴은 매일 공식 Stellive 웹사이트와 공식 X 게시물만 확인한 뒤, 아래 URL로 행사 후보를 보냅니다.

```text
POST https://내-배포-주소/api/inbound/claude
Authorization: Bearer <CLAUDE_WEBHOOK_SECRET>
Content-Type: application/json
```

요청 본문은 다음 형식입니다. `sourceUrl`은 반드시 공식 Stellive 도메인 또는 X 링크여야 하며, 정기 방송 일정은 보내지 않습니다.

```json
{
  "events": [
    {
      "title": "행사명",
      "sourceTitle": "원문 공지 제목",
      "category": "performance",
      "startAt": "2026-08-20T19:00:00+09:00",
      "endAt": null,
      "allDay": false,
      "participants": ["아오쿠모 린"],
      "location": "행사 장소 또는 온라인",
      "summary": "공식 공지를 짧게 요약한 내용",
      "sourceUrl": "https://stellive.me/news/example",
      "sourceChannel": "official-site",
      "sourcePublishedAt": "2026-08-10T09:00:00+09:00",
      "confidence": 0.95
    }
  ]
}
```

신뢰도 `0.90` 이상인 항목은 즉시 캘린더에 표시되고, 그보다 낮은 항목은 `needs_review`로 저장되어 공개되지 않습니다.

수집 시 `sourceTitle`에 원문 공지 제목을 그대로 보존하고, `startAt`과 `endAt`에는 실제 행사 시작·종료 시각을 시간대와 함께 넣습니다. 참여 멤버는 실제 참여자 전체를 기입합니다.

- 참여 멤버 목록이 순서·중복을 제외하고 같고 시작·종료 시각이 같은 일정은 제목이 달라도 하나로 처리합니다.
- 카테고리는 `offline > performance > collaboration > goods` 순으로 우선합니다. 콜라보의 저장 값은 `collaboration`입니다.
- “선안내”, “오픈!”, “마감 임박 안내”, “예약 방법 안내”, “링크 안내” 공지는 같은 행사가 있으면 링크로 연결합니다. 기존 행사가 없으면 먼저 들어온 공지로 일정을 만듭니다. 판매 기간과 멤버가 같은 마감 임박 안내도 기존 일정에 링크로 연결합니다.
- “예약 판매 오픈” 공지는 대표 제목과 대표 링크의 기준입니다. “예약 판매 오픈!”도 본공지로 처리합니다. 다른 안내 공지는 대표 제목과 행사 시각을 유지하면서 링크를 추가하고, 카테고리는 위 우선순위를 적용합니다.
- 기존의 정규화 제목·KST 시작일·카테고리 기준과, 이미 연결된 공지 URL에 따른 갱신도 지원합니다. 제목 정규화는 괄호 문자 제거, 앞뒤 공백 제거, 연속 공백 축약, 소문자화를 적용합니다.
