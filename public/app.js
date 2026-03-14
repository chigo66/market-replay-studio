import { compactFormatter, formatter, formatSigned } from "./js/formatters.js";
import { getMarketPalette, getSignedColor } from "./js/market.js";
import { renderOrderBook, renderTrades, updateRealtimeBoard } from "./js/playback.js";

const form = document.getElementById("stock-form");
const symbolInput = document.getElementById("symbol");
const startDateInput = document.getElementById("startDate");
const customStartDateInput = document.getElementById("customStartDate");
const customEndDateInput = document.getElementById("customEndDate");
const klineRangeSelect = document.getElementById("klineRange");
const videoDurationSelect = document.getElementById("videoDuration");
const submitButton = document.getElementById("submitButton");
const exportButton = document.getElementById("exportVideoButton");
const statusBox = document.getElementById("status");
const dashboard = document.getElementById("dashboard");
const metricSymbol = document.getElementById("metricSymbol");
const metricClose = document.getElementById("metricClose");
const metricChange = document.getElementById("metricChange");
const metricDays = document.getElementById("metricDays");
const metricDaysCard = document.getElementById("metricDaysCard");
const metricCloseLabel = document.getElementById("metricCloseLabel");
const metricChangeLabel = document.getElementById("metricChangeLabel");
const metricDaysLabel = document.getElementById("metricDaysLabel");
const chartTitle = document.getElementById("chartTitle");
const chartRange = document.getElementById("chartRange");
const sideLastPrice = document.getElementById("sideLastPrice");
const sideChangePercent = document.getElementById("sideChangePercent");
const sideLowPrice = document.getElementById("sideLowPrice");
const sideHighPrice = document.getElementById("sideHighPrice");
const sideVolumeLabel = document.getElementById("sideVolumeLabel");
const sideVolume = document.getElementById("sideVolume");
const orderBookRows = document.getElementById("orderBookRows");
const tradeRows = document.getElementById("tradeRows");
const boardBook = document.getElementById("boardBook");
const boardTrades = document.getElementById("boardTrades");
const sideTabButtons = [...document.querySelectorAll("[data-side-tab]")];
const refreshDataButton = document.getElementById("refreshDataButton");
const fullListWrap = document.getElementById("fullListWrap");
const pullToRefreshHint = document.getElementById("pullToRefreshHint");
const tableTitle = document.getElementById("tableTitle");
const tableHeadRow = document.getElementById("tableHeadRow");
const tableBody = document.getElementById("tableBody");
const canvas = document.getElementById("chartCanvas");
const tooltip = document.getElementById("chartTooltip");
const ctx = canvas.getContext("2d");
const klineControls = document.getElementById("klineControls");
const customRangeFields = document.getElementById("customRangeFields");
const legendLabel = document.getElementById("legendLabel");
const viewButtons = [...document.querySelectorAll("[data-view]")];
const legendDot = document.querySelector(".legend-dot");

let currentView = "intraday";
let activePoints = [];
let renderedChart = null;
let currentMeta = null;
let activeAnimationFrame = 0;
let isExporting = false;
let activeSideTab = "book";
let pullStartY = 0;
let pullTriggered = false;

function setDefaultDate() {
  const date = new Date();
  const text = date.toISOString().slice(0, 10);
  startDateInput.value = text;
  customEndDateInput.value = text;
  const start = new Date(date);
  start.setDate(start.getDate() - 10);
  customStartDateInput.value = start.toISOString().slice(0, 10);
}

function updateStatus(message, isError = false) {
  statusBox.textContent = message;
  statusBox.classList.toggle("is-error", isError);
}

function updateViewControls() {
  viewButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.view === currentView);
  });
  klineControls.classList.toggle("hidden", currentView !== "kline");
}

function updateCustomRangeVisibility() {
  customRangeFields.classList.toggle("hidden", klineRangeSelect.value !== "custom");
}

