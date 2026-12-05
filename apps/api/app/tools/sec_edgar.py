import asyncio
import hashlib
import html
import re
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.core.cache import cache_get_json, cache_set_json
from app.core.logging import logger

SEC_HEADERS = {
    "User-Agent": "FinSightResearch/1.0 (research-engine@finsight.local)",
    "Accept-Encoding": "gzip, deflate",
}

# Tags ordered by specificity/prevalence per concept
REVENUE_TAGS = [
    "Revenues",
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "RevenueFromContractWithCustomerIncludingAssessedTax",
    "SalesRevenueNet",
    "RevenuesNetOfInterestExpense",
    "InterestAndDividendIncomeOperating",
]
COST_OF_REVENUE_TAGS = [
    "CostOfRevenue",
    "CostOfGoodsAndServicesSold",
    "CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization",
]
GROSS_PROFIT_TAGS = ["GrossProfit"]
OPERATING_INCOME_TAGS = ["OperatingIncomeLoss"]
NET_INCOME_TAGS = ["NetIncomeLoss", "ProfitLoss"]
RD_TAGS = ["ResearchAndDevelopmentExpense", "ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost"]
OCF_TAGS = [
    "NetCashProvidedByUsedInOperatingActivities",
    "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
]
CAPEX_TAGS = [
    "PaymentsToAcquirePropertyPlantAndEquipment",
    "PaymentsToAcquireProductiveAssets",
    "PaymentsForCapitalImprovements",
    "PaymentsToAcquirePropertyPlantAndEquipmentAndEquipmentOnOperatingLeases",
]
DA_TAGS = [
    "DepreciationDepletionAndAmortization",
    "DepreciationAndAmortization",
    "Depreciation",
]
BUYBACK_TAGS = ["PaymentsForRepurchaseOfCommonStock"]
DIVIDEND_TAGS = ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock"]
CASH_TAGS = [
    "CashAndCashEquivalentsAtCarryingValue",
    "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
]
SHORT_TERM_INVESTMENT_TAGS = [
    "MarketableSecuritiesCurrent",
    "ShortTermInvestments",
    "AvailableForSaleSecuritiesDebtSecuritiesCurrent",
]
COMBINED_CASH_TAGS = ["CashCashEquivalentsAndShortTermInvestments"]
TOTAL_LONG_DEBT_TAGS = ["LongTermDebt"]
LONG_TERM_DEBT_NONCURRENT_TAGS = ["LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations"]
CURRENT_DEBT_TAGS = ["DebtCurrent", "LongTermDebtCurrent", "ShortTermBorrowings"]
EQUITY_TAGS = ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"]
DILUTED_SHARES_TAGS = ["WeightedAverageNumberOfDilutedSharesOutstanding"]
OUTSTANDING_SHARES_TAGS = ["EntityCommonStockSharesOutstanding", "CommonStockSharesOutstanding"]
EPS_DILUTED_TAGS = ["EarningsPerShareDiluted"]

_in_mem_ticker_map: Optional[Dict[str, Dict[str, str]]] = None
_in_mem_name_index: Optional[List[Tuple[str, str, str]]] = None
_sec_map_lock = asyncio.Lock()

# Words that must never be treated as standalone ticker symbols from English prose
NON_TICKER_STOPWORDS = {
    "A", "I", "AM", "AN", "AS", "AT", "BE", "BY", "DO", "FOR", "GO", "IF", "IN", "IS", "IT",
    "NO", "OF", "ON", "OR", "SO", "TO", "UP", "US", "UK", "EU", "UN", "VS", "WE",
    "AI", "ML", "LLM", "API", "SEC", "IPO", "CEO", "CFO", "COO", "CTO", "GDP", "CPI", "FED",
    "EPS", "PE", "EV", "FCF", "ROI", "ROE", "ROA", "TAM", "YOY", "QOQ", "TTM", "FY", "YTD",
    "GPU", "CPU", "HBM", "ETF", "USD", "EUR", "INR", "GBP", "JPY", "CAGR", "EBITDA", "GAAP",
    "NON", "THE", "AND", "ARE", "NOT", "ALL", "NEW", "TOP", "LOW", "HIGH", "RISK", "RISKS",
    "WHAT", "HOW", "WHY", "WHEN", "WHO", "WHICH", "SHOW", "TELL", "GIVE", "FIND", "CHECK",
    "EVALUATE", "ANALYZE", "RESEARCH", "COMPARE", "STOCK", "SHARES", "MARKET", "REPORT",
    "DATA", "GROWTH", "DEBT", "CASH", "MOAT", "NEWS", "PRICE", "TREND", "OUTLOOK",
}


