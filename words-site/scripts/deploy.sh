#!/usr/bin/env bash
# 部署到 ace-the-ielts.com 所在的 Cloudflare 帳號（000Powerhouse）。
# 前置：npx wrangler whoami 要看得到 000Powerhouse；database_id 已填進 wrangler.jsonc。
# 金鑰一律從 macOS 鑰匙圈直接 pipe，不落地、不印出。
set -euo pipefail
cd "$(dirname "$0")/.."
: "${CLOUDFLARE_ACCOUNT_ID:?請設定 000Powerhouse 的 CLOUDFLARE_ACCOUNT_ID}"
export WRANGLER_HIDE_BANNER=true

npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
security find-generic-password -a orca-bots -s ielts-words-zenbu-token -w | npx wrangler secret put ZENBU_API_TOKEN
security find-generic-password -a orca-bots -s ielts-words-test-passcode -w | npx wrangler secret put TEST_LOGIN_PASSCODE
# 測試學生帳號放進白名單（老師帳號靠 TEACHER_EMAILS）。
npx wrangler d1 execute DB --remote --command "INSERT INTO allowlist (email,note,expires_at,added_by,created_at) VALUES ('student-test@ace-the-ielts.com','測試學生帳號（正式開放前刪除）',NULL,'deploy-script',datetime('now')) ON CONFLICT(email) DO NOTHING"
