# 프로젝트 4

명세서 기반 1대1 턴제 수집형 판타지 카드게임.

## 실행

- `npm install`
- `npm run dev` — 로컬 개발 서버
- `npm run build` — 정적 빌드
- `npm run dev:worker` — Cloudflare Worker + Durable Objects 로컬 실행(친선 대전 포함)

## 배포

Cloudflare Workers에 `wrangler.toml`을 연결해 배포합니다. 친선 대전은 Durable Objects를 사용하는 서버 연결이 필요합니다.

게임 데이터와 규칙 엔진은 화면 코드와 분리되어 있습니다. 기본 진행 데이터는 브라우저 로컬 저장소에 버전 관리해 보관합니다.
