# Mini FM 관리자 키 만들기·바꾸기 (한 번 실행하면 끝)
#   1) 보안 난수로 43자 키를 만든다
#   2) Cloudflare worker(mini-fm-talk)의 비밀값 ADMIN_KEY로 넣는다 (예전 키는 바로 못 쓰게 됨)
#   3) 키를 클립보드에 복사한다 → 비밀번호 관리자에 저장하고, 관리자 화면(/admin) 오른쪽 위 키 칸에 붙여넣기
# 키는 화면·파일 어디에도 남기지 않는다. 잊어버리면 이 스크립트를 다시 실행해 새 키로 바꾸면 된다.
# 실행: powershell -ExecutionPolicy Bypass -File C:\aws-docker-admin\worker\set-admin-key.ps1
# 처음이면 Cloudflare 로그인 창이 뜰 수 있다 (npx wrangler login).
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$key = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')

Write-Host 'Cloudflare에 관리자 키를 넣는 중...' -ForegroundColor Cyan
$env:WRANGLER_HIDE_BANNER = 'true'
$key | npx --yes wrangler@4 secret put ADMIN_KEY
if ($LASTEXITCODE -ne 0) {
  Write-Host '실패했습니다. 먼저 npx wrangler login 으로 Cloudflare에 로그인한 뒤 다시 실행하세요.' -ForegroundColor Red
  exit 1
}

Set-Clipboard -Value $key
$key = $null
Write-Host ''
Write-Host '완료: 새 관리자 키를 Cloudflare에 넣고 클립보드에 복사했습니다.' -ForegroundColor Green
Write-Host ' 1. 지금 바로 비밀번호 관리자(크롬 비밀번호·1Password 등)에 붙여넣어 저장하세요. 다시 볼 방법이 없습니다.'
Write-Host ' 2. 관리자 화면 오른쪽 위 [키 없음 · 읽기 전용] → 키 칸에 붙여넣기 → 확인'
Write-Host ' 3. 저장한 뒤에는 클립보드를 비우세요: 아무 글자나 복사하면 됩니다.'
