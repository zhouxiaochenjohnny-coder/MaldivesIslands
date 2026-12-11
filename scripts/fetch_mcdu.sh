#!/bin/bash
# 抓取马尔代夫研究院选岛工具列表页和全部酒店详情页到缓存目录。
# 用法：scripts/fetch_mcdu.sh <缓存目录>
# 每页间隔 1.5 秒，避免给对方网站造成压力。
set -e
DIR=${1:?请指定缓存目录}
mkdir -p "$DIR/detail"
curl -sSL -m 30 -A "Mozilla/5.0" -o "$DIR/list.html" "https://www.mcdu.cn/IsLand"
grep -o 'HotelDetail/[0-9]*' "$DIR/list.html" | sort -u | cut -d/ -f2 | while read -r id; do
  f="$DIR/detail/$id.html"
  [ -s "$f" ] && continue
  curl -sSL -m 30 -A "Mozilla/5.0" -o "$f" "https://www.mcdu.cn/Hotel/HotelDetail/$id" || echo "失败：$id"
  sleep 1.5
done
echo "完成：$(ls "$DIR/detail" | wc -l) 个详情页"
