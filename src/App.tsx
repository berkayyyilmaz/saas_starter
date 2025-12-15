import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

// =============================================================================
// TYPE DEFINITIONS
// =============================================================================

/** Selection range representing a rectangular cell selection (inclusive) */
interface SelectionRange {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

/** Supported chart types */
type ChartType = "bar" | "line" | "area";

/** Chart data point structure for Recharts */
interface ChartDataPoint {
  category: string;
  [series: string]: string | number;
}

/** Result of parsing selection for chart */
interface ChartParseResult {
  success: boolean;
  data: ChartDataPoint[];
  seriesNames: string[];
  error?: string;
}

/** Context menu position and visibility */
interface ContextMenuState {
  visible: boolean;
  x: number;
  y: number;
}

/** Modal state for chart display */
interface ModalState {
  visible: boolean;
  chartType: ChartType | null;
  chartData: ChartDataPoint[];
  seriesNames: string[];
  error: string | null;
}

/** Toast notification state */
interface ToastState {
  visible: boolean;
  message: string;
  type: "success" | "error" | "info";
}

// =============================================================================
// CONSTANTS
// =============================================================================

/** Column definitions for the mock data table */
const COLUMNS = [
  "Instrument",
  "Ticker",
  "P&L",
  "Total Value",
  "Qty",
  "Price",
  "Change",
  "Volume",
] as const;

/** Columns that should be treated as numeric (indices 2-7) */
const NUMERIC_COLUMNS = new Set([2, 3, 4, 5, 6, 7]);

/** Instrument types for mock data generation */
const INSTRUMENT_TYPES = [
  "Stock",
  "Bond",
  "ETF",
  "Commodity",
  "Crypto",
  "Fund",
  "Option",
];

/** Ticker symbols for mock data */
const TICKER_SYMBOLS = [
  "AAPL",
  "GOOGL",
  "MSFT",
  "AMZN",
  "META",
  "TSLA",
  "NVDA",
  "JPM",
  "V",
  "JNJ",
  "WMT",
  "PG",
  "UNH",
  "HD",
  "BAC",
  "MA",
  "DIS",
  "ADBE",
  "CRM",
  "NFLX",
  "PYPL",
  "INTC",
  "VZ",
  "T",
  "KO",
  "PEP",
  "MRK",
  "ABT",
  "CVX",
  "XOM",
];

/** Chart type menu options */
const CHART_OPTIONS: { type: ChartType; label: string }[] = [
  { type: "bar", label: "📊 Bar Chart" },
  { type: "line", label: "📈 Line Chart" },
  { type: "area", label: "📉 Area Chart" },
];

/** Color palette for chart series */
const CHART_COLORS = [
  "#8884d8",
  "#82ca9d",
  "#ffc658",
  "#ff7300",
  "#00C49F",
  "#FFBB28",
  "#FF8042",
  "#a4de6c",
  "#d0ed57",
  "#83a6ed",
];

/** Toast display duration in ms */
const TOAST_DURATION = 2500;

// =============================================================================
// MOCK DATA GENERATOR (Single Responsibility: Only generates data)
// =============================================================================

/**
 * Generates a random number within a range
 */
function randomInRange(min: number, max: number): number {
  return Math.round((Math.random() * (max - min) + min) * 100) / 100;
}

/**
 * Generates mock table data with mixed string and numeric columns
 */
function generateMockData(): string[][] {
  const data: string[][] = [];

  // Header row
  data.push([...COLUMNS]);

  // Data rows
  for (let i = 0; i < 30; i++) {
    const instrument =
      INSTRUMENT_TYPES[Math.floor(Math.random() * INSTRUMENT_TYPES.length)];
    const ticker = TICKER_SYMBOLS[i % TICKER_SYMBOLS.length];
    const pnl = randomInRange(-5000, 10000);
    const totalValue = randomInRange(10000, 500000);
    const qty = Math.floor(randomInRange(10, 1000));
    const price = randomInRange(10, 500);
    const change = randomInRange(-15, 20);
    const volume = Math.floor(randomInRange(100000, 5000000));

    data.push([
      instrument,
      ticker,
      pnl.toString(),
      totalValue.toString(),
      qty.toString(),
      price.toString(),
      change.toString(),
      volume.toString(),
    ]);
  }

  return data;
}

// =============================================================================
// SELECTION UTILITIES (Single Responsibility: Selection logic)
// =============================================================================

/**
 * Normalizes selection range to ensure start <= end
 */
function normalizeSelection(selection: SelectionRange): SelectionRange {
  return {
    startRow: Math.min(selection.startRow, selection.endRow),
    endRow: Math.max(selection.startRow, selection.endRow),
    startCol: Math.min(selection.startCol, selection.endCol),
    endCol: Math.max(selection.startCol, selection.endCol),
  };
}

/**
 * Checks if a cell is within the selection range
 */
function isCellSelected(
  row: number,
  col: number,
  selection: SelectionRange | null
): boolean {
  if (!selection) return false;
  const norm = normalizeSelection(selection);
  return (
    row >= norm.startRow &&
    row <= norm.endRow &&
    col >= norm.startCol &&
    col <= norm.endCol
  );
}

/**
 * Checks if a click position is inside the current selection
 */
function isInsideSelection(
  row: number,
  col: number,
  selection: SelectionRange | null
): boolean {
  return isCellSelected(row, col, selection);
}

/**
 * Gets the dimensions of a selection
 */
function getSelectionSize(selection: SelectionRange): {
  rows: number;
  cols: number;
} {
  const norm = normalizeSelection(selection);
  return {
    rows: norm.endRow - norm.startRow + 1,
    cols: norm.endCol - norm.startCol + 1,
  };
}

// =============================================================================
// CLIPBOARD UTILITIES (Single Responsibility: Copy/Paste logic)
// =============================================================================

/**
 * Gets the raw value of a cell from the data array
 */
function getCellValue(
  data: string[][],
  rowIndex: number,
  colIndex: number
): string {
  return data[rowIndex]?.[colIndex] ?? "";
}

/**
 * Sets a cell value, coercing to number if the column is numeric
 */
function setCellValue(
  data: string[][],
  rowIndex: number,
  colIndex: number,
  raw: string
): string[][] {
  // Create a deep copy of the data
  const newData = data.map((row) => [...row]);

  // Check bounds
  if (rowIndex < 0 || rowIndex >= newData.length) return newData;
  if (colIndex < 0 || colIndex >= (newData[0]?.length ?? 0)) return newData;

  // Coerce to number if column is numeric
  if (NUMERIC_COLUMNS.has(colIndex) && rowIndex > 0) {
    const numVal = parseFloat(raw);
    newData[rowIndex][colIndex] = isNaN(numVal) ? raw : numVal.toString();
  } else {
    newData[rowIndex][colIndex] = raw;
  }

  return newData;
}

/**
 * Converts a selection range to TSV (tab-separated values) string
 */
function rangeToTSV(data: string[][], selection: SelectionRange): string {
  const norm = normalizeSelection(selection);
  const rows: string[] = [];

  for (let row = norm.startRow; row <= norm.endRow; row++) {
    const cols: string[] = [];
    for (let col = norm.startCol; col <= norm.endCol; col++) {
      cols.push(getCellValue(data, row, col));
    }
    rows.push(cols.join("\t"));
  }

  return rows.join("\n");
}

/**
 * Parses clipboard text (TSV or CSV) into a 2D string array
 * Auto-detects format by checking for tabs vs commas
 */
function parseGridText(text: string): string[][] {
  if (!text || !text.trim()) return [];

  // Normalize line endings
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");

  // Detect delimiter: if tabs are present, use TSV; otherwise try CSV
  const hasTab = text.includes("\t");
  const delimiter = hasTab ? "\t" : ",";

  const result: string[][] = [];

  for (const line of lines) {
    // Skip completely empty lines at the end
    if (line === "" && result.length > 0) continue;

    // Split by delimiter
    const cells = line.split(delimiter).map((cell) => cell.trim());
    result.push(cells);
  }

  return result;
}

/**
 * Applies a pasted matrix to the data starting at a given position
 * Returns the end position of the pasted area
 */
function applyPaste(
  data: string[][],
  startRow: number,
  startCol: number,
  matrix: string[][]
): {
  newData: string[][];
  endRow: number;
  endCol: number;
  pastedRows: number;
  pastedCols: number;
} {
  let newData = data.map((row) => [...row]);
  const maxRow = newData.length;
  const maxCol = newData[0]?.length ?? 0;

  let actualPastedRows = 0;
  let actualPastedCols = 0;

  for (let i = 0; i < matrix.length; i++) {
    const targetRow = startRow + i;
    if (targetRow >= maxRow) break; // Out of bounds, stop

    let rowPasted = false;
    for (let j = 0; j < matrix[i].length; j++) {
      const targetCol = startCol + j;
      if (targetCol >= maxCol) break; // Out of bounds for this column

      newData = setCellValue(newData, targetRow, targetCol, matrix[i][j]);
      rowPasted = true;
      actualPastedCols = Math.max(actualPastedCols, j + 1);
    }

    if (rowPasted) {
      actualPastedRows = i + 1;
    }
  }

  return {
    newData,
    endRow: Math.min(startRow + actualPastedRows - 1, maxRow - 1),
    endCol: Math.min(startCol + actualPastedCols - 1, maxCol - 1),
    pastedRows: actualPastedRows,
    pastedCols: actualPastedCols,
  };
}

/**
 * Copies text to clipboard with fallback for older browsers
 */
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }

    // Fallback for older browsers
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.left = "-9999px";
    document.body.appendChild(textArea);
    textArea.select();
    const success = document.execCommand("copy");
    document.body.removeChild(textArea);
    return success;
  } catch {
    return false;
  }
}

