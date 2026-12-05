# RE:card

신규 카드 발급 이벤트로 카드마다 얼마 이득인지 계산하고, 실적 마감일·해지 가능일·재발급 가능일을 알려주는 웹앱(PWA). 본인과 지인만 쓴다.

기획안: https://claude.ai/artifact/GKVtfzmtMyjBZTVFhdgPvY

## 스택

| 영역 | 선택 |
| --- | --- |
| 웹앱 | Next.js 16 (App Router), TypeScript, Tailwind, PWA |
| 로그인 | Better Auth (Google 로그인만) |
| DB | PostgreSQL 16 + Prisma 7 |
| 알림 | Web Push (VAPID) |
| 실행 | Docker Compose (VPS) |

## 로컬 개발

Docker가 필요하다 (Docker Desktop 또는 OrbStack).

```bash
npm install
cp .env.example .env        # 값 채우기 (아래 참고)
npm run db:up               # PostgreSQL 컨테이너 실행
npx prisma migrate deploy   # 테이블 생성
npm run dev                 # http://localhost:3000
```

스키마를 바꿀 때는 `npm run db:migrate`로 새 마이그레이션을 만든다.

## 환경 변수

- `BETTER_AUTH_SECRET`: `openssl rand -base64 32`
- Google 로그인: Google Cloud Console → API 및 서비스 → 사용자 인증 정보에서 "OAuth 클라이언트 ID"(웹 애플리케이션)를 만든다.
  - 승인된 리디렉션 URI: `{BETTER_AUTH_URL}/api/auth/callback/google` (로컬은 `http://localhost:3000/api/auth/callback/google`, VPS는 실제 도메인)
  - OAuth 동의 화면을 "테스트" 상태로 두면 테스트 사용자로 등록한 계정(최대 100명)만 로그인된다. 지인만 쓸 거면 이 상태로 충분하다.
- Web Push 키: `npx web-push generate-vapid-keys`

## VPS 배포

```bash
git clone <repo> && cd ReCard
cp .env.example .env        # BETTER_AUTH_URL을 실제 도메인(https)으로
docker compose --profile app up -d --build
```

- `migrate` 서비스가 마이그레이션을 적용한 뒤 `web`이 뜬다.
- 웹앱은 `127.0.0.1:3000`에만 열린다. Caddy나 Nginx로 HTTPS 리버스 프록시를 붙인다. PWA 설치와 푸시 알림은 HTTPS에서만 동작한다.
- DB도 `127.0.0.1:5432`에만 열린다.

## 휴대폰에서 쓰기

- 안드로이드: Chrome에서 열고 "홈 화면에 추가".
- iPhone: Safari에서 공유 → "홈 화면에 추가". 푸시 알림은 iOS 16.4 이상, 홈 화면에 추가한 경우에만 온다.
