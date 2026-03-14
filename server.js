import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(__dirname, "public");
const port = process.env.PORT || 3000;
const eastmoneyToken = "D43BF722C8E33BDC906FB84D85E326E8";
const require = createRequire(import.meta.url);

let ffmpegPath = null;
try {
  ffmpegPath = require("ffmpeg-static");
} catch {
  ffmpegPath = null;
}

const stockAliases = new Map([
  ["apple", "AAPL"],
  ["tesla", "TSLA"],
  ["nvidia", "NVDA"],
  ["microsoft", "MSFT"],
  ["google", "GOOGL"],
  ["alphabet", "GOOGL"],
  ["amazon", "AMZN"],
  ["meta", "META"],
  ["腾讯", "00700"],
  ["阿里巴巴", "BABA"],
  ["贵州茅台", "600519"],
  ["宁德时代", "300750"],
  ["比亚迪", "002594"],
  ["平安银行", "000001"]
]);

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function collectRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function normalizeQuery(input) {
  const trimmed = (input || "").trim();
  if (!trimmed) return "";

  const alias = stockAliases.get(trimmed.toLowerCase()) || stockAliases.get(trimmed);
  if (alias) return alias;

  const upper = trimmed.toUpperCase();

  if (/^(SH|SZ|BJ)\d{6}$/.test(upper)) {
    return upper.slice(2);
  }

  if (/^HK\d{5}$/.test(upper)) {
    return upper.slice(2);
  }

  if (/^\d{6}\.(SH|SS|SZ|BJ)$/.test(upper)) {
    return upper.slice(0, 6);
  }

  if (/^\d{5}\.HK$/.test(upper)) {
    return upper.slice(0, 5);
  }

  return upper;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0",
      "Accept": "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(`上游服务返回 ${response.status}`);
  }

  return response.json();
}

function chooseSearchResult(results, query) {
  if (!Array.isArray(results) || results.length === 0) {
    return null;
  }

  const normalized = query.toUpperCase();
  const exact = results.find((item) => item.Code?.toUpperCase() === normalized || item.UnifiedCode?.toUpperCase() === normalized);
  if (exact) return exact;

  const exactName = results.find((item) => item.Name === query);
  if (exactName) return exactName;

  const preferred = results.find((item) => ["AStock", "UsStock", "HKStock", "NEEQ"].includes(item.Classify));
  return preferred || results[0];
}

async function resolveQuote(input) {
  const query = normalizeQuery(input);
  const url = new URL("https://searchapi.eastmoney.com/api/suggest/get");
  url.searchParams.set("input", query);
  url.searchParams.set("type", "14");
  url.searchParams.set("token", eastmoneyToken);
  url.searchParams.set("count", "10");

  const payload = await fetchJson(url);
  const result = chooseSearchResult(payload?.QuotationCodeTable?.Data, query);

  if (!result?.QuoteID) {
    throw new Error("未找到该股票，请检查名称或代码格式。A 股可输入 600519、600519.SH、SH600519。");
  }

  return {
    name: result.Name,
    code: result.Code,
    unifiedCode: result.UnifiedCode || result.Code,
    market: result.SecurityTypeName || result.Classify,
    quoteId: result.QuoteID,
    marketCode: Number(String(result.QuoteID).split(".")[0])
  };
}

function parseTrendLine(line) {
  const [timeText, changeText, priceText, highText, lowText, volumeText, amountText, avgText] = line.split(",");
  return {
    time: timeText.slice(11, 16),
    date: timeText.slice(0, 10),
    price: Number(priceText),
    average: Number(avgText),
    high: Number(highText),
    low: Number(lowText),
    change: Number(changeText),
    volume: Number(volumeText || 0),
    amount: Number(amountText || 0)
  };
}

function parseKlineLine(line) {
  const [date, open, close, high, low, volume, amount] = line.split(",");
  return {
    date,
    open: Number(open),
    close: Number(close),
    high: Number(high),
    low: Number(low),
    volume: Number(volume || 0),
    amount: Number(amount || 0)
  };
}