/**
 * Detects if running on macOS
 */
function isMacOS(): boolean {
  return navigator.platform.toUpperCase().indexOf("MAC") >= 0;
}

/**
 * Gets the appropriate modifier key display text
 */
function getModifierKey(): string {
  return isMacOS() ? "⌘" : "Ctrl";
}

// =============================================================================
// CHART DATA PARSER (Single Responsibility: Data transformation)
// =============================================================================

/**
 * Parses selected cells into chart-compatible data format
 *
 * Selection interpretation:
 * - First row of selection = column headers (series names)
 * - First column of selection = x-axis categories
 * - Remaining cells = numeric values
 */
function parseSelectionForChart(
  data: string[][],
  selection: SelectionRange
): ChartParseResult {
  const norm = normalizeSelection(selection);
  const rowCount = norm.endRow - norm.startRow + 1;
  const colCount = norm.endCol - norm.startCol + 1;

  // Validate minimum selection size (2x2: 1 header + 1 data row, 1 category + 1 value col)
  if (rowCount < 2 || colCount < 2) {
    return {
      success: false,
      data: [],
      seriesNames: [],
      error:
        "Selection too small. Please select at least a 2x2 area (1 header row + 1 data row, 1 category column + 1 value column).",
    };
  }

  // Extract series names from first row (excluding first cell which is category header)
  const seriesNames: string[] = [];
  for (let col = norm.startCol + 1; col <= norm.endCol; col++) {
    const headerValue =
      data[norm.startRow]?.[col] ?? `Series ${col - norm.startCol}`;
    seriesNames.push(headerValue);
  }

  // Build chart data
  const chartData: ChartDataPoint[] = [];
  let hasNumericData = false;

  for (let row = norm.startRow + 1; row <= norm.endRow; row++) {
    const category = data[row]?.[norm.startCol] ?? `Row ${row}`;
    const point: ChartDataPoint = { category };

    for (let col = norm.startCol + 1; col <= norm.endCol; col++) {
      const seriesIndex = col - norm.startCol - 1;
      const seriesName = seriesNames[seriesIndex];
      const cellValue = data[row]?.[col] ?? "";
      const numValue = parseFloat(cellValue);

      // Use 0 for non-numeric values
      point[seriesName] = isNaN(numValue) ? 0 : numValue;
      if (!isNaN(numValue)) hasNumericData = true;
    }

    chartData.push(point);
  }

  if (!hasNumericData) {
    return {
      success: false,
      data: [],
      seriesNames: [],
      error:
        "No numeric data found in selection. Please select cells that contain numbers.",
    };
  }

  return {
    success: true,
    data: chartData,
    seriesNames,
  };
}

