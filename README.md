# market-replay-studio

一个面向 A 股、港股、美股的行情复盘网站。输入股票名称或代码并选择交易日期，即可生成当天分时走势图或近期开线图，并导出回放视频。

## Features

- 支持 A 股、港股、美股代码与常见中文名查询
- 支持当天分时图回放
- 支持近 10 / 30 / 60 / 120 天 K 线查看与自定义区间
- 支持导出回放视频
- 支持盘口快照、成交明细、完整分钟点列表联动展示
- 区分中港股与美股的涨跌颜色规则

## Tech Stack

- Node.js
- 原生 HTML / CSS / JavaScript
- 东方财富行情数据接口
- `ffmpeg-static` 用于 MP4 转码

## Local Development

要求：

- Node.js 20 或更高版本

安装依赖：

```bash
npm install
```

启动服务：

```bash
npm start
```

打开 [http://localhost:3000](http://localhost:3000)。

## Supported Inputs

- 美股：`AAPL`、`TSLA`、`NVDA`
- 港股：`0700.HK`
- A 股：`600519`、`600519.SH`、`SH600519`
- 中文名：`腾讯`、`贵州茅台`

## Project Structure

```text
.
├── public/
│   ├── app.js
│   ├── styles.css
│   └── js/
│       ├── formatters.js
│       ├── market.js
│       └── playback.js
├── docs/
│   └── VIBE_CODING_GUIDE.md
├── server.js
├── package.json
└── README.md
```

## Notes

- 分时数据通常仅支持最近几个交易日，具体以数据源可用性为准
- `ffmpeg-static` 不可用时，网站仍可运行，但 MP4 导出会降级或失败
- 数据来自第三方行情接口，仅供展示与复盘，不构成投资建议

## Documentation

- 产品与开发文档：[docs/VIBE_CODING_GUIDE.md](/Users/zhigaoliao/Documents/AIWork/K/docs/VIBE_CODING_GUIDE.md)