function buildRequestParams() {
  const params = new URLSearchParams({
    symbol: symbolInput.value.trim(),
    view: currentView
  });

  if (currentView === "intraday") {
    params.set("date", startDateInput.value);
  } else {
    params.set("range", klineRangeSelect.value);
    if (klineRangeSelect.value === "custom") {
      params.set("customStartDate", customStartDateInput.value);
      params.set("customEndDate", customEndDateInput.value);
    } else {
      params.set("date", startDateInput.value);
    }
  }

  return params;
}

function populateTable(data) {
  if (currentView === "intraday") {
    tableTitle.textContent = "全部分钟点";
    tableHeadRow.innerHTML = "<th>时间</th><th>价格</th><th>均价</th><th>最高</th><th>最低</th><th>成交量</th>";
    tableBody.innerHTML = data
      .map(
        (point) => `
          <tr>
            <td>${point.time}</td>
            <td>${formatter.format(point.price)}</td>
            <td>${formatter.format(point.average)}</td>
            <td>${formatter.format(point.high)}</td>
            <td>${formatter.format(point.low)}</td>
            <td>${compactFormatter.format(point.volume)}</td>
          </tr>
        `
      )
      .join("");
    return;
  }

  tableTitle.textContent = "全部 K 线";
  tableHeadRow.innerHTML = "<th>日期</th><th>开盘</th><th>收盘</th><th>最高</th><th>最低</th><th>成交量</th>";
  tableBody.innerHTML = data
    .slice()
    .reverse()
    .map(
      (point) => `
        <tr>
          <td>${point.date}</td>
          <td>${formatter.format(point.open)}</td>
          <td>${formatter.format(point.close)}</td>
          <td>${formatter.format(point.high)}</td>
          <td>${formatter.format(point.low)}</td>
          <td>${compactFormatter.format(point.volume)}</td>
        </tr>
      `
    )
    .join("");
}

function getIntradayGeometry(points) {
  const padding = { top: 38, right: 70, bottom: 42, left: 68 };
  const gap = 18;
  const pricePaneHeight = 340;
  const volumePaneHeight = 110;
  const prices = [...points.map((item) => item.price), ...points.map((item) => item.average)];
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const range = Math.max(max - min, 0.01);
  const plotWidth = canvas.width - padding.left - padding.right;
  const volumeMax = Math.max(...points.map((item) => item.volume), 1);
  const priceBottom = padding.top + pricePaneHeight;
  const volumeTop = priceBottom + gap;
  const volumeBottom = volumeTop + volumePaneHeight;
  const mapped = points.map((point, index) => ({
    ...point,
    x: padding.left + (index / Math.max(points.length - 1, 1)) * plotWidth,
    y: padding.top + ((max - point.price) / range) * pricePaneHeight,
    avgY: padding.top + ((max - point.average) / range) * pricePaneHeight,
    volumeY: volumeBottom - (point.volume / volumeMax) * volumePaneHeight,
    volumeBaseY: volumeBottom
  }));

  return {
    type: "intraday",
    padding,
    min,
    max,
    plotWidth,
    pricePaneHeight,
    volumePaneHeight,
    volumeMax,
    priceBottom,
    volumeTop,
    volumeBottom,
    mapped
  };
}

function getKlineGeometry(points) {
  const padding = { top: 36, right: 26, bottom: 52, left: 68 };
  const min = Math.min(...points.map((item) => item.low));
  const max = Math.max(...points.map((item) => item.high));
  const range = Math.max(max - min, 0.01);
  const plotWidth = canvas.width - padding.left - padding.right;
  const plotHeight = canvas.height - padding.top - padding.bottom;
  const candleWidth = Math.max(6, Math.min(22, plotWidth / Math.max(points.length, 1) * 0.65));
  const mapped = points.map((point, index) => {
    const x = padding.left + ((index + 0.5) / Math.max(points.length, 1)) * plotWidth;
    const openY = padding.top + ((max - point.open) / range) * plotHeight;
    const closeY = padding.top + ((max - point.close) / range) * plotHeight;
    const highY = padding.top + ((max - point.high) / range) * plotHeight;
    const lowY = padding.top + ((max - point.low) / range) * plotHeight;
    return { ...point, x, openY, closeY, highY, lowY };
  });

  return { type: "kline", padding, min, max, plotWidth, plotHeight, candleWidth, mapped };
}