// =============================================================================
// CHART RENDERER (Open/Closed: Easy to extend with new chart types)
// =============================================================================

/**
 * Renders the appropriate chart based on type (Liskov Substitution compatible)
 */
function renderChart(
  type: ChartType,
  data: ChartDataPoint[],
  seriesNames: string[]
): JSX.Element {
  const commonProps = {
    data,
    margin: { top: 20, right: 30, left: 20, bottom: 60 },
  };

  const renderBars = () =>
    seriesNames.map((name, index) => (
      <Bar
        key={name}
        dataKey={name}
        fill={CHART_COLORS[index % CHART_COLORS.length]}
      />
    ));

  const renderLines = () =>
    seriesNames.map((name, index) => (
      <Line
        key={name}
        type="monotone"
        dataKey={name}
        stroke={CHART_COLORS[index % CHART_COLORS.length]}
        strokeWidth={2}
        dot={{ r: 4 }}
      />
    ));

  const renderAreas = () =>
    seriesNames.map((name, index) => (
      <Area
        key={name}
        type="monotone"
        dataKey={name}
        fill={CHART_COLORS[index % CHART_COLORS.length]}
        stroke={CHART_COLORS[index % CHART_COLORS.length]}
        fillOpacity={0.4}
      />
    ));

  const xAxisProps = {
    dataKey: "category",
    angle: -45,
    textAnchor: "end" as const,
    height: 80,
    interval: 0,
    tick: { fill: "#94a3b8", fontSize: 11 },
  };

  const yAxisProps = {
    tick: { fill: "#94a3b8", fontSize: 11 },
  };

  const gridProps = {
    strokeDasharray: "3 3",
    stroke: "#374151",
  };

  switch (type) {
    case "bar":
      return (
        <BarChart {...commonProps}>
          <CartesianGrid {...gridProps} />
          <XAxis {...xAxisProps} />
          <YAxis {...yAxisProps} />
          <Tooltip
            contentStyle={{
              backgroundColor: "#1e293b",
              border: "1px solid #475569",
            }}
            labelStyle={{ color: "#f1f5f9" }}
          />
          <Legend wrapperStyle={{ paddingTop: 20 }} />
          {renderBars()}
        </BarChart>
      );
    case "line":
      return (
        <LineChart {...commonProps}>
          <CartesianGrid {...gridProps} />
          <XAxis {...xAxisProps} />
          <YAxis {...yAxisProps} />
          <Tooltip
            contentStyle={{
              backgroundColor: "#1e293b",
              border: "1px solid #475569",
            }}
            labelStyle={{ color: "#f1f5f9" }}
          />
          <Legend wrapperStyle={{ paddingTop: 20 }} />
          {renderLines()}
        </LineChart>
      );
    case "area":
      return (
        <AreaChart {...commonProps}>
          <CartesianGrid {...gridProps} />
          <XAxis {...xAxisProps} />
          <YAxis {...yAxisProps} />
          <Tooltip
            contentStyle={{
              backgroundColor: "#1e293b",
              border: "1px solid #475569",
            }}
            labelStyle={{ color: "#f1f5f9" }}
          />
          <Legend wrapperStyle={{ paddingTop: 20 }} />
          {renderAreas()}
        </AreaChart>
      );
  }
}

