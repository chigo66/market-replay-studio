import { compactFormatter, formatter, formatSigned } from "./formatters.js";
import { getSignedColor } from "./market.js";

export function renderOrderBook(orderBookRows, currentMeta, priceOverride) {
  const orderBook = currentMeta?.orderBook;
  if (!orderBook) {
    orderBookRows.innerHTML = '<div class="order-book-row"><span>暂无盘口数据</span><span>-</span><span>-</span></div>';
    return;
  }

  const preClose = orderBook.preClose || currentMeta?.summary?.preClose || currentMeta?.summary?.openPrice || 0;
  const rows = [...orderBook.sell, ...orderBook.buy];
  const activePrice = priceOverride ?? currentMeta?.summary?.lastPrice ?? preClose;
  let nearestIndex = 0;
  let nearestGap = Number.POSITIVE_INFINITY;

  rows.forEach((row, index) => {
    const gap = Math.abs((row.price || 0) - activePrice);
    if (gap < nearestGap) {
      nearestGap = gap;
      nearestIndex = index;
    }
  });

  orderBookRows.innerHTML = rows
    .map(
      (row, index) => `
        <div class="order-book-row ${index === nearestIndex ? "active-book-row" : ""}">
          <span>${row.level}</span>
          <span style="color:${getSignedColor((row.price || 0) - preClose, currentMeta)}">${row.price ? formatter.format(row.price) : "-"}</span>
          <span>${row.volume ? compactFormatter.format(row.volume) : "-"}</span>
        </div>
      `
    )
    .join("");
}

export function renderTrades(tradeRows, currentMeta, timeLimit = null) {
  const trades = (currentMeta?.trades || []).filter((trade) => !timeLimit || trade.time <= timeLimit);
  const visibleTrades = trades.slice(-40).reverse();

  if (!visibleTrades.length) {
    tradeRows.innerHTML = '<div class="trade-list-row"><span>暂无</span><span>-</span><span>-</span><span>-</span></div>';
    return;
  }

  tradeRows.innerHTML = visibleTrades
    .map(
      (trade) => `
        <div class="trade-list-row">
          <span>${trade.time}</span>
          <span style="color:${getSignedColor(trade.side === "买入" ? 1 : trade.side === "卖出" ? -1 : 0, currentMeta)}">${formatter.format(trade.price)}</span>
          <span>${compactFormatter.format(trade.quantity)}</span>
          <span style="color:${getSignedColor(trade.side === "买入" ? 1 : trade.side === "卖出" ? -1 : 0, currentMeta)}">${trade.side}</span>
        </div>
      `
    )
    .join("");
}

export function updateRealtimeBoard(elements, currentMeta, point = null) {
  const snapshot = point || null;
  const lastPrice = snapshot?.price ?? currentMeta?.summary?.lastPrice ?? 0;
  const preClose = currentMeta?.summary?.preClose ?? currentMeta?.summary?.openPrice ?? lastPrice;
  const change = lastPrice - preClose;
  const changePercent = preClose === 0 ? 0 : (change / preClose) * 100;
  const pointVolume = snapshot?.volume ?? currentMeta?.summary?.totalVolume ?? 0;

  elements.sideLastPrice.textContent = formatter.format(lastPrice);
  elements.sideChangePercent.textContent = `${formatSigned(changePercent)}%`;
  elements.sideChangePercent.style.color = getSignedColor(change, currentMeta);
  elements.sideLowPrice.textContent = formatter.format(snapshot?.low ?? currentMeta?.summary?.minPrice ?? 0);
  elements.sideHighPrice.textContent = formatter.format(snapshot?.high ?? currentMeta?.summary?.maxPrice ?? 0);
  elements.sideVolume.textContent = compactFormatter.format(pointVolume);
}