function drawAxes(geometry) {
  const { padding, min, max } = geometry;
  const yTicks = 5;
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  ctx.font = '12px "SF Pro Display", "PingFang SC", sans-serif';
  ctx.fillStyle = "rgba(92,111,135,0.95)";

  if (geometry.type === "intraday") {
    const preClose = currentMeta?.summary?.preClose || (min + max) / 2;
    for (let index = 0; index < yTicks; index += 1) {
      const ratio = index / (yTicks - 1);
      const y = padding.top + ratio * geometry.pricePaneHeight;
      const value = max - (max - min) * ratio;
      const percent = preClose === 0 ? 0 : ((value - preClose) / preClose) * 100;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(canvas.width - padding.right, y);
      ctx.strokeStyle = "rgba(95, 120, 150, 0.18)";
      ctx.stroke();
      ctx.fillStyle = getSignedColor(value - preClose, currentMeta);
      ctx.fillText(formatter.format(value), 12, y + 4);
      ctx.fillText(`${percent >= 0 ? "+" : ""}${percent.toFixed(2)}%`, canvas.width - padding.right + 8, y + 4);
    }

    ctx.fillStyle = "rgba(60,71,84,0.95)";
    ctx.fillText("0", canvas.width - padding.right + 8, geometry.volumeBottom + 4);
    ctx.fillText(compactFormatter.format(geometry.volumeMax), canvas.width - padding.right + 8, geometry.volumeTop + 4);
    ctx.beginPath();
    ctx.moveTo(padding.left, geometry.volumeTop);
    ctx.lineTo(canvas.width - padding.right, geometry.volumeTop);
    ctx.strokeStyle = "rgba(95, 120, 150, 0.18)";
    ctx.stroke();
  } else {
    for (let index = 0; index < yTicks; index += 1) {
      const ratio = index / (yTicks - 1);
      const y = padding.top + ratio * geometry.plotHeight;
      const value = max - (max - min) * ratio;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(canvas.width - padding.right, y);
      ctx.stroke();
      ctx.fillStyle = "rgba(92,111,135,0.95)";
      ctx.fillText(formatter.format(value), 10, y + 4);
    }
  }

  const labelIndexes =
    geometry.type === "intraday"
      ? [0, Math.floor((geometry.mapped.length - 1) / 2), geometry.mapped.length - 1]
      : [0, Math.floor((geometry.mapped.length - 1) / 2), geometry.mapped.length - 1];

  labelIndexes
    .filter((value, index, array) => value >= 0 && array.indexOf(value) === index)
    .forEach((pointIndex) => {
      const point = geometry.mapped[pointIndex];
      const text = geometry.type === "intraday" ? point.time : point.date.slice(5);
      ctx.fillText(text, Math.min(point.x, canvas.width - padding.right - 40), canvas.height - 16);
    });
}

