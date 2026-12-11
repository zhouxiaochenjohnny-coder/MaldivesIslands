"""把 fetch_mcdu.sh 抓到的页面解析成 js/data.js。

用法：python3 scripts/build_data.py <缓存目录> <抓取日期，如 2026-12-11>
"""
import html, json, os, re, sys

CACHE, DATE = sys.argv[1], sys.argv[2]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'js', 'data.js')

def text_lines(s):
    s = re.sub(r'<script[\s\S]*?</script>', '', s); s = re.sub(r'<style[\s\S]*?</style>', '', s)
    s = re.sub(r'<br\s*/?>', '\n', s)
    t = html.unescape(re.sub(r'<[^>]+>', '\n', s))
    return [l.strip() for l in t.split('\n') if l.strip()]

# 列表页
lst = open(os.path.join(CACHE, 'list.html'), encoding='utf-8').read()
rows = re.findall(r'<tr>\s*<td>\s*<a href="/Hotel/HotelDetail/(\d+)"[^>]*>(.*?)</a>\s*</td>(.*?)</tr>', lst, re.S)
items = []
for hid, name, rest in rows:
    zh, _, en = html.unescape(name).partition('<br>')
    tds = re.findall(r'<td>(.*?)</td>', rest, re.S)
    clean = lambda x: html.unescape(re.sub(r'<[^>]+>', ' ', x)).strip()
    hw = [html.unescape(p).strip() for p in re.findall(r'<p>(.*?)</p>', tds[6])]
    items.append(dict(id=int(hid), zh=zh.strip(), en=en.strip(), star=clean(tds[0]),
        transfer=[x for x in clean(tds[1]).split(',') if x], meals=[x for x in clean(tds[2]).split(',') if x],
        reef=clean(tds[3]), beach=clean(tds[4]), tags=[x for x in clean(tds[5]).split(',') if x], hardware=hw))

KEYS = ['岛屿别名','所属环礁','岛屿大小','环岛用时','上岛时间','拖尾沙滩','中文服务','酒店集团','翻新时间','距离机场',
        '房间数量','沙屋数量','水屋数量','餐厅数量','酒吧数量','沙屋泳池','水屋泳池','儿童乐园','玻璃地板','水屋网床','公共泳池']
def section(lines, start, stops):
    out, on = [], False
    for l in lines:
        if l == start: on = True; continue
        if on and l in stops: break
        if on: out.append(l)
    return out

missing = []
for it in items:
    p = os.path.join(CACHE, 'detail', '%d.html' % it['id'])
    if not os.path.exists(p) or os.path.getsize(p) < 1000:
        missing.append(it['id']); continue
    L = text_lines(open(p, encoding='utf-8', errors='ignore').read())
    d = {}
    for i, l in enumerate(L):
        m = re.match(r'^(%s)：(.*)$' % '|'.join(KEYS), l)
        if m and m.group(1) not in d:
            v = m.group(2).strip()
            if not v and i + 1 < len(L): v = L[i + 1]
            if m.group(1) == '所属环礁' and i + 1 < len(L) and re.match(r'^[A-Za-z]', L[i + 1]): v = v + '|' + L[i + 1]
            d[m.group(1)] = v
    m = next((l for l in L if l.startswith('参考价格:')), None)
    it['price'] = int(re.sub(r'\D', '', m)) if m and re.search(r'\d', m) else None
    note = None
    for i, l in enumerate(L):
        if re.match(r'^参考价格:\d+元$', l):
            for j in range(i + 1, min(i + 4, len(L))):
                if '参考价' in L[j] or '晚' in L[j]: note = L[j]; break
            break
    it['priceNote'] = note
    it['info'] = d
    it['pros'] = section(L, '岛屿优势', {'岛屿缺点', 'Room display'})
    it['cons'] = section(L, '岛屿缺点', {'Room display', '房型展示'})

# ---------- 转换为站点数据 ----------
raw = items
STAR = {'经济四星': 4, '豪华五星': 5, '奢华六星': 6, '顶级七星': 7}
TR = {'快艇': 'speedboat', '水上飞机': 'seaplane', '内陆飞机+快艇': 'domestic'}
MEAL = {'早餐BB': 'BB', '早晚餐HB': 'HB', '早中晚FB': 'FB', '一价全包AI': 'AI'}
SIZE = {'中小型': '中型', '中大型': '大型', '大型岛': '大型'}
REEF = {'顶级': 5, '中等偏上': 4, '中等': 3, '中等偏下': 2, '较差': 1}
def num(v):
    m = re.search(r'\d+', v or ''); return int(m.group()) if m else None
def yes(v): return (v or '').startswith('有')
def short(lst):
    out = []
    for x in lst[:3]:
        x = re.sub(r'^第[一二三四五六七八九十]+[，,、]\s*', '', x)
        x = re.split(r'[。；;]', x)[0].strip('，, ')
        if len(x) > 46: x = x[:45] + '…'
        if x: out.append(x)
    return out
out, warn = [], []
for r in raw:
    i = r.get('info', {})
    atoll = (i.get('所属环礁') or '').split('|')
    try:
        o = dict(id=r['id'], zh=r['zh'], en=r['en'], alias=i.get('岛屿别名', ''),
            star=STAR[r['star']], transfer=[TR[t] for t in r['transfer'] if t in TR],
            minutes=num(i.get('上岛时间')), transferText=i.get('上岛时间', ''),
            meals=[MEAL[m] for m in r['meals'] if m in MEAL], reef=REEF.get(r['reef'], 0), beach=r['beach'].replace('级', ''),
            tags=r['tags'], poolSand='私人泳池（沙）' in r['hardware'], poolWater='私人泳池（水）' in r['hardware'],
            kidsPlay='儿童乐园' in r['hardware'] or yes(i.get('儿童乐园')),
            atoll=atoll[0].strip(), atollEn=atoll[1].strip() if len(atoll) > 1 else '',
            size=SIZE.get(i.get('岛屿大小', ''), i.get('岛屿大小', '')), sizeRaw=i.get('岛屿大小', ''), group=(i.get('酒店集团') or '').strip(), renovated=num(i.get('翻新时间')),
            rooms=num(i.get('房间数量')), beachVillas=num(i.get('沙屋数量')), waterVillas=num(i.get('水屋数量')),
            restaurants=num(i.get('餐厅数量')), bars=num(i.get('酒吧数量')),
            chinese=yes(i.get('中文服务')), trailing=yes(i.get('拖尾沙滩')), glass=yes(i.get('玻璃地板')),
            price=r.get('price'), priceNote=r.get('priceNote') or '', pros=short(r.get('pros', [])), cons=short(r.get('cons', [])))
    except KeyError as e:
        warn.append((r['id'], str(e))); continue
    if not r.get('info'): warn.append((r['id'], 'no detail'))
    out.append(o)
js = ('/* 由 scripts/build_data.py 根据马尔代夫研究院（mcdu.cn）公开页面生成，请勿手工修改。 */\n'
      'window.DATA_SOURCE = "马尔代夫研究院 mcdu.cn";\nwindow.DATA_UPDATED = "%s";\nwindow.ISLANDS = %s;\n'
      % (DATE, json.dumps(out, ensure_ascii=False, separators=(',', ':'))))
open(OUT, 'w', encoding='utf-8').write(js)
print('岛屿 %d 座，缺详情 %d，警告 %s，文件 %d 字节' % (len(out), len(missing), warn[:20], len(js)))
