#!/bin/sh
# 以 root 启动只为了一件事：Railway 挂上来的硬碟（/data）是 root 的，
# 先交给 nextjs 帐号，再用 su-exec 降权跑网站。网站本身一律不以 root 执行。
set -e
DATA_DIR="${DATA_DIR:-/data}"
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown nextjs:nodejs "$DATA_DIR"
  exec su-exec nextjs:nodejs "$@"
fi
exec "$@"