function drawIntradayFrame(geometry, pointCount, highlightPoint = null) {
  const { mapped, padding } = geometry;
  const visible = mapped.slice(0, Math.max(1, pointCount));
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawAxes(geometry);

  const gradient = ctx.createLinearGradient(0, padding.top, 0, geometry.priceBottom);
  gradient.addColorStop(0, "rgba(153, 201, 248, 0.22)");
  gradient.addColorStop(1, "rgba(153, 201, 248, 0.04)");

  ctx.beginPath();
  ctx.moveTo(visible[0].x, geometry.priceBottom);
  visible.forEach((point) => ctx.lineTo(point.x, point.y));
  ctx.lineTo(visible[visible.length - 1].x, geometry.priceBottom);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.beginPath();
  visible.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#8ec4f7";
  ctx.stroke();

  ctx.beginPath();
  visible.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.avgY);
    else ctx.lineTo(point.x, point.avgY);
  });
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#f0b24d";
  ctx.stroke();

  visible.forEach((point, index) => {
    const prev = visible[Math.max(index - 1, 0)];
    const palette = getMarketPalette(currentMeta);
    const color = point.price >= prev.price ? palette.rise : palette.fall;
    ctx.fillStyle = color;
    ctx.fillRect(point.x - 1.5, point.volumeY, 3, point.volumeBaseY - point.volumeY);
  });

  const lastVisible = highlightPoint || visible[visible.length - 1];
  ctx.beginPath();
  ctx.arc(lastVisible.x, lastVisible.y, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#8ec4f7";
  ctx.fill();

  if (highlightPoint) {
    ctx.beginPath();
    ctx.setLineDash([6, 6]);
    ctx.moveTo(highlightPoint.x, padding.top);
    ctx.lineTo(highlightPoint.x, geometry.volumeBottom);
    ctx.strokeStyle = "rgba(95, 120, 150, 0.5)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawKlineFrame(geometry, pointCount, highlightPoint = null) {
  const { mapped, candleWidth } = geometry;
  const visible = mapped.slice(0, Math.max(1, pointCount));
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawAxes(geometry);

  visible.forEach((point) => {
    const rising = point.close >= point.open;
    const palette = getMarketPalette(currentMeta);
    const color = rising ? palette.rise : palette.fall;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(point.x, point.highY);
    ctx.lineTo(point.x, point.lowY);
    ctx.stroke();

    const top = Math.min(point.openY, point.closeY);
    const height = Math.max(3, Math.abs(point.closeY - point.openY));
    ctx.fillRect(point.x - candleWidth / 2, top, candleWidth, height);
  });

  if (highlightPoint) {
    ctx.beginPath();
    ctx.setLineDash([6, 6]);
    ctx.moveTo(highlightPoint.x, geometry.padding.top);
    ctx.lineTo(highlightPoint.x, canvas.height - geometry.padding.bottom);
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawCurrentFrame(pointCount, highlightPoint = null) {
  if (!renderedChart) return;
  if (renderedChart.type === "intraday") {
    drawIntradayFrame(renderedChart, pointCount, highlightPoint);
    return;
  }
  drawKlineFrame(renderedChart, pointCount, highlightPoint);
}

function animateChart(duration = 900) {
  if (!activePoints.length) return Promise.resolve();
  cancelAnimationFrame(activeAnimationFrame);
  renderedChart = currentView === "intraday" ? getIntradayGeometry(activePoints) : getKlineGeometry(activePoints);

  return new Promise((resolve) => {
    const startedAt = performance.now();
    function render(now) {
      const progress = Math.min((now - startedAt) / duration, 1);
      const visibleCount = Math.max(2, Math.ceil(renderedChart.mapped.length * progress));
      drawCurrentFrame(visibleCount);
      syncPlaybackState(renderedChart.mapped[Math.min(visibleCount - 1, renderedChart.mapped.length - 1)] || null);
      if (progress < 1) {
        activeAnimationFrame = requestAnimationFrame(render);
      } else {
        resolve();
      }
    }
    activeAnimationFrame = requestAnimationFrame(render);
  });
}

function syncPlaybackState(point = null) {
  if (!currentMeta) return;
  if (currentView === "intraday") {
    updateRealtimeBoard(
      { sideLastPrice, sideChangePercent, sideLowPrice, sideHighPrice, sideVolume },
      currentMeta,
      point
    );
    renderOrderBook(orderBookRows, currentMeta, point?.price);
    renderTrades(tradeRows, currentMeta, point?.time || null);
    return;
  }

  updateRealtimeBoard(
    { sideLastPrice, sideChangePercent, sideLowPrice, sideHighPrice, sideVolume },
    currentMeta
  );
}

function updateSummary(meta) {
  metricSymbol.textContent = `${meta.name} (${meta.symbol})`;
  metricClose.textContent = formatter.format(meta.summary.lastPrice);
  metricChange.textContent = `${formatSigned(meta.summary.change)} (${formatSigned(meta.summary.changePercent)}%)`;
  metricChange.className = "";
  metricChange.style.color = getSignedColor(meta.summary.change, meta);
  updateRealtimeBoard(
    { sideLastPrice, sideChangePercent, sideLowPrice, sideHighPrice, sideVolume },
    meta
  );

  if (currentView === "intraday") {
    metricDaysCard.classList.add("hidden");
    sideVolumeLabel.textContent = "当前点成交量";
    metricCloseLabel.textContent = "最新价格";
    metricChangeLabel.textContent = "日内涨跌";
    chartTitle.textContent = `${meta.name} 当天分时走势图`;
    chartRange.textContent = `${meta.date} · ${meta.market} · 数据源 ${meta.provider}`;
    tableTitle.textContent = "全部分钟点";
    legendLabel.textContent = "价格线 / 均价线 / 成交量";
    legendDot.classList.remove("candle");
    return;
  }

  metricDaysCard.classList.remove("hidden");
  metricCloseLabel.textContent = "最新收盘";
  metricChangeLabel.textContent = "区间涨跌";
  metricDaysLabel.textContent = "K 线数量";
  sideVolumeLabel.textContent = "区间成交量";
  metricDays.textContent = `${meta.summary.pointsCount} 天`;
  chartTitle.textContent = `${meta.name} K 线图`;
  chartRange.textContent = `${meta.range.startDate} 到 ${meta.range.endDate} · ${meta.market} · 数据源 ${meta.provider}`;
  tableTitle.textContent = "全部 K 线";
  legendLabel.textContent = "蜡烛图";
  legendDot.classList.add("candle");
}

function updateSideTab() {
  sideTabButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.sideTab === activeSideTab);
  });
  boardBook.classList.toggle("hidden", activeSideTab !== "book");
  boardTrades.classList.toggle("hidden", activeSideTab !== "trades");
}