// =============================================================================
// STYLES
// =============================================================================

const styles = `
  * {
    box-sizing: border-box;
  }
  
  body {
    margin: 0;
    padding: 0;
    font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif;
    background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
    min-height: 100vh;
  }
  
  .app-container {
    padding: 24px;
    max-width: 100%;
    min-height: 100vh;
    outline: none;
  }
  
  .app-container:focus {
    outline: none;
  }
  
  .app-header {
    margin-bottom: 24px;
  }
  
  .app-title {
    color: #f1f5f9;
    font-size: 24px;
    font-weight: 600;
    margin: 0 0 8px 0;
  }
  
  .app-subtitle {
    color: #94a3b8;
    font-size: 14px;
    margin: 0;
  }
  
  .table-container {
    overflow: auto;
    max-height: calc(100vh - 140px);
    border-radius: 8px;
    border: 1px solid #334155;
    background: #1e293b;
  }
  
  .data-table {
    border-collapse: collapse;
    width: 100%;
    user-select: none;
  }
  
  .data-table th,
  .data-table td {
    padding: 10px 14px;
    text-align: left;
    border: 1px solid #334155;
    cursor: cell;
    white-space: nowrap;
    min-width: 100px;
  }
  
  .data-table th {
    background: #0f172a;
    color: #e2e8f0;
    font-weight: 600;
    font-size: 13px;
    position: sticky;
    top: 0;
    z-index: 10;
  }
  
  .data-table td {
    background: #1e293b;
    color: #cbd5e1;
    font-size: 13px;
  }
  
  .data-table tr:hover td {
    background: #263548;
  }
  
  .cell-selected {
    background: rgba(59, 130, 246, 0.3) !important;
    outline: 2px solid #3b82f6;
    outline-offset: -2px;
  }
  
  .cell-positive {
    color: #4ade80;
  }
  
  .cell-negative {
    color: #f87171;
  }
  
  /* Context Menu */
  .context-menu {
    position: fixed;
    background: #1e293b;
    border: 1px solid #475569;
    border-radius: 8px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.4);
    z-index: 1000;
    min-width: 200px;
    padding: 6px 0;
    animation: fadeIn 0.15s ease-out;
  }
  
  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(-8px); }
    to { opacity: 1; transform: translateY(0); }
  }
  
  .context-menu-header {
    padding: 8px 14px;
    color: #94a3b8;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    border-bottom: 1px solid #334155;
    margin-bottom: 4px;
  }
  
  .context-menu-divider {
    height: 1px;
    background: #334155;
    margin: 6px 0;
  }
  
  .context-menu-item {
    padding: 10px 14px;
    color: #e2e8f0;
    font-size: 13px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    transition: background 0.1s;
  }
  
  .context-menu-item:hover {
    background: #334155;
  }
  
  .context-menu-item.disabled {
    color: #64748b;
    cursor: not-allowed;
  }
  
  .context-menu-item.disabled:hover {
    background: transparent;
  }
  
  .context-menu-item-label {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  
  .context-menu-shortcut {
    color: #64748b;
    font-size: 11px;
    font-family: monospace;
  }
  
  /* Toast */
  .toast {
    position: fixed;
    bottom: 24px;
    left: 50%;
    transform: translateX(-50%);
    background: #1e293b;
    border: 1px solid #475569;
    border-radius: 8px;
    padding: 12px 20px;
    color: #f1f5f9;
    font-size: 14px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.4);
    z-index: 3000;
    display: flex;
    align-items: center;
    gap: 10px;
    animation: toastIn 0.2s ease-out;
  }
  
  @keyframes toastIn {
    from { 
      opacity: 0; 
      transform: translateX(-50%) translateY(20px); 
    }
    to { 
      opacity: 1; 
      transform: translateX(-50%) translateY(0); 
    }
  }
  
  .toast.success {
    border-color: #22c55e;
  }
  
  .toast.error {
    border-color: #ef4444;
  }
  
  .toast.info {
    border-color: #3b82f6;
  }
  
  .toast-icon {
    font-size: 16px;
  }
  
  /* Modal */
  .modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.7);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 2000;
    animation: fadeIn 0.2s ease-out;
  }
  
  .modal-content {
    background: #1e293b;
    border-radius: 12px;
    border: 1px solid #475569;
    width: 90%;
    max-width: 900px;
    max-height: 90vh;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
  }
  
  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 18px 24px;
    border-bottom: 1px solid #334155;
    background: #0f172a;
  }
  
  .modal-title {
    color: #f1f5f9;
    font-size: 18px;
    font-weight: 600;
    margin: 0;
  }
  
  .modal-close-btn {
    background: transparent;
    border: none;
    color: #94a3b8;
    font-size: 24px;
    cursor: pointer;
    padding: 4px 8px;
    border-radius: 4px;
    transition: all 0.15s;
  }
  
  .modal-close-btn:hover {
    background: #334155;
    color: #f1f5f9;
  }
  
  .modal-body {
    padding: 24px;
    flex: 1;
    overflow: auto;
  }
  
  .chart-container {
    height: 450px;
    width: 100%;
  }
  
  .error-message {
    text-align: center;
    padding: 60px 24px;
  }
  
  .error-icon {
    font-size: 48px;
    margin-bottom: 16px;
  }
  
  .error-text {
    color: #f87171;
    font-size: 16px;
    margin: 0;
    line-height: 1.6;
  }
`;

