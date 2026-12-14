#!/usr/bin/env bash
# 部署單字站到 ace-the-ielts.com 所在的 Cloudflare 帳號（000Powerhouse）。
#
# 用法：CLOUDFLARE_ACCOUNT_ID=<000Powerhouse 帳號 ID> scripts/deploy.sh
#
# Cloudflare token 用單字站專用的那把（鑰匙圈 account orca-bots、service cloudflare-ielts-words），
# 只在每個 wrangler 指令前臨時覆蓋 CLOUDFLARE_API_TOKEN，不改 shell 設定、不寫檔、不印出。
# Zenbu token 與測試通行碼同樣從鑰匙圈直接 pipe 給 `wrangler secret put`。
set -euo pipefail
cd "$(dirname "$0")/.."
: "${CLOUDFLARE_ACCOUNT_ID:?請設定 000Powerhouse 的 CLOUDFLARE_ACCOUNT_ID}"
export CLOUDFLARE_ACCOUNT_ID WRANGLER_HIDE_BANNER=true

kc() { security find-generic-password -a orca-bots -s "$1" -w; }
wr() { CLOUDFLARE_API_TOKEN="$(kc cloudflare-ielts-words)" npx wrangler "$@"; }

kc cloudflare-ielts-words >/dev/null || { echo "鑰匙圈找不到 cloudflare-ielts-words" >&2; exit 1; }
kc ielts-words-zenbu-token >/dev/null || { echo "鑰匙圈找不到 ielts-words-zenbu-token" >&2; exit 1; }
kc ielts-words-test-passcode >/dev/null || { echo "鑰匙圈找不到 ielts-words-test-passcode" >&2; exit 1; }

# 1. D1：還沒建就建，並把 database_id 寫回 wrangler.jsonc
if grep -q '"database_id": "00000000-0000-0000-0000-000000000000"' wrangler.jsonc; then
  id=$(wr d1 list --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).find(d=>d.name==="ielts-words");process.stdout.write(r?r.uuid:"")})')
  if [ -z "$id" ]; then
    wr d1 create ielts-words >/dev/null
    id=$(wr d1 list --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).find(d=>d.name==="ielts-words");process.stdout.write(r?r.uuid:"")})')
  fi
  [ -n "$id" ] || { echo "建立 D1 失敗" >&2; exit 1; }
  sed -i '' "s/\"database_id\": \"00000000-0000-0000-0000-000000000000\"/\"database_id\": \"$id\"/" wrangler.jsonc
  echo "D1 ielts-words: $id"
fi

# 2. 資料表
wr d1 migrations apply DB --remote

# 3. 部署。綁自訂網域失敗（例如 token 權限不夠）時，退回只部署 workers.dev。
if ! wr deploy; then
  echo "含 words.ace-the-ielts.com 的部署失敗，改成只部署 workers.dev" >&2
  node -e 'const fs=require("fs");const s=fs.readFileSync("wrangler.jsonc","utf8").replace(/\n\s*"routes":[^\n]*\n/,"\n");fs.writeFileSync("wrangler.workersdev.jsonc",s)'
  trap 'rm -f wrangler.workersdev.jsonc' EXIT
  wr deploy --config wrangler.workersdev.jsonc
  echo "CUSTOM_DOMAIN_FAILED=1"
fi

# 4. Secret（從鑰匙圈直接 pipe）
kc ielts-words-zenbu-token | wr secret put ZENBU_API_TOKEN
kc ielts-words-test-passcode | wr secret put TEST_LOGIN_PASSCODE

# 5. 測試學生帳號放進白名單（老師測試帳號靠 TEACHER_EMAILS）
wr d1 execute DB --remote --command "INSERT INTO allowlist (email,note,expires_at,added_by,created_at) VALUES ('student-test@ace-the-ielts.com','測試學生帳號（正式開放前刪除）',NULL,'deploy-script',strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(email) DO NOTHING"
echo "部署完成"