function parseTradeDetailLine(line) {
  const [time, price, quantity, hands, sideCode] = line.split(",");
  const side = sideCode === "2" ? "买入" : sideCode === "1" ? "卖出" : "中性";
  return {
    time,
    price: Number(price),
    quantity: Number(quantity || 0),
    hands: Number(hands || 0),
    side
  };
}

function shiftDate(dateText, days) {
  const date = new Date(`${dateText}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function summarizeIntraday(points, quote, rawSymbol, targetDate) {
  const first = points[0];
  const last = points[points.length - 1];
  const prices = points.map((item) => item.price);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const preClose = quote.preClose ?? first.price;
  const change = last.price - preClose;
  const changePercent = preClose === 0 ? 0 : (change / preClose) * 100;
  const totalVolume = points.reduce((sum, item) => sum + item.volume, 0);
  const totalAmount = points.reduce((sum, item) => sum + item.amount, 0);

  return {
    symbol: quote.code,
    name: quote.name,
    input: rawSymbol,
    provider: "Eastmoney",
    market: quote.market,
    marketCode: quote.marketCode,
    date: targetDate,
    summary: {
      preClose,
      openPrice: first.price,
      lastPrice: last.price,
      change,
      changePercent,
      minPrice,
      maxPrice,
      pointsCount: points.length,
      totalVolume,
      totalAmount
    },
    points
  };
}

function summarizeKline(points, quote, rawSymbol, startDate, endDate, requestedRange) {
  const first = points[0];
  const last = points[points.length - 1];
  const highs = points.map((item) => item.high);
  const lows = points.map((item) => item.low);
  const change = last.close - first.open;
  const changePercent = first.open === 0 ? 0 : (change / first.open) * 100;
  const totalVolume = points.reduce((sum, item) => sum + item.volume, 0);

  return {
    symbol: quote.code,
    name: quote.name,
    input: rawSymbol,
    provider: "Eastmoney",
    market: quote.market,
    marketCode: quote.marketCode,
    view: "kline",
    range: {
      requested: requestedRange,
      startDate,
      endDate
    },
    summary: {
      openPrice: first.open,
      lastPrice: last.close,
      change,
      changePercent,
      minPrice: Math.min(...lows),
      maxPrice: Math.max(...highs),
      pointsCount: points.length,
      totalVolume
    },
    points
  };
}

async function fetchIntradaySeries(input, targetDate) {
  const quote = await resolveQuote(input);
  const url = new URL("https://push2his.eastmoney.com/api/qt/stock/trends2/get");
  url.searchParams.set("secid", quote.quoteId);
  url.searchParams.set("fields1", "f1,f2,f3,f4,f5,f6,f7,f8");
  url.searchParams.set("fields2", "f51,f52,f53,f54,f55,f56,f57,f58");
  url.searchParams.set("iscr", "0");
  url.searchParams.set("ndays", "5");

  const payload = await fetchJson(url);
  const trends = payload?.data?.trends || [];
  if (!trends.length) {
    throw new Error("当前股票没有返回分时数据。");
  }

  const points = trends.map(parseTrendLine).filter((item) => item.date === targetDate && Number.isFinite(item.price));
  const availableDates = [...new Set(trends.map((item) => item.slice(0, 10)))];

  if (!points.length) {
    throw new Error(`该日期暂无分时数据。当前数据源通常只提供最近 5 个交易日。可用日期：${availableDates.join("、")}`);
  }

  quote.preClose = Number(payload?.data?.preClose || payload?.data?.prePrice || points[0]?.price || 0);

  const [snapshot, trades] = await Promise.all([
    fetchSnapshot(quote).catch(() => null),
    fetchTradeDetails(quote).catch(() => [])
  ]);

  return {
    ...summarizeIntraday(points, quote, input, targetDate),
    orderBook: snapshot,
    trades
  };
}

async function fetchKlineSeries(input, options) {
  const { range = "10", startDate, endDate } = options;
  const quote = await resolveQuote(input);
  const effectiveEndDate = endDate || new Date().toISOString().slice(0, 10);
  const effectiveStartDate =
    range === "custom"
      ? startDate
      : shiftDate(effectiveEndDate, -(Number(range) + 20));

  if (!effectiveStartDate || !effectiveEndDate) {
    throw new Error("K 线自定义区间需要开始日期和结束日期。");
  }

  const url = new URL("https://push2his.eastmoney.com/api/qt/stock/kline/get");
  url.searchParams.set("secid", quote.quoteId);
  url.searchParams.set("fields1", "f1,f2,f3,f4,f5,f6");
  url.searchParams.set("fields2", "f51,f52,f53,f54,f55,f56,f57,f58");
  url.searchParams.set("klt", "101");
  url.searchParams.set("fqt", "1");
  url.searchParams.set("beg", effectiveStartDate.replaceAll("-", ""));
  url.searchParams.set("end", effectiveEndDate.replaceAll("-", ""));

  const payload = await fetchJson(url);
  const rows = payload?.data?.klines || [];
  if (!rows.length) {
    throw new Error("当前股票没有返回 K 线数据。");
  }

  let points = rows.map(parseKlineLine).filter((item) => item.date >= effectiveStartDate && item.date <= effectiveEndDate);
  if (range !== "custom") {
    points = points.slice(-Number(range));
  }

  if (!points.length) {
    throw new Error("指定区间内没有 K 线数据。");
  }

  return summarizeKline(points, quote, input, points[0].date, points[points.length - 1].date, range);
}

async function fetchSnapshot(quote) {
  const url = new URL("https://push2.eastmoney.com/api/qt/stock/get");
  url.searchParams.set(
    "fields",
    "f43,f44,f45,f46,f47,f48,f60,f31,f32,f33,f34,f35,f36,f37,f38,f39,f40,f11,f12,f13,f14,f15,f16,f17,f18,f19,f20"
  );
  url.searchParams.set("secid", quote.quoteId);
  const payload = await fetchJson(url);
  const data = payload?.data;
  if (!data) return null;

  const factor = data.f43 && Math.abs(data.f43) > 1000 ? 100 : 1;
  const normalizePrice = (value) => (typeof value === "number" ? value / factor : null);

  return {
    preClose: normalizePrice(data.f60),
    latestPrice: normalizePrice(data.f43),
    high: normalizePrice(data.f44),
    low: normalizePrice(data.f45),
    open: normalizePrice(data.f46),
    sell: [
      { level: "卖五", price: normalizePrice(data.f31), volume: Number(data.f32 || 0) },
      { level: "卖四", price: normalizePrice(data.f33), volume: Number(data.f34 || 0) },
      { level: "卖三", price: normalizePrice(data.f35), volume: Number(data.f36 || 0) },
      { level: "卖二", price: normalizePrice(data.f37), volume: Number(data.f38 || 0) },
      { level: "卖一", price: normalizePrice(data.f39), volume: Number(data.f40 || 0) }
    ],
    buy: [
      { level: "买一", price: normalizePrice(data.f19), volume: Number(data.f20 || 0) },
      { level: "买二", price: normalizePrice(data.f17), volume: Number(data.f18 || 0) },
      { level: "买三", price: normalizePrice(data.f15), volume: Number(data.f16 || 0) },
      { level: "买四", price: normalizePrice(data.f13), volume: Number(data.f14 || 0) },
      { level: "买五", price: normalizePrice(data.f11), volume: Number(data.f12 || 0) }
    ]
  };
}

async function fetchTradeDetails(quote) {
  const url = new URL("https://push2.eastmoney.com/api/qt/stock/details/get");
  url.searchParams.set("secid", quote.quoteId);
  url.searchParams.set("pos", "-200");
  url.searchParams.set("fields1", "f1,f2,f3,f4");
  url.searchParams.set("fields2", "f51,f52,f53,f54,f55");
  const payload = await fetchJson(url);
  const details = payload?.data?.details || [];
  return details.map(parseTradeDetailLine).reverse();
}

async function handleStockApi(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const rawSymbol = url.searchParams.get("symbol") || "";
  const view = url.searchParams.get("view") || "intraday";
  const date = url.searchParams.get("date") || url.searchParams.get("startDate") || "";
  const range = url.searchParams.get("range") || "10";
  const customStartDate = url.searchParams.get("customStartDate") || "";
  const customEndDate = url.searchParams.get("customEndDate") || "";

  if (!rawSymbol) {
    sendJson(res, 400, { error: "请填写股票名称或代码。" });
    return;
  }

  if (view === "intraday" && !date) {
    sendJson(res, 400, { error: "请填写交易日期。" });
    return;
  }

  if (view === "intraday" && Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) {
    sendJson(res, 400, { error: "日期格式无效，请重新选择。" });
    return;
  }

  if (
    view === "kline" &&
    range === "custom" &&
    (!customStartDate || !customEndDate || Number.isNaN(new Date(`${customStartDate}T00:00:00Z`).getTime()) || Number.isNaN(new Date(`${customEndDate}T00:00:00Z`).getTime()))
  ) {
    sendJson(res, 400, { error: "请填写有效的 K 线自定义开始和结束日期。" });
    return;
  }

  try {
    const result =
      view === "kline"
        ? await fetchKlineSeries(rawSymbol, {
            range,
            startDate: customStartDate,
            endDate: customEndDate || date
          })
        : await fetchIntradaySeries(rawSymbol, date);
    sendJson(res, 200, result);
  } catch (error) {
    sendJson(res, 502, {
      error: `获取股票数据失败：${error.message}`
    });
  }
}

async function transcodeWebmToMp4(inputBuffer) {
  if (!ffmpegPath) {
    throw new Error("当前环境不可用 ffmpeg，无法转出 mp4。");
  }

  const workDir = await mkdtemp(join(tmpdir(), "stock-video-"));
  const inputPath = join(workDir, "input.webm");
  const outputPath = join(workDir, "output.mp4");

  try {
    await writeFile(inputPath, inputBuffer);
    await new Promise((resolve, reject) => {
      const process = spawn(ffmpegPath, [
        "-y",
        "-i",
        inputPath,
        "-movflags",
        "+faststart",
        "-pix_fmt",
        "yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-an",
        outputPath
      ]);

      let stderr = "";
      process.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });

      process.on("close", (code) => {
        if (code === 0) {
          resolve();
          return;
        }
        reject(new Error(stderr || `ffmpeg failed with code ${code}`));
      });
      process.on("error", reject);
    });

    return await readFile(outputPath);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

async function handleExportMp4(req, res) {
  try {
    const body = await collectRequestBody(req);
    if (!body.length) {
      sendJson(res, 400, { error: "缺少待转码的视频数据。" });
      return;
    }

    const mp4Buffer = await transcodeWebmToMp4(body);
    res.writeHead(200, {
      "Content-Type": "video/mp4",
      "Content-Length": mp4Buffer.length,
      "Cache-Control": "no-store"
    });
    res.end(mp4Buffer);
  } catch (error) {
    sendJson(res, 500, { error: `MP4 转码失败：${error.message}` });
  }
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const requestedPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = normalize(requestedPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(publicDir, safePath);

  try {
    const file = await readFile(filePath);
    const contentType = contentTypes[extname(filePath)] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    res.end(file);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

const server = createServer(async (req, res) => {
  if (!req.url) {
    sendJson(res, 400, { error: "Bad request" });
    return;
  }

  if (req.method === "GET" && req.url.startsWith("/api/stock")) {
    await handleStockApi(req, res);
    return;
  }

  if (req.method === "POST" && req.url.startsWith("/api/export-mp4")) {
    await handleExportMp4(req, res);
    return;
  }

  await serveStatic(req, res);
});

server.listen(port, () => {
  console.log(`Stock trend site is running at http://localhost:${port}`);
});