async def _sec_get_json(client: httpx.AsyncClient, url: str) -> Optional[Dict[str, Any]]:
    """Executes an SEC EDGAR JSON GET with polite retry/backoff on 429/503."""
    for attempt in range(3):
        try:
            resp = await client.get(url, headers=SEC_HEADERS)
            if resp.status_code == 200:
                return resp.json()
            if resp.status_code in (429, 503):
                await asyncio.sleep(0.5 * (attempt + 1))
                continue
            logger.warning(f"SEC EDGAR {url} returned HTTP {resp.status_code}")
            return None
        except Exception as exc:
            logger.warning(f"SEC EDGAR request error ({url}): {exc}")
            await asyncio.sleep(0.3)
    return None


async def load_sec_company_index() -> Tuple[Dict[str, Dict[str, str]], List[Tuple[str, str, str]]]:
    """
    Loads SEC company_tickers.json mapping (ticker -> {cik, title, ticker}) and name lookup list.
    Cached in memory and Redis for 24h.
    """
    global _in_mem_ticker_map, _in_mem_name_index
    if _in_mem_ticker_map is not None and _in_mem_name_index is not None:
        return _in_mem_ticker_map, _in_mem_name_index

    async with _sec_map_lock:
        if _in_mem_ticker_map is not None and _in_mem_name_index is not None:
            return _in_mem_ticker_map, _in_mem_name_index

        cached = await cache_get_json("sec:company_tickers:v1")
        raw_map: Optional[Dict[str, Any]] = cached

        if not raw_map:
            async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
                raw_map = await _sec_get_json(client, "https://www.sec.gov/files/company_tickers.json")
            if raw_map:
                await cache_set_json("sec:company_tickers:v1", raw_map, ttl_seconds=86400)

        sym_map: Dict[str, Dict[str, str]] = {}
        name_rows: List[Tuple[str, str, str]] = []
        if isinstance(raw_map, dict):
            for entry in raw_map.values():
                sym = str(entry.get("ticker", "")).upper().strip()
                cik_num = entry.get("cik_str")
                title = str(entry.get("title", "")).strip()
                if not sym or cik_num is None:
                    continue
                cik = str(cik_num).zfill(10)
                if sym not in sym_map:
                    sym_map[sym] = {"ticker": sym, "cik": cik, "title": title}
                norm_title = re.sub(r"[^a-z0-9\s]", " ", title.lower())
                norm_title = re.sub(
                    r"\b(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|nv|sa|holdings|group|the)\b",
                    " ",
                    norm_title,
                )
                norm_title = re.sub(r"\s+", " ", norm_title).strip()
                if norm_title:
                    name_rows.append((norm_title, sym, title))

        # Sort longest cleaned name first so "bank of america" matches before short fragments
        name_rows.sort(key=lambda r: len(r[0]), reverse=True)
        _in_mem_ticker_map = sym_map
        _in_mem_name_index = name_rows
        return sym_map, name_rows


async def resolve_company_target(question: str) -> Dict[str, Optional[str]]:
    """
    Resolves a natural-language research prompt to {ticker, cik, company_name, resolution_method}.
    Eliminates false positives like matching 'AI' or 'US' or falling back blindly to NVDA.
    """
    sym_map, name_rows = await load_sec_company_index()
    q_clean = question.strip()

    # 1. Explicit $TICKER notation (highest confidence)
    dollar_match = re.search(r"\$([A-Za-z]{1,6}(?:\.[A-Za-z])?)\b", q_clean)
    if dollar_match:
        sym = dollar_match.group(1).upper()
        info = sym_map.get(sym, {})
        return {
            "ticker": sym,
            "cik": info.get("cik"),
            "company_name": info.get("title") or sym,
            "resolution_method": "explicit_cashtag",
        }

    # 2. Match known uppercase ticker tokens present in the SEC map (excluding stopwords)
    upper_tokens = re.findall(r"\b([A-Z]{1,5}(?:-[A-Z])?)\b", q_clean)
    for tok in upper_tokens:
        if tok in NON_TICKER_STOPWORDS:
            continue
        if tok in sym_map:
            info = sym_map[tok]
            return {
                "ticker": tok,
                "cik": info["cik"],
                "company_name": info["title"],
                "resolution_method": "sec_ticker_token",
            }

    # 3. Company name lookup against SEC company index (e.g. "Tesla", "Palantir", "Alphabet", "Nvidia")
    q_lower = re.sub(r"[^a-z0-9\s]", " ", q_clean.lower())
    q_lower = re.sub(r"\s+", " ", q_lower).strip()
    if name_rows and len(q_lower) >= 3:
        for clean_name, sym, full_title in name_rows:
            if len(clean_name) < 3:
                continue
            if re.search(rf"(?<!\w){re.escape(clean_name)}(?!\w)", q_lower):
                return {
                    "ticker": sym,
                    "cik": sym_map[sym]["cik"],
                    "company_name": full_title,
                    "resolution_method": "sec_company_name",
                }

    # 4. Live Yahoo Finance search fallback for non-SEC / ambiguous names (e.g. foreign listings, brand names)
    # Strip prompt boilerplate verbs first
    search_query = re.sub(
        r"\b(research|analyze|evaluate|assess|compare|check|investigate|deep dive|report on|what is|outlook for)\b",
        " ",
        q_clean,
        flags=re.IGNORECASE,
    )
    search_query = re.sub(r"\s+", " ", search_query).strip()[:80] or q_clean[:80]
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
            r = await client.get(
                "https://query1.finance.yahoo.com/v1/finance/search",
                params={"q": search_query, "quotesCount": 5, "newsCount": 0},
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
            )
            if r.status_code == 200:
                quotes = r.json().get("quotes", [])
                for q in quotes:
                    if q.get("quoteType") in ("EQUITY", "ETF") and q.get("symbol"):
                        sym = str(q["symbol"]).upper()
                        sec_info = sym_map.get(sym, {})
                        return {
                            "ticker": sym,
                            "cik": sec_info.get("cik"),
                            "company_name": sec_info.get("title") or q.get("longname") or q.get("shortname") or sym,
                            "resolution_method": "yahoo_search",
                        }
    except Exception as exc:
        logger.warning(f"Yahoo ticker search fallback failed: {exc}")

    # 5. Last-resort single non-stopword uppercase symbol (e.g., unit tests passing synthetic ticker)
    for tok in upper_tokens:
        if tok not in NON_TICKER_STOPWORDS and len(tok) >= 2:
            return {
                "ticker": tok,
                "cik": None,
                "company_name": tok,
                "resolution_method": "raw_uppercase_token",
            }

    return {
        "ticker": None,
        "cik": None,
        "company_name": None,
        "resolution_method": "unresolved",
    }