function updateDashboard(data) {
  currentMeta = data;
  activePoints = data.points;
  updateSummary(data);
  populateTable(data.points);
  renderOrderBook(orderBookRows, currentMeta);
  renderTrades(tradeRows, currentMeta);
  updateSideTab();
  dashboard.classList.remove("hidden");
  exportButton.disabled = false;
  animateChart();
}

async function loadChart() {
  submitButton.disabled = true;
  exportButton.disabled = true;
  updateStatus(currentView === "intraday" ? "正在加载当天分时走势图，请稍候..." : "正在加载 K 线图，请稍候...");

  try {
    const response = await fetch(`/api/stock?${buildRequestParams().toString()}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "生成失败");
    updateDashboard(data);
    updateStatus(
      currentView === "intraday"
        ? `已生成 ${data.name} ${data.date} 的分时走势图。`
        : `已生成 ${data.name} 的 K 线图，共 ${data.summary.pointsCount} 根 K 线。`
    );
  } catch (error) {
    dashboard.classList.add("hidden");
    updateStatus(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
}

function findNearestPoint(offsetX) {
  if (!renderedChart) return null;
  let nearest = renderedChart.mapped[0];
  let minDistance = Math.abs(offsetX - nearest.x);
  for (const point of renderedChart.mapped) {
    const distance = Math.abs(offsetX - point.x);
    if (distance < minDistance) {
      minDistance = distance;
      nearest = point;
    }
  }
  return nearest;
}

function getSupportedVideoMimeType() {
  const candidates = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return candidates.find((item) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(item)) || "";
}

async function exportVideo() {
  if (!activePoints.length || isExporting) return;
  if (typeof MediaRecorder === "undefined") {
    updateStatus("当前浏览器不支持视频导出，请换用 Chrome 或 Edge。", true);
    return;
  }
  const mimeType = getSupportedVideoMimeType();
  if (!mimeType) {
    updateStatus("当前浏览器不支持 WebM 视频导出，请换用最新版 Chrome 或 Edge。", true);
    return;
  }

  const seconds = Number(videoDurationSelect.value);
  isExporting = true;
  exportButton.disabled = true;
  updateStatus(`正在导出 ${seconds} 秒 MP4 视频，请保持页面开启...`);

  try {
    const stream = canvas.captureStream(30);
    const chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };

    const finished = new Promise((resolve) => {
      recorder.onstop = resolve;
    });

    recorder.start();
    await animateChart(seconds * 1000);
    recorder.stop();
    await finished;

    const webmBlob = new Blob(chunks, { type: mimeType });
    const mp4Response = await fetch("/api/export-mp4", {
      method: "POST",
      headers: {
        "Content-Type": "video/webm"
      },
      body: webmBlob
    });

    if (!mp4Response.ok) {
      const error = await mp4Response.json().catch(() => ({ error: "MP4 转码失败" }));
      throw new Error(error.error || "MP4 转码失败");
    }

    const blob = await mp4Response.blob();
    const safeName = `${currentMeta.name || currentMeta.symbol}-${currentView}-${seconds}s.mp4`.replaceAll("/", "-");
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = safeName;
    link.click();
    URL.revokeObjectURL(url);

    updateStatus(`${seconds} 秒 MP4 视频已导出：${safeName}`);
    animateChart();
  } catch (error) {
    updateStatus(error.message || "MP4 导出失败", true);
  } finally {
    isExporting = false;
    exportButton.disabled = false;
  }
}

canvas.addEventListener("mousemove", (event) => {
  if (!activePoints.length || !renderedChart || isExporting) return;
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const x = (event.clientX - rect.left) * scaleX;
  const point = findNearestPoint(x);
  if (!point) return;

  tooltip.classList.remove("hidden");
  tooltip.style.left = `${(point.x / canvas.width) * 100}%`;
  tooltip.style.top = `${((currentView === "intraday" ? point.y : point.highY) / canvas.height) * 100}%`;
  if (currentView === "intraday") {
    syncPlaybackState(point);
    tooltip.innerHTML = `
        <strong>${point.time}</strong>
        <span>价格：${formatter.format(point.price)}</span>
        <span>均价：${formatter.format(point.average)}</span>
        <span>最高/最低：${formatter.format(point.high)} / ${formatter.format(point.low)}</span>
        <span>成交量：${compactFormatter.format(point.volume)}</span>
      `;
  } else {
    tooltip.innerHTML = `
        <strong>${point.date}</strong>
        <span>开/收：${formatter.format(point.open)} / ${formatter.format(point.close)}</span>
        <span>高/低：${formatter.format(point.high)} / ${formatter.format(point.low)}</span>
        <span>成交量：${compactFormatter.format(point.volume)}</span>
      `;
  }

  drawCurrentFrame(renderedChart.mapped.length, point);
});

canvas.addEventListener("mouseleave", () => {
  tooltip.classList.add("hidden");
  if (activePoints.length && !isExporting) {
    drawCurrentFrame(renderedChart.mapped.length);
    syncPlaybackState(renderedChart.mapped[renderedChart.mapped.length - 1] || null);
  }
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  loadChart();
});

exportButton.addEventListener("click", () => {
  exportVideo();
});

viewButtons.forEach((button) => {
  button.addEventListener("click", () => {
    currentView = button.dataset.view;
    updateViewControls();
  });
});

klineRangeSelect.addEventListener("change", updateCustomRangeVisibility);

document.querySelectorAll(".preset").forEach((button) => {
  button.addEventListener("click", () => {
    symbolInput.value = button.dataset.symbol;
    loadChart();
  });
});

sideTabButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeSideTab = button.dataset.sideTab;
    updateSideTab();
  });
});

refreshDataButton.addEventListener("click", () => {
  loadChart();
});

fullListWrap.addEventListener(
  "touchstart",
  (event) => {
    if (fullListWrap.scrollTop === 0) {
      pullStartY = event.touches[0].clientY;
      pullTriggered = false;
    }
  },
  { passive: true }
);

fullListWrap.addEventListener(
  "touchmove",
  (event) => {
    if (fullListWrap.scrollTop !== 0) return;
    const delta = event.touches[0].clientY - pullStartY;
    if (delta > 0) {
      pullTriggered = delta > 60;
      pullToRefreshHint.textContent = pullTriggered ? "松开刷新" : "下拉刷新";
    }
  },
  { passive: true }
);

fullListWrap.addEventListener("touchend", () => {
  if (pullTriggered) {
    pullToRefreshHint.textContent = "刷新中...";
    loadChart().finally(() => {
      pullToRefreshHint.textContent = "下拉刷新";
    });
  } else {
    pullToRefreshHint.textContent = "下拉刷新";
  }
  pullTriggered = false;
});

setDefaultDate();
updateViewControls();
updateCustomRangeVisibility();
updateSideTab();