// =============================================================================
// MAIN COMPONENT
// =============================================================================

function App() {
  // Generate mock data once on mount, store as mutable state for paste functionality
  const initialData = useMemo(() => generateMockData(), []);
  const [tableData, setTableData] = useState<string[][]>(initialData);

  // Container ref for focus management
  const containerRef = useRef<HTMLDivElement>(null);

  // Selection state
  const [selection, setSelection] = useState<SelectionRange | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);

  // Context menu state
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    visible: false,
    x: 0,
    y: 0,
  });

  // Modal state
  const [modal, setModal] = useState<ModalState>({
    visible: false,
    chartType: null,
    chartData: [],
    seriesNames: [],
    error: null,
  });

  // Toast state
  const [toast, setToast] = useState<ToastState>({
    visible: false,
    message: "",
    type: "info",
  });

  // Toast timeout ref
  const toastTimeoutRef = useRef<number | null>(null);

  // =========================================================================
  // TOAST HELPER
  // =========================================================================

  const showToast = useCallback(
    (message: string, type: ToastState["type"] = "info") => {
      // Clear existing timeout
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }

      setToast({ visible: true, message, type });

      // Auto-hide after duration
      toastTimeoutRef.current = window.setTimeout(() => {
        setToast((prev) => ({ ...prev, visible: false }));
      }, TOAST_DURATION);
    },
    []
  );

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  // =========================================================================
  // CLIPBOARD HANDLERS
  // =========================================================================

  /**
   * Handles copy operation (Ctrl+C / Cmd+C)
   */
  const handleCopy = useCallback(async () => {
    if (!selection) {
      showToast("No cells selected", "info");
      return;
    }

    const tsv = rangeToTSV(tableData, selection);
    const success = await copyToClipboard(tsv);

    if (success) {
      const { rows, cols } = getSelectionSize(selection);
      showToast(`Copied ${rows}×${cols} cells`, "success");
    } else {
      showToast("Failed to copy to clipboard", "error");
    }
  }, [selection, tableData, showToast]);

  /**
   * Handles paste operation (Ctrl+V / Cmd+V)
   */
  const handlePaste = useCallback(
    (clipboardText: string) => {
      if (!clipboardText || !clipboardText.trim()) {
        showToast("Clipboard is empty", "info");
        return;
      }

      const matrix = parseGridText(clipboardText);
      if (matrix.length === 0) {
        showToast("No valid data to paste", "error");
        return;
      }

      // Determine start position
      let startRow = 0;
      let startCol = 0;

      if (selection) {
        const norm = normalizeSelection(selection);
        startRow = norm.startRow;
        startCol = norm.startCol;
      }

      // Apply paste
      const { newData, endRow, endCol, pastedRows, pastedCols } = applyPaste(
        tableData,
        startRow,
        startCol,
        matrix
      );

      if (pastedRows === 0 || pastedCols === 0) {
        showToast("Could not paste - out of bounds", "error");
        return;
      }

      // Update data
      setTableData(newData);

      // Update selection to cover pasted area
      setSelection({
        startRow,
        startCol,
        endRow,
        endCol,
      });

      showToast(`Pasted ${pastedRows}×${pastedCols} cells`, "success");
    },
    [selection, tableData, showToast]
  );

  /**
   * Reads clipboard and triggers paste
   */
  const triggerPaste = useCallback(async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        handlePaste(text);
      } else {
        showToast("Clipboard access not available", "error");
      }
    } catch {
      showToast("Failed to read clipboard", "error");
    }
  }, [handlePaste, showToast]);

  // =========================================================================
  // KEYBOARD HANDLERS
  // =========================================================================

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if typing in an input/textarea
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
        return;
      }

      // Check for modifier key (Cmd on Mac, Ctrl on Windows/Linux)
      const isMod = isMacOS() ? e.metaKey : e.ctrlKey;

      if (isMod && e.key.toLowerCase() === "c") {
        e.preventDefault();
        handleCopy();
      } else if (isMod && e.key.toLowerCase() === "v") {
        // Paste is handled via the paste event, but we can also handle it here
        // for programmatic clipboard access
        e.preventDefault();
        triggerPaste();
      } else if (e.key === "Escape") {
        closeContextMenu();
        if (modal.visible) {
          setModal((prev) => ({ ...prev, visible: false }));
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleCopy, triggerPaste, modal.visible]);

  // Handle paste event from native paste
  useEffect(() => {
    const handlePasteEvent = (e: ClipboardEvent) => {
      // Don't intercept if typing in an input/textarea
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
        return;
      }

      e.preventDefault();
      const text = e.clipboardData?.getData("text/plain") ?? "";
      handlePaste(text);
    };

    document.addEventListener("paste", handlePasteEvent);
    return () => document.removeEventListener("paste", handlePasteEvent);
  }, [handlePaste]);

  // =========================================================================
  // SELECTION HANDLERS
  // =========================================================================

  const handleMouseDown = useCallback(
    (row: number, col: number, e: React.MouseEvent) => {
      // Left click only
      if (e.button !== 0) return;

      e.preventDefault();
      setIsSelecting(true);
      setSelection({
        startRow: row,
        endRow: row,
        startCol: col,
        endCol: col,
      });

      // Close context menu if open
      setContextMenu((prev) => ({ ...prev, visible: false }));

      // Focus the container for keyboard shortcuts
      containerRef.current?.focus();
    },
    []
  );

  const handleMouseMove = useCallback(
    (row: number, col: number) => {
      if (!isSelecting) return;

      setSelection((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          endRow: row,
          endCol: col,
        };
      });
    },
    [isSelecting]
  );

  const handleMouseUp = useCallback(() => {
    setIsSelecting(false);
  }, []);

  // Global mouse up listener
  useEffect(() => {
    const handleGlobalMouseUp = () => {
      setIsSelecting(false);
    };

    window.addEventListener("mouseup", handleGlobalMouseUp);
    return () => window.removeEventListener("mouseup", handleGlobalMouseUp);
  }, []);

  // =========================================================================
  // CONTEXT MENU HANDLERS
  // =========================================================================

  const handleContextMenu = useCallback(
    (row: number, col: number, e: React.MouseEvent) => {
      e.preventDefault();

      // If right-click is outside current selection, select the clicked cell
      if (!isInsideSelection(row, col, selection)) {
        setSelection({
          startRow: row,
          endRow: row,
          startCol: col,
          endCol: col,
        });
      }

      // Calculate menu position (keep within viewport)
      const menuWidth = 200;
      const menuHeight = 280;
      let x = e.clientX;
      let y = e.clientY;

      if (x + menuWidth > window.innerWidth) {
        x = window.innerWidth - menuWidth - 10;
      }
      if (y + menuHeight > window.innerHeight) {
        y = window.innerHeight - menuHeight - 10;
      }

      setContextMenu({
        visible: true,
        x,
        y,
      });
    },
    [selection]
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu((prev) => ({ ...prev, visible: false }));
  }, []);

  // Close context menu on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest(".context-menu")) {
        closeContextMenu();
      }
    };

    if (contextMenu.visible) {
      document.addEventListener("click", handleOutsideClick);
      return () => document.removeEventListener("click", handleOutsideClick);
    }
  }, [contextMenu.visible, closeContextMenu]);

  // =========================================================================
  // CONTEXT MENU ACTIONS
  // =========================================================================

  const handleContextCopy = useCallback(() => {
    closeContextMenu();
    handleCopy();
  }, [closeContextMenu, handleCopy]);

  const handleContextPaste = useCallback(() => {
    closeContextMenu();
    triggerPaste();
  }, [closeContextMenu, triggerPaste]);

  // =========================================================================
  // CHART HANDLERS
  // =========================================================================

  const handleChartTypeSelect = useCallback(
    (chartType: ChartType) => {
      closeContextMenu();

      if (!selection) {
        setModal({
          visible: true,
          chartType,
          chartData: [],
          seriesNames: [],
          error: "No cells selected. Please select a range of cells first.",
        });
        return;
      }

      const result = parseSelectionForChart(tableData, selection);

      setModal({
        visible: true,
        chartType,
        chartData: result.data,
        seriesNames: result.seriesNames,
        error: result.success ? null : result.error ?? "Unknown error",
      });
    },
    [selection, tableData, closeContextMenu]
  );

  const closeModal = useCallback(() => {
    setModal((prev) => ({ ...prev, visible: false }));
  }, []);

  // =========================================================================
  // CELL VALUE FORMATTING
  // =========================================================================

  const formatCellValue = (value: string, colIndex: number): string => {
    // First two columns are strings
    if (colIndex < 2) return value;

    const num = parseFloat(value);
    if (isNaN(num)) return value;

    // Format numbers with appropriate precision
    if (colIndex === 7) {
      // Volume - format with K/M suffix
      if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
      if (num >= 1000) return `${(num / 1000).toFixed(0)}K`;
      return num.toString();
    }

    return num.toLocaleString("en-US", {
      minimumFractionDigits: colIndex === 6 ? 2 : 0,
      maximumFractionDigits: 2,
    });
  };

  const getCellClassName = (value: string, colIndex: number): string => {
    // Only add color classes to numeric columns (skip first 2)
    if (colIndex < 2) return "";

    const num = parseFloat(value);
    if (isNaN(num)) return "";

    if (num > 0) return "cell-positive";
    if (num < 0) return "cell-negative";
    return "";
  };

  // =========================================================================
  // RENDER
  // =========================================================================

  const modKey = getModifierKey();

  return (
    <>
      <style>{styles}</style>

      <div
        className="app-container"
        ref={containerRef}
        tabIndex={0}
        onClick={() => containerRef.current?.focus()}
      >
        <header className="app-header">
          <h1 className="app-title">📊 Data Grid Chart Prototype</h1>
          <p className="app-subtitle">
            Click and drag to select cells • Right-click for options • {modKey}
            +C to copy • {modKey}+V to paste
          </p>
        </header>

        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                {tableData[0].map((header, colIndex) => (
                  <th
                    key={colIndex}
                    className={
                      isCellSelected(0, colIndex, selection)
                        ? "cell-selected"
                        : ""
                    }
                    onMouseDown={(e) => handleMouseDown(0, colIndex, e)}
                    onMouseMove={() => handleMouseMove(0, colIndex)}
                    onMouseUp={handleMouseUp}
                    onContextMenu={(e) => handleContextMenu(0, colIndex, e)}
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableData.slice(1).map((row, rowIdx) => {
                const actualRowIndex = rowIdx + 1; // Account for header row
                return (
                  <tr key={rowIdx}>
                    {row.map((cell, colIndex) => {
                      const isSelected = isCellSelected(
                        actualRowIndex,
                        colIndex,
                        selection
                      );
                      const colorClass = getCellClassName(cell, colIndex);

                      return (
                        <td
                          key={colIndex}
                          className={`${
                            isSelected ? "cell-selected" : ""
                          } ${colorClass}`}
                          onMouseDown={(e) =>
                            handleMouseDown(actualRowIndex, colIndex, e)
                          }
                          onMouseMove={() =>
                            handleMouseMove(actualRowIndex, colIndex)
                          }
                          onMouseUp={handleMouseUp}
                          onContextMenu={(e) =>
                            handleContextMenu(actualRowIndex, colIndex, e)
                          }
                        >
                          {formatCellValue(cell, colIndex)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Context Menu */}
      {contextMenu.visible && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          {/* Clipboard Actions */}
          <div className="context-menu-header">Edit</div>
          <div className="context-menu-item" onClick={handleContextCopy}>
            <span className="context-menu-item-label">📋 Copy</span>
            <span className="context-menu-shortcut">{modKey}+C</span>
          </div>
          <div className="context-menu-item" onClick={handleContextPaste}>
            <span className="context-menu-item-label">📥 Paste</span>
            <span className="context-menu-shortcut">{modKey}+V</span>
          </div>

          <div className="context-menu-divider" />

          {/* Chart Actions */}
          <div className="context-menu-header">Chart Range</div>
          {CHART_OPTIONS.map((option) => (
            <div
              key={option.type}
              className="context-menu-item"
              onClick={() => handleChartTypeSelect(option.type)}
            >
              <span className="context-menu-item-label">{option.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Toast Notification */}
      {toast.visible && (
        <div className={`toast ${toast.type}`}>
          <span className="toast-icon">
            {toast.type === "success" && "✓"}
            {toast.type === "error" && "✕"}
            {toast.type === "info" && "ℹ"}
          </span>
          {toast.message}
        </div>
      )}

      {/* Chart Modal */}
      {modal.visible && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                {modal.chartType === "bar" && "📊 Bar Chart"}
                {modal.chartType === "line" && "📈 Line Chart"}
                {modal.chartType === "area" && "📉 Area Chart"}
              </h2>
              <button className="modal-close-btn" onClick={closeModal}>
                ×
              </button>
            </div>
            <div className="modal-body">
              {modal.error ? (
                <div className="error-message">
                  <div className="error-icon">⚠️</div>
                  <p className="error-text">{modal.error}</p>
                </div>
              ) : (
                <div className="chart-container">
                  <ResponsiveContainer width="100%" height="100%">
                    {renderChart(
                      modal.chartType!,
                      modal.chartData,
                      modal.seriesNames
                    )}
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default App;
