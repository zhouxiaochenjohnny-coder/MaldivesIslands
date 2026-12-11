/* 文案、问卷、筛选项和选岛知识。界面逻辑在 ui.js / app.js，打分在 scoring.js。 */
(function (root) {
  "use strict";
  var MI = root.MI = root.MI || /** @type {MINamespace} */ ({});

  MI.LABEL = {
    star: { 4: "经济四星", 5: "豪华五星", 6: "奢华六星", 7: "顶级七星" },
    transfer: { speedboat: "快艇", seaplane: "水上飞机", domestic: "内飞 + 快艇" },
    meal: { BB: "早餐 BB", HB: "早晚餐 HB", FB: "早中晚 FB", AI: "一价全包 AI" },
    reef: { 5: "顶级", 4: "中等偏上", 3: "中等", 2: "中等偏下", 1: "较差", 0: "未标注" }
  };

  MI.SOURCE = {
    name: "马尔代夫研究院",
    list: "https://www.mcdu.cn/IsLand",
    detail: "https://www.mcdu.cn/Hotel/HotelDetail/"
  };

  MI.STEPS = [
    { key: "group", title: "这次和谁一起去？", hint: "同行人决定了岛的基本盘。", type: "single",
      options: [
        { v: "couple", t: "情侣 / 蜜月", d: "看重浪漫与私密" },
        { v: "family", t: "带孩子", d: "需要儿童设施" },
        { v: "friends", t: "朋友 / 带父母", d: "看重活动与便利" },
        { v: "diver", t: "潜水 / 浮潜爱好者", d: "海底比房间重要" }
      ] },
    { key: "budget", title: "每人预算上限？", hint: "按参考价口径：两人同住时每人约 4 晚酒店 + 上岛交通，不含国际机票。", type: "single",
      options: [
        { v: 15000, t: "1.5 万以内", d: "经济四星为主" },
        { v: 25000, t: "2.5 万以内", d: "多数五星岛" },
        { v: 40000, t: "4 万以内", d: "六星与部分七星" },
        { v: 0, t: "不设上限", d: "只要合适就行" }
      ] },
    { key: "prefs", title: "你最看重什么？", hint: "最多选 3 项，越靠前权重越高。", type: "multi", max: 3,
      options: [
        { v: "reef", t: "浮潜屋礁", d: "下水就能看鱼" },
        { v: "beach", t: "沙滩颜值", d: "A 级沙滩、拖尾沙滩" },
        { v: "transfer", t: "上岛方便", d: "路上少折腾" },
        { v: "ai", t: "一价全包", d: "吃喝不用算钱" },
        { v: "pool", t: "私人泳池", d: "水屋或沙屋带泳池" },
        { v: "quiet", t: "安静私密", d: "小岛、房间少" },
        { v: "variety", t: "餐厅活动多", d: "住久了不无聊" },
        { v: "chinese", t: "中文服务", d: "沟通无障碍" },
        { v: "new", t: "新开或新翻新", d: "硬件新" }
      ] },
    { key: "arrival", title: "航班几点落地马累？", hint: "水上飞机只在白天飞，这一项影响很大。", type: "single",
      options: [
        { v: "day", t: "15:00 前", d: "各种交通都能当天上岛" },
        { v: "night", t: "15:00 后", d: "只能水飞的岛通常要在马累住一晚" },
        { v: "unknown", t: "还没订机票", d: "暂不考虑" }
      ] },
    { key: "seasick", title: "坐船容易晕吗？", hint: "长时间快艇在风浪天会颠簸。", type: "single",
      options: [
        { v: "no", t: "不晕", d: "" },
        { v: "mild", t: "有点晕", d: "" },
        { v: "yes", t: "很容易晕", d: "" }
      ] }
  ];

  /* 筛选维度与 mcdu 选岛工具一致；同组为「或」，组间为「且」 */
  function has(list, v) { return list.indexOf(v) > -1; }
  MI.FILTERS = [
    { id: "p1", t: "1.5 万以内", g: "每人价", fn: function (i) { return i.price && i.price <= 15000; } },
    { id: "p2", t: "1.5–2.5 万", g: "每人价", fn: function (i) { return i.price > 15000 && i.price <= 25000; } },
    { id: "p3", t: "2.5–4 万", g: "每人价", fn: function (i) { return i.price > 25000 && i.price <= 40000; } },
    { id: "p4", t: "4 万以上", g: "每人价", fn: function (i) { return i.price > 40000; } },
    { id: "s4", t: "四星", g: "星级", fn: function (i) { return i.star === 4; } },
    { id: "s5", t: "五星", g: "星级", fn: function (i) { return i.star === 5; } },
    { id: "s6", t: "六星", g: "星级", fn: function (i) { return i.star === 6; } },
    { id: "s7", t: "七星", g: "星级", fn: function (i) { return i.star === 7; } },
    { id: "speedboat", t: "快艇", g: "上岛", fn: function (i) { return has(i.transfer, "speedboat"); } },
    { id: "seaplane", t: "水上飞机", g: "上岛", fn: function (i) { return has(i.transfer, "seaplane"); } },
    { id: "domestic", t: "内飞 + 快艇", g: "上岛", fn: function (i) { return has(i.transfer, "domestic"); } },
    { id: "BB", t: "BB", g: "餐标", fn: function (i) { return has(i.meals, "BB"); } },
    { id: "HB", t: "HB", g: "餐标", fn: function (i) { return has(i.meals, "HB"); } },
    { id: "FB", t: "FB", g: "餐标", fn: function (i) { return has(i.meals, "FB"); } },
    { id: "AI", t: "全包 AI", g: "餐标", fn: function (i) { return has(i.meals, "AI"); } },
    { id: "r5", t: "顶级", g: "浮潜", fn: function (i) { return i.reef === 5; } },
    { id: "r4", t: "中等偏上", g: "浮潜", fn: function (i) { return i.reef === 4; } },
    { id: "r3", t: "中等", g: "浮潜", fn: function (i) { return i.reef === 3; } },
    { id: "r2", t: "偏下 / 较差", g: "浮潜", fn: function (i) { return i.reef > 0 && i.reef <= 2; } },
    { id: "bA", t: "A 级", g: "沙滩", fn: function (i) { return i.beach === "A"; } },
    { id: "bB", t: "B 级", g: "沙滩", fn: function (i) { return i.beach === "B"; } },
    { id: "kids", t: "儿童乐园", g: "设施", fn: function (i) { return i.kidsPlay; } },
    { id: "cn", t: "中文服务", g: "设施", fn: function (i) { return i.chinese; } },
    { id: "pw", t: "水屋泳池", g: "设施", fn: function (i) { return i.poolWater; } },
    { id: "tr", t: "拖尾沙滩", g: "设施", fn: function (i) { return i.trailing; } },
    { id: "adult", t: "成人岛", g: "设施", fn: function (i) { return i.adults; } }
  ];

  MI.SORTS = [
    { id: "default", t: "默认排序" },
    { id: "priceAsc", t: "价格从低到高", fn: function (a, b) { return (a.price || 1e9) - (b.price || 1e9); } },
    { id: "priceDesc", t: "价格从高到低", fn: function (a, b) { return (b.price || 0) - (a.price || 0); } },
    { id: "reef", t: "浮潜从好到差", fn: function (a, b) { return b.reef - a.reef; } },
    { id: "beach", t: "沙滩从好到差", fn: function (a, b) { return b.beachScore - a.beachScore; } },
    { id: "transfer", t: "上岛从快到慢", fn: function (a, b) { return (a.minutes || 999) - (b.minutes || 999); } },
    { id: "newest", t: "翻新从新到旧", fn: function (a, b) { return (b.renovated || 0) - (a.renovated || 0); } }
  ];

  /* 每条：大白话 + 正文 + 案例 + 反过来看 */
  MI.GUIDE = [
    { h: "上岛交通", sub: "快艇、水飞、内飞",
      plain: "岛离机场越远，海往往越干净，但路上越折腾。",
      body: "快艇适合离马累近的岛，按固定班次出发。水上飞机只在白天飞，能到远处环礁。内飞是先坐国内航班，再转快艇。",
      c: "库拉玛蒂岛可选水飞约 20 分钟，也可坐快艇约 1.5 小时。快艇按落地时间排班，最晚一班只接 15:30 前落地的航班。",
      flip: "近岛不等于差。不少离马累几十分钟快艇的岛，浮潜评级也是顶级。" },
    { h: "浮潜屋礁", sub: "下水就能看鱼",
      plain: "屋礁就是紧挨着岛的珊瑚礁，从沙滩走下去就能浮潜。",
      body: "浮潜评级高的岛，每天想下水就下水。评级低的岛，想看珊瑚要报出海项目，通常另外收费。",
      c: "同样住 4 晚，浮潜顶级的岛可以天天看鱼；浮潜较差的岛，可能只出海一两次。",
      flip: "屋礁好的岛岸边常有珊瑚碎石。不会游泳、只想泡潟湖的人，反而更适合潟湖大的岛。" },
    { h: "餐标", sub: "BB、HB、FB、AI",
      plain: "BB 只含早餐，HB 含早晚餐，FB 含三餐，AI 是三餐加部分酒水。",
      body: "HB 和 FB 一般不含离岛当天的晚餐。AI 各岛内容差别大，有的含高级酒水，有的只含基础饮料。",
      c: "坐深夜航班回国，离岛当天在岛上待到傍晚。这天的晚餐通常不在餐标内，需要另付。",
      flip: "FB 听起来全，但果汁和酒水通常另付。爱喝饮料的人，算下来可能不如直接选 AI。" },
    { h: "水屋还是沙屋", sub: "推门下海，还是推门踩沙",
      plain: "水屋视野开阔，沙屋有树荫、更私密。",
      body: "水屋适合蜜月拍照。沙屋带小孩更安全，也更容易拥有私人花园。",
      c: "带 3 岁孩子住水屋，阳台下面就是深水，大人得时刻盯着。很多家庭会选沙屋，再安排一晚水屋体验。",
      flip: "水屋多建在潟湖上，水下可能是沙地，不一定能直接看到珊瑚。" },
    { h: "参考价怎么看", sub: "不是你出行那天的实价",
      plain: "参考价是某个日期段、某个房型的每人套餐价。",
      body: "参考价通常按入门房型、指定餐标和上岛交通计算，不含国际机票。旺季、升级房型、换餐标都会让价格明显上涨。",
      c: "库拉玛蒂岛的参考价按 4 晚沙滩别墅、FB 餐标、快艇往返计算。改住水屋并升级 AI，总价会高出不少。",
      flip: "参考价低的岛不一定最省钱。交通贵、餐标少的岛，在岛上的额外花费可能更多。" },
    { h: "什么季节去", sub: "干季与雨季",
      plain: "干季天气稳但贵，雨季便宜但要看运气。",
      body: "一般认为 12 月到次年 4 月是干季，海况平稳，价格最高。5 月到 11 月多阵雨，价格更低。（常见说法，置信度中）",
      c: "想看蝠鲼群，可以关注芭环礁汉尼法鲁湾，聚集高峰多在 6–11 月，正好落在雨季。",
      flip: "雨季不等于天天下雨，多为阵雨。但野生动物从不保证出现，别把它当成唯一目的。" }
  ];
})(typeof window !== "undefined" ? window : globalThis);