def _to_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        return float(Decimal(str(val)))
    except (InvalidOperation, ValueError, TypeError):
        return None


def _parse_date(d: Optional[str]) -> Optional[date]:
    if not d:
        return None
    try:
        return date.fromisoformat(d[:10])
    except ValueError:
        return None


def _span_days(start: Optional[str], end: Optional[str]) -> Optional[int]:
    d1, d2 = _parse_date(start), _parse_date(end)
    if not d1 or not d2:
        return None
    return (d2 - d1).days


def _collect_observations(
    facts_root: Dict[str, Any],
    tag_candidates: List[str],
    unit_key: str = "USD",
    allowed_forms: Tuple[str, ...] = ("10-K", "10-Q", "20-F"),
) -> List[Dict[str, Any]]:
    """
    Collects and deduplicates XBRL observations across multiple candidate tags
    across us-gaap / dei / ifrs-full taxonomies.
    """
    all_rows: List[Dict[str, Any]] = []
    for taxonomy in ("us-gaap", "dei", "ifrs-full"):
        tax_dict = facts_root.get(taxonomy, {})
        for priority_idx, tag in enumerate(tag_candidates):
            node = tax_dict.get(tag)
            if not node:
                continue
            units = node.get("units", {})
            rows = units.get(unit_key)
            if not rows and unit_key == "USD":
                # Accept USD/shares or single unit only if caller asked explicitly
                rows = []
            for row in rows or []:
                form = row.get("form", "")
                if form not in allowed_forms:
                    continue
                val = _to_float(row.get("val"))
                end = row.get("end")
                if val is None or not end:
                    continue
                start = row.get("start")
                filed = row.get("filed", "")
                all_rows.append({
                    "tag": tag,
                    "priority": priority_idx,
                    "form": form,
                    "fy": row.get("fy"),
                    "fp": row.get("fp"),
                    "start": start,
                    "end": end,
                    "days": _span_days(start, end),
                    "filed": filed,
                    "val": val,
                })

    # Deduplicate same (start, end, form) keeping newest filed, then earliest priority tag
    best_by_period: Dict[Tuple[Optional[str], str, str], Dict[str, Any]] = {}
    for item in all_rows:
        key = (item["start"], item["end"], item["form"])
        cur = best_by_period.get(key)
        if not cur or (item["filed"], -item["priority"]) > (cur["filed"], -cur["priority"]):
            best_by_period[key] = item

    return sorted(best_by_period.values(), key=lambda x: (x["end"], x["filed"]))


