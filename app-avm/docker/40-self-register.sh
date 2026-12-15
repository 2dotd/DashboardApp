#!/bin/sh
# Chạy tự động bởi nginx docker-entrypoint trước khi start nginx.
# Gửi thông tin app con (remote.meta.json + entry) lên Dashboard Registry
# và lặp lại định kỳ (heartbeat) ở background.
#
# ENV:
#   REGISTRY_URL        vd: http://dashboard   (tên service trong docker compose)
#   PUBLIC_URL          vd: http://localhost:3002 (URL trình duyệt truy cập được app con)
#   HEARTBEAT_INTERVAL  mặc định 10 (giây)
set -eu

META=/etc/mf/remote.meta.json
PAYLOAD=/tmp/mf-register.json
REGISTRY_URL="${REGISTRY_URL:-}"
PUBLIC_URL="${PUBLIC_URL:-}"
INTERVAL="${HEARTBEAT_INTERVAL:-10}"

if [ -z "$REGISTRY_URL" ] || [ -z "$PUBLIC_URL" ]; then
  echo "[self-register] REGISTRY_URL hoặc PUBLIC_URL chưa được set -> bỏ qua tự đăng ký"
  exit 0
fi

ENTRY="${PUBLIC_URL%/}/mf-manifest.json"
ENDPOINT="${REGISTRY_URL%/}/api/remotes/register"

# Chèn "entry" vào đầu object JSON của remote.meta.json
sed "1s|^{|{ \"entry\": \"${ENTRY}\",|" "$META" > "$PAYLOAD"

(
  state=init
  while true; do
    if wget -q -O /dev/null -T 5 \
         --header "Content-Type: application/json" \
         --post-file "$PAYLOAD" "$ENDPOINT" 2>/dev/null; then
      [ "$state" != ok ] && echo "[self-register] ✔ đã đăng ký vào ${REGISTRY_URL} (entry ${ENTRY})"
      state=ok
    else
      [ "$state" != fail ] && echo "[self-register] ✖ chưa kết nối được ${ENDPOINT}, thử lại mỗi ${INTERVAL}s..."
      state=fail
    fi
    sleep "$INTERVAL"
  done
) &

echo "[self-register] heartbeat chạy nền mỗi ${INTERVAL}s -> ${ENDPOINT}"
