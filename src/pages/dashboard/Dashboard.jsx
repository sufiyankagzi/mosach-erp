import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import axios from "axios";

import {
  MdRefresh,
  MdSearch,
  MdCheckCircle,
  MdPendingActions,
  MdFileDownload,
} from "react-icons/md";

// ======================================================
// API CONFIGURATION
// ======================================================

const API_BASE_URL =
  "https://mosach-erp-server.onrender.com/api/production-report";

// ======================================================
// HELPER FUNCTIONS
// ======================================================

const toNumber = (value) => {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return 0;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : 0;
};

const formatNumber = (value) => {
  const number = Number(value || 0);

  if (!Number.isFinite(number) || number === 0) return "-";

  return number.toLocaleString("en-IN", {
    maximumFractionDigits: 0,
  });
};

const getRowsFromResponse = (response) => {
  const data = response?.data;

  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.rows)) return data.rows;
  if (Array.isArray(data?.records)) return data.records;

  return [];
};

// ======================================================
// DASHBOARD
// ======================================================

export default function Dashboard() {
  const [rows, setRows] = useState([]);
  const [toCutRows, setToCutRows] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");

  // const [currentPage, setCurrentPage] = useState(1);
  // const [pageSize, setPageSize] = useState(10);

  // ====================================================
  // FETCH DATA
  // ====================================================

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      // Production report + To Cut report dono load honge.
      const [productionResult, toCutResult] = await Promise.allSettled([
        axios.get(API_BASE_URL, { timeout: 120000 }),
        axios.get("https://mosach-erp-server.onrender.com/api/tocut-report", {
          timeout: 120000,
        }),
      ]);

      if (productionResult.status === "fulfilled") {
        setRows(getRowsFromResponse(productionResult.value));
      } else {
        throw productionResult.reason;
      }

      // To Cut API fail ho to production dashboard phir bhi chalega.
      if (toCutResult.status === "fulfilled") {
        setToCutRows(getRowsFromResponse(toCutResult.value));
      } else {
        console.error("To Cut API Error:", toCutResult.reason);
        setToCutRows([]);
      }

      // setCurrentPage(1);
    } catch (err) {
      console.error("Dashboard API Error:", err);

      setRows([]);

      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to load production report."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // useEffect(() => {
  //   setCurrentPage(1);
  // }, [search, pageSize]);

  // ====================================================
  // SKU WISE SUMMARY
  //
  // Received Pair > 0:
  // Received Carton = Total Pair / Packing
  //
  // Received Pair = 0:
  // Pending Carton = Original Carton
  //
  // Blank Pair:
  // Ignore
  // ====================================================

  const skuSummary = useMemo(() => {
    const grouped = {};

    // SKU-wise To Cut quantity map
    const toCutBySku = {};
    toCutRows.forEach((row) => {
      const skuKey = String(row.sku || "").trim().toUpperCase();
      if (!skuKey) return;

      toCutBySku[skuKey] =
        (toCutBySku[skuKey] || 0) + toNumber(row.tocut);
    });

    // To Cut me jo SKU hain, unko bhi group me pehle add karo.
    // Isse production report me SKU na hone par bhi dashboard par dikhega.
    Object.entries(toCutBySku).forEach(([skuKey, quantity]) => {
      grouped[skuKey] = {
        sku: skuKey,
        receivedPair: 0,
        receivedPacking: 24,
        pendingCarton: 0,
        toCut: quantity,
      };
    });

    rows.forEach((row) => {
      const sku = String(row.sku || "").trim();
      const skuKey = sku.toUpperCase();

      if (!sku) return;

      const rawPair = row.upperstorepairqty;

      const isBlankPair =
        rawPair === null ||
        rawPair === undefined ||
        String(rawPair).trim() === "";

      const pair = isBlankPair
        ? 0
        : toNumber(rawPair);

      if (!grouped[skuKey]) {
        grouped[skuKey] = {
          sku,
          receivedPair: 0,
          receivedPacking: 24,
          pendingCarton: 0,
          toCut: toCutBySku[skuKey] || 0,
        };
      }

      // RECEIVED PAIR CALCULATION
      if (!isBlankPair && pair > 0) {
        grouped[skuKey].receivedPair += pair;

        const packing = toNumber(row.packing);

        if (packing > 0) {
          grouped[skuKey].receivedPacking = packing;
        }
      }

      // PENDING CARTON CALCULATION
      // else if (!isBlankPair && pair === 0) {
      //   grouped[skuKey].pendingCarton += toNumber(
      //     row.carton
      //   );
      // }
      else if (
  !isBlankPair &&
  pair === 0 &&
  String(row.cuttingcontractor || "").trim() !== ""
) {
    const totalPair = toNumber(row.pair);
    const packing = toNumber(row.packing);

    if (totalPair > 0 && packing > 0) {
      grouped[skuKey].pendingCarton += Math.round(
        totalPair / packing
      );
    }
  }
    });

    return Object.values(grouped)
      .map((item) => ({
        ...item,

        receivedCarton: Math.round(
          item.receivedPair /
            (item.receivedPacking > 0
              ? item.receivedPacking
              : 24)
        ),
        toCut: toCutBySku[item.sku.toUpperCase()] || 0,
      }))
      .filter(
        (item) =>
          item.receivedPair > 0 ||
          item.pendingCarton > 0 ||
          item.toCut > 0
      )
      .sort((a, b) =>
        a.sku.localeCompare(b.sku)
      );
  }, [rows, toCutRows]);

  // ====================================================
  // SEARCH
  // ====================================================

  const filteredSummary = useMemo(() => {
    const value = search.trim().toLowerCase();

    if (!value) return skuSummary;

    return skuSummary.filter((item) =>
      item.sku.toLowerCase().includes(value)
    );
  }, [skuSummary, search]);

  // ====================================================
  // GRAND TOTAL
  // ====================================================

  const totals = useMemo(() => {
    return filteredSummary.reduce(
      (acc, item) => ({
        receivedCarton:
          acc.receivedCarton + item.receivedCarton,

        pendingCarton:
          acc.pendingCarton + item.pendingCarton,

        toCut: acc.toCut + item.toCut,
      }),
      {
        receivedCarton: 0,
        pendingCarton: 0,
        toCut: 0,
      }
    );
  }, [filteredSummary]);

  // ====================================================
  // EXCEL EXPORT
  // ====================================================

  const exportToExcel = useCallback(() => {
    const escapeHtml = (value) =>
      String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const reportRows = filteredSummary
      .map(
        (item, index) => `
          <tr>
            <td>${index + 1}</td>
            <td>${escapeHtml(item.sku)}</td>
            <td>${item.toCut || 0}</td>
            <td>${item.receivedCarton || 0}</td>
            <td>${item.pendingCarton || 0}</td>
          </tr>`
      )
      .join("");

    const excelHtml = `
      <html>
        <head>
          <meta charset="UTF-8" />
          <style>
            body { font-family: Arial, sans-serif; }
            table { border-collapse: collapse; }
            th, td { border: 1px solid #777; padding: 7px 10px; }
            th { background: #0A4B57; color: #ffffff; font-weight: bold; }
            .total { font-weight: bold; background: #eeeeee; }
            .number { mso-number-format: "#,##0"; text-align: right; }
          </style>
        </head>
        <body>
          <h2>MOSACH ERP - Production Dashboard</h2>
          <p>SKU Wise To Cut, Upper Store Carton & Inline Carton Summary</p>
          <table>
            <thead>
              <tr>
                <th>Sr. No.</th>
                <th>SKU</th>
                <th>To Cut</th>
                <th>Upper Store Carton</th>
                <th>Inline Carton</th>
              </tr>
            </thead>
            <tbody>
              ${reportRows}
              <tr class="total">
                <td colspan="2">TOTAL</td>
                <td class="number">${totals.toCut}</td>
                <td class="number">${totals.receivedCarton}</td>
                <td class="number">${totals.pendingCarton}</td>
              </tr>
            </tbody>
          </table>
        </body>
      </html>`;

    const blob = new Blob(["\\ufeff", excelHtml], {
      type: "application/vnd.ms-excel;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const date = new Date().toISOString().slice(0, 10);

    link.href = url;
    link.download = `MOSACH_Production_Dashboard_${date}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [filteredSummary, totals]);

  // ====================================================
  // PAGINATION
  // ====================================================

  // const totalPages = Math.max(
  //   1,
  //   Math.ceil(filteredSummary.length / pageSize)
  // );

  // const safePage = Math.min(currentPage, totalPages);

  // const startIndex = (safePage - 1) * pageSize;

  // const pageRows = filteredSummary.slice(
  //   startIndex,
  //   startIndex + pageSize
  // );

  // ====================================================
  // SUMMARY CARD
  // ====================================================

  const SummaryCard = ({
    title,
    value,
    subtitle,
    icon: Icon,
    color,
    bg,
  }) => (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-gray-500">
            {title}
          </p>

          <h2 className="text-2xl font-bold text-gray-800 mt-2">
            {formatNumber(value)}
          </h2>

          <p className="text-xs text-gray-400 mt-1">
            {subtitle}
          </p>
        </div>

        <div
          className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center ${bg}`}
        >
          <Icon className={`text-2xl ${color}`} />
        </div>
      </div>
    </div>
  );

  // ====================================================
  // MAIN UI
  // ====================================================

  return (
    <div className="min-h-screen w-full bg-gray-50 px-3 py-4 sm:px-5 md:px-6">

      <div className="max-w-[1600px] mx-auto space-y-5">

        {/* HEADER */}

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">

          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#0A4B57]">
              Production Dashboard
            </h1>

            <p className="text-sm text-gray-500 mt-1">
              SKU Wise Upper Store Received & Pending Carton Summary
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={exportToExcel}
              disabled={loading || filteredSummary.length === 0}
              className="flex items-center justify-center gap-2 bg-[#EF8535] hover:bg-[#df7628] disabled:opacity-50 text-white px-5 py-2.5 rounded-lg text-sm font-semibold transition w-full sm:w-auto"
            >
              <MdFileDownload className="text-lg" />
              Excel
            </button>

            <button
              type="button"
              onClick={fetchData}
              disabled={loading}
              className="flex items-center justify-center gap-2 bg-[#0A4B57] hover:bg-[#083c45] disabled:opacity-60 text-white px-5 py-2.5 rounded-lg text-sm font-semibold transition w-full sm:w-auto"
            >
              <MdRefresh
                className={`text-lg ${
                  loading ? "animate-spin" : ""
                }`}
              />
              Refresh
            </button>
          </div>

        </div>

        {/* ERROR */}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm">
            {error}
          </div>
        )}

        {/* SUMMARY CARDS */}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">

          <SummaryCard
            title="Total Received Carton"
            value={totals.receivedCarton}
            subtitle="Received Pair / Packing"
            icon={MdCheckCircle}
            color="text-green-700"
            bg="bg-green-50"
          />

          <SummaryCard
            title="Pending Carton"
            value={totals.pendingCarton}
            subtitle="Original Pending Carton"
            icon={MdPendingActions}
            color="text-orange-600"
            bg="bg-orange-50"
          />

        </div>

        {/* SKU SUMMARY */}

        
        <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-visible">

          {/* TABLE HEADER */}

          <div className="sticky top-16 z-40 px-4 sm:px-5 py-4 bg-[#0A4B57] text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-md">

            <div>
              <h2 className="text-lg font-bold">
                SKU Wise Upper Store Summary
              </h2>

              <p className="text-xs text-white/80 mt-1">
                To Cut, Received Carton & Pending Carton
              </p>
            </div>

            <span className="text-xs font-semibold px-3 py-1.5 rounded-full bg-white/15 w-fit">
              {filteredSummary.length} SKU
            </span>

          </div>

          {/* SEARCH */}

          <div className="sticky top-[145px] z-30 px-3 sm:px-5 py-4 border-b border-gray-100 bg-white shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">

            <div className="relative w-full sm:max-w-md">

              <MdSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xl" />

              <input
                type="text"
                value={search}
                onChange={(e) =>
                  setSearch(e.target.value)
                }
                placeholder="Search SKU..."
                className="w-full border border-gray-300 rounded-lg pl-10 pr-4 py-2.5 text-sm outline-none focus:border-[#0A4B57] focus:ring-1 focus:ring-[#0A4B57]"
              />

            </div>

            {/* <div className="flex items-center justify-between sm:justify-end gap-2 text-sm text-gray-600">

              <span>Rows per page:</span>

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="border border-gray-300 rounded-md px-3 py-2 outline-none focus:border-[#0A4B57]"
              >
                {[10, 25, 50, 100].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>

            </div> */}

          </div>

          {/* TABLE */}

          {/* TABLE */}

<div className="px-2 sm:px-5 py-3">

  <div className="w-full rounded-lg border border-gray-200 overflow-visible">


<table className="w-full table-fixed text-sm text-left">

  <colgroup>
    <col style={{ width: "10%" }} />
    <col style={{ width: "40%" }} />
    <col style={{ width: "18%" }} />
    <col style={{ width: "16%" }} />
    <col style={{ width: "16%" }} />
  </colgroup>

  {/* <thead className="bg-gray-50 text-gray-600">
    <tr>
      <th className="pl-2 pr-0 sm:px-3 py-3 font-semibold whitespace-nowrap">
        #
      </th>

      <th className="pl-1 pr-0 sm:px-3 py-3 font-semibold whitespace-nowrap">
        SKU
      </th>

      <th className="pl-0 pr-2 sm:px-3 py-3 font-semibold text-right whitespace-nowrap">
        <span className="sm:hidden">TO CUT</span>
        <span className="hidden sm:inline">To Cut</span>
      </th>

      <th className="pl-0 pr-2 sm:px-3 py-3 font-semibold text-right whitespace-nowrap">
        <span className="sm:hidden">UP.STR.CTN.</span>
        <span className="hidden sm:inline">Upper Store Carton</span>
      </th>

      <th className="pl-0 pr-2 sm:px-3 py-3 font-semibold text-right whitespace-nowrap">
        <span className="sm:hidden">INL.CTN.</span>
        <span className="hidden sm:inline">Inline Carton</span>
      </th>
    </tr>
  </thead> */}

<thead className="text-gray-600">
  <tr>
    <th className="sticky top-[220px] z-20 bg-gray-100 px-2 py-3 text-center font-bold text-xs sm:text-sm whitespace-nowrap">
      #
    </th>

    <th className="sticky top-[220px] z-20 bg-gray-100 px-2 py-3 text-left font-bold text-xs sm:text-sm">
      SKU
    </th>

    <th className="sticky top-[220px] z-20 bg-gray-100 px-2 py-3 text-right font-bold text-xs sm:text-sm">
      <span className="block sm:hidden">TO<br />CUT</span>
      <span className="hidden sm:block">To Cut</span>
    </th>

    <th className="sticky top-[220px] z-20 bg-gray-100 px-2 py-3 text-right font-bold text-xs sm:text-sm">
      <span className="block sm:hidden">UPPER<br />STORE</span>
      <span className="hidden sm:block">Upper Store Carton</span>
    </th>

    <th className="sticky top-[220px] z-20 bg-gray-100 px-2 py-3 text-right font-bold text-xs sm:text-sm">
      <span className="block sm:hidden">INLINE<br />CARTON</span>
      <span className="hidden sm:block">Inline Carton</span>
    </th>
  </tr>
</thead>

  <tbody className="divide-y divide-gray-100">

  {loading ? (
    <tr>
      <td colSpan={5} className="px-2 py-10 text-center text-gray-500">
        Loading data...
      </td>
    </tr>
  ) : filteredSummary.length === 0 ? (
    <tr>
      <td colSpan={5} className="px-2 py-10 text-center text-gray-400">
        No records found
      </td>
    </tr>
  ) : (
    <>
      {/* TOP TOTAL ROW */}

      <tr className="sticky top-[260px] z-20 bg-[#EAF5F5] border-b-2 border-[#0A4B57] shadow-sm">

        <td colSpan={2} className="px-2 py-3 font-extrabold text-gray-800">
          TOTAL
        </td>

        <td className="px-2 py-3 text-right font-extrabold text-[#0A4B57]">
          {formatNumber(totals.toCut)}
        </td>

        <td className="px-2 py-3 text-right font-extrabold text-green-700">
          {formatNumber(totals.receivedCarton)}
        </td>

        <td className="px-2 py-3 text-right font-extrabold text-orange-700">
          {formatNumber(totals.pendingCarton)}
        </td>

      </tr>

      {/* ALL SKU ROWS */}

      {filteredSummary.map((item, index) => (
        <tr
          key={item.sku}
          className="hover:bg-teal-50/40 transition-colors"
        >

          <td className="pl-2 pr-0 sm:px-3 py-3 text-gray-500 whitespace-nowrap">
            {index + 1}
          </td>

          <td className="pl-1 pr-0 sm:px-3 py-3 font-semibold text-[#0A4B57] whitespace-nowrap overflow-hidden">
            <span className="block truncate">
              {item.sku}
            </span>
          </td>

          <td className="pl-0 pr-2 sm:px-3 py-3 text-right font-bold text-[#0A4B57] whitespace-nowrap">
            {formatNumber(item.toCut)}
          </td>

          <td className="pl-0 pr-2 sm:px-3 py-3 text-right font-bold text-green-700 whitespace-nowrap">
            {formatNumber(item.receivedCarton)}
          </td>

          <td className="pl-0 pr-2 sm:px-3 py-3 text-right font-bold text-orange-700 whitespace-nowrap">
            {formatNumber(item.pendingCarton)}
          </td>

        </tr>
      ))}
    </>
  )}

</tbody>

  {!loading && filteredSummary.length > 0 && (
    <tfoot className="bg-gray-50 border-t-2 border-gray-200">
      <tr>
        <td
          colSpan={2}
          className="pl-2 pr-0 sm:px-3 py-4 font-bold text-gray-800 whitespace-nowrap"
        >
          TOTAL
        </td>

        <td className="pl-0 pr-2 sm:px-3 py-4 text-right font-bold text-[#0A4B57] whitespace-nowrap">
          {formatNumber(totals.toCut)}
        </td>

        <td className="pl-0 pr-2 sm:px-3 py-4 text-right font-bold text-green-700 whitespace-nowrap">
          {formatNumber(totals.receivedCarton)}
        </td>

        <td className="pl-0 pr-2 sm:px-3 py-4 text-right font-bold text-orange-700 whitespace-nowrap">
          {formatNumber(totals.pendingCarton)}
        </td>
      </tr>
    </tfoot>
  )}

</table>


  </div>

</div>


          {/* PAGINATION */}

          {/* {!loading && filteredSummary.length > 0 && (

            <div className="px-4 sm:px-5 py-4 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-4">

              <span className="text-sm text-gray-500 whitespace-nowrap">
                {startIndex + 1} -{" "}
                {Math.min(
                  startIndex + pageSize,
                  filteredSummary.length
                )}{" "}
                of {filteredSummary.length}
              </span>

              <div className="flex items-center gap-1 flex-wrap justify-center">

                <button
                  type="button"
                  onClick={() => setCurrentPage(1)}
                  disabled={safePage === 1}
                  className="px-3 py-2 border border-gray-300 rounded-md text-sm disabled:opacity-40"
                >
                  First
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage((p) =>
                      Math.max(1, p - 1)
                    )
                  }
                  disabled={safePage === 1}
                  className="px-3 py-2 border border-gray-300 rounded-md text-sm disabled:opacity-40"
                >
                  Prev
                </button>

                <span className="px-3 py-2 bg-[#0A4B57] text-white rounded-md text-sm font-semibold">
                  {safePage} / {totalPages}
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage((p) =>
                      Math.min(totalPages, p + 1)
                    )
                  }
                  disabled={safePage === totalPages}
                  className="px-3 py-2 border border-gray-300 rounded-md text-sm disabled:opacity-40"
                >
                  Next
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage(totalPages)
                  }
                  disabled={safePage === totalPages}
                  className="px-3 py-2 border border-gray-300 rounded-md text-sm disabled:opacity-40"
                >
                  Last
                </button>

              </div>

            </div>

          )} */}

        </div>

        {/* FOOTER */}

        <div className="text-center text-xs text-gray-400 py-2">
          MOSACH ERP · Production Dashboard
        </div>

      </div>

    </div>
  );
}