def _extract_flow_series(obs: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Extracts cleanly separated Annual (10-K/20-F), Standalone Quarterly, YTD, and derived TTM figures.
    """
    if not obs:
        return {}

    annuals = [
        o for o in obs
        if o["form"] in ("10-K", "20-F") and o["days"] is not None and 330 <= o["days"] <= 385
    ]
    quarters = [
        o for o in obs
        if o["days"] is not None and 70 <= o["days"] <= 110
    ]
    ytds = [
        o for o in obs
        if o["form"] == "10-Q" and o["days"] is not None and 70 <= o["days"] <= 295
    ]

    # Deduplicate same end-date picking newest filing
    def _latest_unique_by_end(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        by_end: Dict[str, Dict[str, Any]] = {}
        for it in items:
            prev = by_end.get(it["end"])
            if not prev or (it["filed"], -it["priority"]) > (prev["filed"], -prev["priority"]):
                by_end[it["end"]] = it
        return sorted(by_end.values(), key=lambda x: x["end"])

    annuals_u = _latest_unique_by_end(annuals)
    quarters_u = _latest_unique_by_end(quarters)
    ytds_u = _latest_unique_by_end(ytds)

    latest_fy = annuals_u[-1] if annuals_u else None
    prior_fy = annuals_u[-2] if len(annuals_u) >= 2 else None
    fy_2_ago = annuals_u[-3] if len(annuals_u) >= 3 else None

    latest_q = quarters_u[-1] if quarters_u else None
    prior_year_q = None
    if latest_q:
        lq_end = _parse_date(latest_q["end"])
        for q in reversed(quarters_u[:-1]):
            q_end = _parse_date(q["end"])
            if lq_end and q_end and 340 <= (lq_end - q_end).days <= 390:
                prior_year_q = q
                break

    # Compute TTM if a 10-Q exists newer than latest_fy
    ttm = None
    ttm_method = None
    if latest_fy:
        fy_end = _parse_date(latest_fy["end"])
        newer_ytds = [y for y in ytds_u if _parse_date(y["end"]) and fy_end and _parse_date(y["end"]) > fy_end]
        if newer_ytds:
            cur_ytd = newer_ytds[-1]
            cur_end = _parse_date(cur_ytd["end"])
            cur_days = cur_ytd["days"] or 0
            # Match prior-year YTD with ~1y earlier end and similar span
            matching_prior = None
            for y in reversed(ytds_u):
                y_end = _parse_date(y["end"])
                if not y_end or not cur_end:
                    continue
                if 340 <= (cur_end - y_end).days <= 390 and abs((y["days"] or 0) - cur_days) <= 20:
                    matching_prior = y
                    break
            if matching_prior:
                ttm = {
                    "val": latest_fy["val"] + cur_ytd["val"] - matching_prior["val"],
                    "end": cur_ytd["end"],
                    "filed": cur_ytd["filed"],
                    "form": f"TTM ({latest_fy['form']} FY + YTD - Prior YTD)",
                    "base_fy_end": latest_fy["end"],
                    "ytd_end": cur_ytd["end"],
                    "ytd_days": cur_days,
                }
                ttm_method = "fy_plus_ytd_minus_prior_ytd"
        elif not ttm:
            ttm = {
                "val": latest_fy["val"],
                "end": latest_fy["end"],
                "filed": latest_fy["filed"],
                "form": f"TTM (= {latest_fy['form']} FY)",
                "base_fy_end": latest_fy["end"],
                "ytd_end": latest_fy["end"],
                "ytd_days": latest_fy["days"],
            }
            ttm_method = "latest_fy"
    elif len(quarters_u) >= 4:
        last4 = quarters_u[-4:]
        total_days = sum((q["days"] or 0) for q in last4)
        if 340 <= total_days <= 390:
            ttm = {
                "val": sum(q["val"] for q in last4),
                "end": last4[-1]["end"],
                "filed": last4[-1]["filed"],
                "form": "TTM (Sum of 4 Quarters)",
            }
            ttm_method = "sum_4q"

    fy_yoy = None
    if latest_fy and prior_fy and prior_fy["val"] and abs(prior_fy["val"]) > 0:
        fy_yoy = (latest_fy["val"] - prior_fy["val"]) / abs(prior_fy["val"])

    q_yoy = None
    if latest_q and prior_year_q and prior_year_q["val"] and abs(prior_year_q["val"]) > 0:
        q_yoy = (latest_q["val"] - prior_year_q["val"]) / abs(prior_year_q["val"])

    return {
        "latest_fy": latest_fy,
        "prior_fy": prior_fy,
        "fy_2_ago": fy_2_ago,
        "fy_yoy": fy_yoy,
        "latest_q": latest_q,
        "prior_year_q": prior_year_q,
        "q_yoy": q_yoy,
        "ttm": ttm,
        "ttm_method": ttm_method,
        "latest_ytd": ytds_u[-1] if ytds_u else None,
    }


def _extract_latest_instant(obs: List[Dict[str, Any]], as_of_cutoff: Optional[str] = None) -> Optional[Dict[str, Any]]:
    valid = [o for o in obs if o["days"] is None]
    if as_of_cutoff:
        filtered = [o for o in valid if o["end"] == as_of_cutoff]
        if filtered:
            valid = filtered
    if not valid:
        return None
    valid.sort(key=lambda x: (x["end"], x["filed"], -x["priority"]))
    return valid[-1]


def _extract_8k_excerpt(raw_html: str) -> str:
    """Strips iXBRL headers and HTML markup to extract meaningful Form 8-K item disclosures."""
    # Remove hidden XBRL header elements if present
    cleaned = re.sub(r"<ix:header>.*?</ix:header>", " ", raw_html, flags=re.DOTALL | re.IGNORECASE)
    cleaned = re.sub(r"<script.*?</script>|<style.*?</style>", " ", cleaned, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", cleaned)
    text = html.unescape(re.sub(r"\s+", " ", text)).strip()

    # Jump to first substantive "Item X.XX" section when present
    item_match = re.search(r"\bItem\s+\d+\.\d{2}\b", text, flags=re.IGNORECASE)
    if item_match:
        return text[item_match.start() : item_match.start() + 900].strip()
    return text[:900].strip()


async def fetch_sec_company_profile_and_filings(
    cik: str,
    ticker: str,
    timeout: float = 12.0,
) -> Dict[str, Any]:
    """
    Retrieves live SEC EDGAR submissions, industry classification, recent 10-K/10-Q/8-K/NT filings,
    timeliness warnings, and extracts body excerpts from the newest 8-K filings.
    """
    cache_key = f"sec:submissions:{cik}:v2"
    cached = await cache_get_json(cache_key)
    if cached:
        return cached

    sub_url = f"https://data.sec.gov/submissions/CIK{cik}.json"
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
        sub = await _sec_get_json(client, sub_url)
        if not sub:
            return {"error": f"Failed to retrieve SEC submissions for CIK {cik}", "cik": cik}

        rec = sub.get("filings", {}).get("recent", {})
        forms = rec.get("form", [])
        filing_dates = rec.get("filingDate", [])
        report_dates = rec.get("reportDate", [])
        acc_nums = rec.get("accessionNumber", [])
        primary_docs = rec.get("primaryDocument", [])
        primary_descs = rec.get("primaryDocDescription", [])
        items_list = rec.get("items", [])

        cik_int = str(int(cik))
        filings: List[Dict[str, Any]] = []
        recent_8k_targets: List[Dict[str, Any]] = []
        nt_notices: List[Dict[str, Any]] = []
        latest_periodic_filing: Optional[Dict[str, Any]] = None

        for i, form in enumerate(forms):
            if form not in ("10-K", "10-Q", "8-K", "20-F", "NT 10-Q", "NT 10-K", "DEF 14A"):
                continue
            acc = acc_nums[i] if i < len(acc_nums) else ""
            acc_nodash = acc.replace("-", "")
            doc = primary_docs[i] if i < len(primary_docs) else ""
            fdate = filing_dates[i] if i < len(filing_dates) else ""
            rdate = report_dates[i] if i < len(report_dates) else ""
            desc = primary_descs[i] if i < len(primary_descs) else form
            items_val = items_list[i] if i < len(items_list) else ""
            doc_url = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/{doc}" if acc_nodash and doc else ""

            row = {
                "form": form,
                "filing_date": fdate,
                "report_date": rdate,
                "accession_number": acc,
                "description": desc or form,
                "items": items_val,
                "url": doc_url,
            }
            if len(filings) < 12:
                filings.append(row)
            if form in ("10-K", "10-Q", "20-F") and latest_periodic_filing is None:
                latest_periodic_filing = row
            if form in ("NT 10-Q", "NT 10-K"):
                nt_notices.append(row)
            if form == "8-K" and doc_url and len(recent_8k_targets) < 2:
                recent_8k_targets.append(row)

        # Fetch up to 2 most recent 8-K bodies in parallel for factual material-event provenance
        eight_k_excerpts: List[Dict[str, Any]] = []
        if recent_8k_targets:
            async def _fetch_8k(entry: Dict[str, Any]) -> Dict[str, Any]:
                try:
                    resp = await client.get(entry["url"], headers=SEC_HEADERS)
                    if resp.status_code == 200:
                        snippet = _extract_8k_excerpt(resp.text)
                        return {**entry, "excerpt": snippet}
                except Exception as exc:
                    logger.debug(f"Failed 8-K text fetch {entry['url']}: {exc}")
                return {**entry, "excerpt": ""}

            eight_k_excerpts = list(await asyncio.gather(*[_fetch_8k(t) for t in recent_8k_targets]))

    # Filing timeliness check
    timeliness_warning: Optional[str] = None
    today = datetime.now(timezone.utc).date()
    if nt_notices:
        newest_nt = nt_notices[0]
        nt_dt = _parse_date(newest_nt.get("filing_date"))
        if nt_dt and (today - nt_dt).days <= 180:
            timeliness_warning = f"SEC Late Filing Notice ({newest_nt['form']}) filed on {newest_nt['filing_date']}."
    if latest_periodic_filing:
        lp_dt = _parse_date(latest_periodic_filing.get("filing_date"))
        if lp_dt and (today - lp_dt).days > 125:
            age = (today - lp_dt).days
            gap_msg = (
                f"Latest periodic SEC filing ({latest_periodic_filing['form']} for period ended "
                f"{latest_periodic_filing.get('report_date')}) was filed {age} days ago on "
                f"{latest_periodic_filing.get('filing_date')}, exceeding normal ~90-105 day quarterly cadence."
            )
            timeliness_warning = f"{timeliness_warning} {gap_msg}".strip() if timeliness_warning else gap_msg

    result = {
        "ticker": ticker.upper(),
        "cik": cik,
        "entity_name": sub.get("name"),
        "sic": sub.get("sic"),
        "sic_description": sub.get("sicDescription"),
        "fiscal_year_end": sub.get("fiscalYearEnd"),
        "exchanges": sub.get("exchanges", []),
        "submissions_url": f"https://www.sec.gov/edgar/browse/?CIK={cik}",
        "latest_periodic_filing": latest_periodic_filing,
        "timeliness_warning": timeliness_warning,
        "nt_notices": nt_notices[:3],
        "recent_filings": filings,
        "recent_8k_excerpts": eight_k_excerpts,
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }
    await cache_set_json(cache_key, result, ttl_seconds=3600)
    return result


async def fetch_sec_xbrl_financials(cik: str, ticker: str, timeout: float = 15.0) -> Dict[str, Any]:
    """
    Retrieves and parses official SEC EDGAR XBRL companyfacts into multi-period financials
    with strict FY / Quarterly / TTM / Balance-Sheet period attribution.
    """
    cache_key = f"sec:xbrl_summary:{cik}:v2"
    cached = await cache_get_json(cache_key)
    if cached:
        return cached

    url = f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json"
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
        raw = await _sec_get_json(client, url)
    if not raw or "facts" not in raw:
        return {"error": f"No SEC XBRL companyfacts returned for CIK {cik}", "cik": cik}

    facts_root = raw["facts"]

    rev_s = _extract_flow_series(_collect_observations(facts_root, REVENUE_TAGS))
    gp_s = _extract_flow_series(_collect_observations(facts_root, GROSS_PROFIT_TAGS))
    cor_s = _extract_flow_series(_collect_observations(facts_root, COST_OF_REVENUE_TAGS))
    op_s = _extract_flow_series(_collect_observations(facts_root, OPERATING_INCOME_TAGS))
    ni_s = _extract_flow_series(_collect_observations(facts_root, NET_INCOME_TAGS))
    rd_s = _extract_flow_series(_collect_observations(facts_root, RD_TAGS))
    ocf_s = _extract_flow_series(_collect_observations(facts_root, OCF_TAGS))
    capex_s = _extract_flow_series(_collect_observations(facts_root, CAPEX_TAGS))
    da_s = _extract_flow_series(_collect_observations(facts_root, DA_TAGS))
    buyback_s = _extract_flow_series(_collect_observations(facts_root, BUYBACK_TAGS))
    eps_s = _extract_flow_series(_collect_observations(facts_root, EPS_DILUTED_TAGS, unit_key="USD/shares"))

    # Balance sheet (instant) grounded on latest financial statement end date
    cash_obs = _collect_observations(facts_root, CASH_TAGS)
    comb_cash_obs = _collect_observations(facts_root, COMBINED_CASH_TAGS)
    sti_obs = _collect_observations(facts_root, SHORT_TERM_INVESTMENT_TAGS)
    debt_total_obs = _collect_observations(facts_root, TOTAL_LONG_DEBT_TAGS)
    debt_noncur_obs = _collect_observations(facts_root, LONG_TERM_DEBT_NONCURRENT_TAGS)
    debt_cur_obs = _collect_observations(facts_root, CURRENT_DEBT_TAGS)
    equity_obs = _collect_observations(facts_root, EQUITY_TAGS)
    shares_out_obs = _collect_observations(facts_root, OUTSTANDING_SHARES_TAGS, unit_key="shares")
    diluted_shares_obs = _collect_observations(facts_root, DILUTED_SHARES_TAGS, unit_key="shares")

    bs_as_of = None
    for candidate in (cash_obs, equity_obs, debt_total_obs, debt_noncur_obs):
        inst = _extract_latest_instant(candidate)
        if inst and (not bs_as_of or inst["end"] > bs_as_of):
            bs_as_of = inst["end"]

    cash_only = _extract_latest_instant(cash_obs, bs_as_of)
    comb_cash = _extract_latest_instant(comb_cash_obs, bs_as_of)
    sti_same_date = _extract_latest_instant(sti_obs, bs_as_of)

    if comb_cash:
        total_cash_usd = comb_cash["val"]
        cash_note = f"{comb_cash['tag']} as of {comb_cash['end']}"
    elif cash_only and sti_same_date:
        total_cash_usd = cash_only["val"] + sti_same_date["val"]
        cash_note = f"Cash + Short-Term Marketable Securities as of {cash_only['end']}"
    elif cash_only:
        total_cash_usd = cash_only["val"]
        cash_note = f"Cash & Equivalents as of {cash_only['end']}"
    else:
        total_cash_usd = None
        cash_note = "Unavailable"

    debt_tot = _extract_latest_instant(debt_total_obs, bs_as_of)
    debt_nc = _extract_latest_instant(debt_noncur_obs, bs_as_of)
    debt_c = _extract_latest_instant(debt_cur_obs, bs_as_of)
    if debt_tot:
        total_debt_usd = debt_tot["val"]
    elif debt_nc or debt_c:
        total_debt_usd = (debt_nc["val"] if debt_nc else 0.0) + (debt_c["val"] if debt_c else 0.0)
    else:
        total_debt_usd = None

    equity_inst = _extract_latest_instant(equity_obs, bs_as_of)
    equity_usd = equity_inst["val"] if equity_inst else None

    shares_inst = _extract_latest_instant(shares_out_obs)
    diluted_q_shares = _extract_flow_series(diluted_shares_obs).get("latest_q") or _extract_flow_series(diluted_shares_obs).get("latest_fy")
    share_count = (
        shares_inst["val"]
        if shares_inst
        else (diluted_q_shares["val"] if diluted_q_shares else None)
    )

    def _b(val: Optional[float]) -> Optional[float]:
        return round(val / 1e9, 3) if val is not None else None

    def _pct(num: Optional[float], den: Optional[float]) -> Optional[float]:
        if num is None or den is None or den == 0:
            return None
        return round(num / den, 4)

    def _node_val(series: Dict[str, Any], key: str) -> Optional[float]:
        node = series.get(key)
        return node["val"] if node else None

    # Derive Gross Profit from Revenue - CostOfRevenue when GrossProfit tag omitted (e.g., some banks/industrials)
    ttm_rev = _node_val(rev_s, "ttm")
    ttm_gp = _node_val(gp_s, "ttm")
    if ttm_gp is None and ttm_rev is not None and _node_val(cor_s, "ttm") is not None:
        ttm_gp = ttm_rev - _node_val(cor_s, "ttm")

    fy_rev = _node_val(rev_s, "latest_fy")
    fy_gp = _node_val(gp_s, "latest_fy")
    if fy_gp is None and fy_rev is not None and _node_val(cor_s, "latest_fy") is not None:
        fy_gp = fy_rev - _node_val(cor_s, "latest_fy")

    q_rev = _node_val(rev_s, "latest_q")
    q_gp = _node_val(gp_s, "latest_q")
    if q_gp is None and q_rev is not None and _node_val(cor_s, "latest_q") is not None:
        q_gp = q_rev - _node_val(cor_s, "latest_q")

    ttm_ocf = _node_val(ocf_s, "ttm")
    ttm_capex = _node_val(capex_s, "ttm")
    ttm_fcf = (ttm_ocf - abs(ttm_capex)) if (ttm_ocf is not None and ttm_capex is not None) else ttm_ocf

    fy_ocf = _node_val(ocf_s, "latest_fy")
    fy_capex = _node_val(capex_s, "latest_fy")
    fy_fcf = (fy_ocf - abs(fy_capex)) if (fy_ocf is not None and fy_capex is not None) else fy_ocf

    ttm_opinc = _node_val(op_s, "ttm")
    ttm_da = _node_val(da_s, "ttm")
    ttm_ebitda = (ttm_opinc + abs(ttm_da)) if (ttm_opinc is not None and ttm_da is not None) else None

    ttm_ni = _node_val(ni_s, "ttm")
    fy_ni = _node_val(ni_s, "latest_fy")
    q_ni = _node_val(ni_s, "latest_q")

    debt_to_equity = (
        round(total_debt_usd / equity_usd, 3)
        if (total_debt_usd is not None and equity_usd is not None and equity_usd > 0)
        else None
    )

    # Check completeness
    has_core_fundamentals = ttm_rev is not None and (ttm_ni is not None or ttm_ocf is not None)
    xbrl_url = f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json"

    rev_fy_node = rev_s.get("latest_fy")
    rev_q_node = rev_s.get("latest_q")
    rev_ttm_node = rev_s.get("ttm")

    summary = {
        "ticker": ticker.upper(),
        "cik": cik,
        "has_core_fundamentals": has_core_fundamentals,
        "source_url": xbrl_url,
        "balance_sheet_as_of": bs_as_of,
        "periods": {
            "latest_fy": {
                "fy": rev_fy_node.get("fy") if rev_fy_node else None,
                "end": rev_fy_node.get("end") if rev_fy_node else None,
                "filed": rev_fy_node.get("filed") if rev_fy_node else None,
                "form": rev_fy_node.get("form") if rev_fy_node else None,
                "revenue_b": _b(fy_rev),
                "prior_fy_revenue_b": _b(_node_val(rev_s, "prior_fy")),
                "revenue_growth_yoy": round(rev_s["fy_yoy"], 4) if rev_s.get("fy_yoy") is not None else None,
                "gross_profit_b": _b(fy_gp),
                "gross_margin_pct": _pct(fy_gp, fy_rev),
                "operating_income_b": _b(_node_val(op_s, "latest_fy")),
                "operating_margin_pct": _pct(_node_val(op_s, "latest_fy"), fy_rev),
                "net_income_b": _b(fy_ni),
                "net_margin_pct": _pct(fy_ni, fy_rev),
                "operating_cash_flow_b": _b(fy_ocf),
                "capex_b": _b(fy_capex),
                "free_cash_flow_b": _b(fy_fcf),
                "eps_diluted": round(eps_s["latest_fy"]["val"], 2) if eps_s.get("latest_fy") else None,
            },
            "latest_quarter": {
                "fy": rev_q_node.get("fy") if rev_q_node else None,
                "fp": rev_q_node.get("fp") if rev_q_node else None,
                "start": rev_q_node.get("start") if rev_q_node else None,
                "end": rev_q_node.get("end") if rev_q_node else None,
                "filed": rev_q_node.get("filed") if rev_q_node else None,
                "form": rev_q_node.get("form") if rev_q_node else None,
                "revenue_b": _b(q_rev),
                "prior_year_q_revenue_b": _b(_node_val(rev_s, "prior_year_q")),
                "revenue_growth_yoy": round(rev_s["q_yoy"], 4) if rev_s.get("q_yoy") is not None else None,
                "gross_margin_pct": _pct(q_gp, q_rev),
                "operating_income_b": _b(_node_val(op_s, "latest_q")),
                "operating_margin_pct": _pct(_node_val(op_s, "latest_q"), q_rev),
                "net_income_b": _b(q_ni),
                "rd_expense_b": _b(_node_val(rd_s, "latest_q")),
                "eps_diluted": round(eps_s["latest_q"]["val"], 2) if eps_s.get("latest_q") else None,
            },
            "ttm": {
                "end": rev_ttm_node.get("end") if rev_ttm_node else None,
                "method": rev_s.get("ttm_method"),
                "label": rev_ttm_node.get("form") if rev_ttm_node else None,
                "revenue_b": _b(ttm_rev),
                "gross_margin_pct": _pct(ttm_gp, ttm_rev),
                "operating_income_b": _b(ttm_opinc),
                "operating_margin_pct": _pct(ttm_opinc, ttm_rev),
                "ebitda_b": _b(ttm_ebitda),
                "net_income_b": _b(ttm_ni),
                "operating_cash_flow_b": _b(ttm_ocf),
                "capex_b": _b(ttm_capex),
                "free_cash_flow_b": _b(ttm_fcf),
                "fcf_includes_capex_deduction": ttm_capex is not None,
                "fcf_margin_pct": _pct(ttm_fcf, ttm_rev),
                "buybacks_b": _b(_node_val(buyback_s, "ttm")),
                "eps_diluted": round(eps_s["ttm"]["val"], 2) if eps_s.get("ttm") else None,
            },
        },
        "balance_sheet": {
            "as_of": bs_as_of,
            "cash_and_equivalents_b": _b(cash_only["val"]) if cash_only else None,
            "total_cash_and_st_investments_b": _b(total_cash_usd),
            "cash_note": cash_note,
            "total_debt_b": _b(total_debt_usd),
            "net_cash_b": _b(total_cash_usd - total_debt_usd)
            if (total_cash_usd is not None and total_debt_usd is not None)
            else None,
            "stockholders_equity_b": _b(equity_usd),
            "debt_to_equity": debt_to_equity,
            "shares_outstanding_b": _b(share_count),
            "shares_as_of": shares_inst["end"] if shares_inst else None,
        },
        "content_hash": hashlib.sha256(f"{cik}:{rev_ttm_node}:{bs_as_of}".encode()).hexdigest()[:16],
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }

    await cache_set_json(cache_key, summary, ttl_seconds=10800)
    return summary
