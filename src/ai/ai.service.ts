import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { DashboardService } from '../dashboard/dashboard.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Insight = { label: string; value: string; tone?: 'good' | 'warn' | 'neutral' };
type Result = { summary: string; insights: Insight[]; source: string; model: string | null; configured: boolean; fingerprint: string; cached: boolean };

const CONTEXTS = ['dashboard', 'accounts', 'transactions', 'budgets', 'assets-liabilities', 'accounting', 'reports'] as const;
type Ctx = typeof CONTEXTS[number];

export type ParsedTransaction = {
  amount: number | null;
  date: string | null;
  accountId: string | null;
  toAccountId: string | null;
  chartAccountId: string | null;
  categoryId: string | null; // legacy alias
  description: string | null;
  note: string | null;
  confidence: number;
  source: 'groq' | 'fallback';
};

@Injectable()
export class AiService {
  constructor(
    private readonly config: ConfigService,
    private readonly dashboard: DashboardService,
    private readonly prisma: PrismaService,
  ) {}

  async analyze(userId: string, context: string, localeHint?: 'en' | 'id'): Promise<Result> {
    const ctx = (CONTEXTS.includes(context as any) ? context : 'dashboard') as Ctx;
    const [dash, user] = await Promise.all([
      this.dashboard.get(userId),
      this.prisma.user.findUnique({ where: { id: userId }, select: { locale: true, baseCurrency: true } }),
    ]);
    const locale = (localeHint === 'id' || localeHint === 'en' ? localeHint : (user?.locale === 'id' ? 'id' : 'en')) as 'id' | 'en';
    const currency = String(user?.baseCurrency || 'IDR').toUpperCase();
    const snapshot = this.snapshot(dash as any);
    const fingerprint = this.fingerprint(snapshot, currency);

    const cached = await (this.prisma as any).aiInsight.findUnique({
      where: { userId_context_locale: { userId, context: ctx, locale } },
    }).catch(() => null);

    if (cached && cached.fingerprint === fingerprint && cached.currency === currency) {
      return {
        summary: cached.summary,
        insights: (cached.insights as Insight[]) || [],
        source: cached.source || 'cache',
        model: cached.model || null,
        configured: Boolean((this.config.get<string>('GROQ_API_KEY') || '').trim()),
        fingerprint,
        cached: true,
      };
    }

    const all = await this.generateAll(snapshot, { locale, currency, fingerprint });
    await this.storeAll(userId, locale, currency, fingerprint, all).catch(() => null);

    const pick = all[ctx] || this.fallback(snapshot, { locale, currency, context: ctx });
    const meta = all.__meta || { source: 'fallback', model: null, configured: false };
    return { ...pick, ...meta, fingerprint, cached: false };
  }

  async parseTransaction(userId: string, input: { text: string; type: 'INCOME' | 'EXPENSE' | 'TRANSFER'; localeHint?: 'en' | 'id' }): Promise<ParsedTransaction> {
    const [dash, user] = await Promise.all([
      this.dashboard.get(userId),
      this.prisma.user.findUnique({ where: { id: userId }, select: { locale: true, baseCurrency: true } }),
    ]);
    const locale = (input.localeHint === 'id' || input.localeHint === 'en' ? input.localeHint : (user?.locale === 'id' ? 'id' : 'en')) as 'id' | 'en';
    const currency = String(user?.baseCurrency || 'IDR').toUpperCase();
    const accounts = (((dash as any).chartAccounts || []).filter((a: any) => a.type === 'ASSET' && (a.isPaymentAccount === true || a.isPaymentAccount === undefined))
      .map((a: any) => ({ id: String(a.id), name: String(a.name) })));
    const chartAccounts = ((dash as any).chartAccounts || ((dash as any).categories || []))
      .filter((c: any) => (c.type === input.type) || (c.kind === input.type))
      .map((c: any) => ({ id: String(c.id), name: String(c.name), type: c.type || c.kind }));
    const categories = chartAccounts; // legacy name
    const fallback = this.fallbackParse(input.text, input.type, accounts, categories, currency);

    const apiKey = (this.config.get<string>('GROQ_API_KEY') || '').trim();
    if (!apiKey) return { ...fallback, source: 'fallback' };

    const model = (this.config.get<string>('GROQ_MODEL') || 'openai/gpt-oss-20b').trim();
    const system = locale === 'id'
      ? 'Ekstrak data transaksi dari teks. Jawab HANYA JSON valid: {"amount":number|null,"date":"YYYY-MM-DD"|null,"accountName":string|null,"toAccountName":string|null,"categoryName":string|null,"description":string|null,"note":string|null,"confidence":number}. Pilih accountName/categoryName/toAccountName hanya dari daftar yang diberikan (atau null). categoryName berarti nama akun COA (Chart of Accounts). Jangan mengarang. amount angka positif tanpa simbol. Gunakan tahun 2026 jika tahun tidak disebut.'
      : 'Extract transaction data from text. Reply with ONLY valid JSON: {"amount":number|null,"date":"YYYY-MM-DD"|null,"accountName":string|null,"toAccountName":string|null,"categoryName":string|null,"description":string|null,"note":string|null,"confidence":number}. Choose accountName/categoryName/toAccountName only from provided lists (or null). categoryName means COA (Chart of Accounts) account name. Do not invent. amount is a positive number without symbols. Use year 2026 if year is missing.';

    const prompt = {
      locale,
      currency,
      type: input.type,
      today: new Date().toISOString().slice(0, 10),
      paymentAccounts: accounts.map((a: any) => a.name),
      chartAccounts: categories.map((c: any) => c.name),
      text: input.text,
    };

    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: JSON.stringify(prompt) },
          ],
        }),
      });
      if (!res.ok) return { ...fallback, source: 'fallback' };
      const json: any = await res.json();
      const content = json?.choices?.[0]?.message?.content;
      const parsed = typeof content === 'string' ? JSON.parse(content) : content;
      return this.normalizeParsed(parsed, fallback, accounts, categories, input.type);
    } catch {
      return { ...fallback, source: 'fallback' };
    }
  }

  private normalizeParsed(parsed: any, fallback: ParsedTransaction, accounts: { id: string; name: string }[], categories: { id: string; name: string }[], type: string): ParsedTransaction {
    const pickId = (name: any, list: { id: string; name: string }[]) => {
      if (typeof name !== 'string' || !name.trim()) return null;
      const n = name.trim().toLowerCase();
      const exact = list.find((x) => x.name.toLowerCase() === n);
      if (exact) return exact.id;
      const partial = list.find((x) => n.includes(x.name.toLowerCase()) || x.name.toLowerCase().includes(n));
      return partial?.id ?? null;
    };
    const amountRaw = typeof parsed?.amount === 'number' ? parsed.amount : (typeof parsed?.amount === 'string' ? Number(parsed.amount.replace(/[^\d.-]/g, '')) : null);
    const amount = amountRaw != null && Number.isFinite(amountRaw) && amountRaw > 0 ? Math.abs(amountRaw) : fallback.amount;
    const date = typeof parsed?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : fallback.date;
    const accountId = pickId(parsed?.accountName, accounts) ?? fallback.accountId;
    const toAccountIdRaw = pickId(parsed?.toAccountName, accounts);
    const toAccountId = type === 'TRANSFER' ? (toAccountIdRaw && toAccountIdRaw !== accountId ? toAccountIdRaw : fallback.toAccountId) : null;
    const chartAccountId = type !== 'TRANSFER' ? (pickId(parsed?.categoryName ?? parsed?.chartAccountName, categories) ?? fallback.chartAccountId ?? fallback.categoryId) : null;
    const description = typeof parsed?.description === 'string' && parsed.description.trim() ? parsed.description.trim().slice(0, 120) : fallback.description;
    const note = typeof parsed?.note === 'string' && parsed.note.trim() ? parsed.note.trim().slice(0, 200) : fallback.note;
    const confidence = typeof parsed?.confidence === 'number' && parsed.confidence >= 0 && parsed.confidence <= 1 ? parsed.confidence : fallback.confidence;
    return { amount, date, accountId, toAccountId, chartAccountId, categoryId: chartAccountId, description, note, confidence, source: 'groq' };
  }

  private fallbackParse(text: string, type: 'INCOME' | 'EXPENSE' | 'TRANSFER', accounts: { id: string; name: string }[], categories: { id: string; name: string }[], _currency: string): ParsedTransaction {
    const lower = ` ${text.toLowerCase()} `;
    const findId = (list: { id: string; name: string }[]) => {
      const found = list.find((x) => lower.includes(` ${x.name.toLowerCase()} `) || lower.includes(x.name.toLowerCase()));
      return found?.id ?? null;
    };
    const chartAccountId = type !== 'TRANSFER' ? findId(categories) : null;
    const matchedAccounts = accounts.filter((x) => lower.includes(x.name.toLowerCase()));
    const accountId = matchedAccounts[0]?.id ?? null;
    const toAccountId = type === 'TRANSFER' ? (matchedAccounts[1]?.id ?? null) : null;

    const cleaned = text.replace(/(\d)[.,](\d{3})/g, '$1$2');
    const money = cleaned.match(/(\d+(?:[.,]\d+)?)(\s*(k|rb|ribu|jt|juta|m))?/i);
    let amount: number | null = null;
    if (money) {
      const base = Number(money[1].replace(',', '.'));
      const unit = (money[3] || '').toLowerCase();
      const mult = unit === 'k' || unit === 'rb' || unit === 'ribu' ? 1000 : unit === 'jt' || unit === 'juta' || unit === 'm' ? 1000000 : 1;
      if (Number.isFinite(base)) amount = Math.round(base * mult);
    }

    const iso = text.match(/(20\d{2})[-/](\d{1,2})[-/](\d{1,2})/);
    const dmy = text.match(/(\d{1,2})[-/](\d{1,2})(?:[-/](20\d{2}))?/);
    let date: string | null = null;
    if (iso) date = `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
    else if (dmy) date = `${dmy[3] || new Date().getFullYear()}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    else if (/hari ini|today/i.test(text)) date = new Date().toISOString().slice(0, 10);

    const description = text.trim().slice(0, 120) || null;
    return { amount, date, accountId, toAccountId, chartAccountId, categoryId: chartAccountId, description, note: null, confidence: 0.35, source: 'fallback' };
  }

  private async storeAll(userId: string, locale: 'id' | 'en', currency: string, fingerprint: string, all: Record<string, any>) {
    const meta = all.__meta || { source: 'fallback', model: null };
    for (const context of CONTEXTS) {
      const item = all[context] || null;
      if (!item) continue;
      await (this.prisma as any).aiInsight.upsert({
        where: { userId_context_locale: { userId, context, locale } },
        create: { userId, context, locale, currency, fingerprint, summary: item.summary, insights: item.insights as any, source: meta.source, model: meta.model },
        update: { currency, fingerprint, summary: item.summary, insights: item.insights as any, source: meta.source, model: meta.model },
      }).catch(() => null);
    }
  }

  private snapshot(d: any) {
    const k = d?.kpis || {};
    const totalIncome = Number(k.totalIncome || 0);
    const totalExpense = Number(k.totalExpense || 0);
    const net = Number(k.netIncome || 0);
    return {
      kpis: {
        totalIncome,
        totalExpense,
        netIncome: net,
        netWorth: Number(k.netWorth || 0),
        cashBank: Number(k.cashBank || 0),
        totalAssets: Number(k.totalAssets || 0),
        totalLiabilities: Number(k.totalLiabilities || 0),
        savingsRate: totalIncome > 0 ? Math.round((net / totalIncome) * 100) : 0,
      },
      counts: {
        accounts: (d?.accounts || []).length,
        transactions: (d?.transactions || []).length,
        budgets: (d?.budgets || []).length,
        assets: (d?.assets || []).length,
        liabilities: (d?.liabilities || []).length,
      },
      topExpenses: (d?.expenseBreakdown || []).slice(0, 5).map((x: any) => ({ label: x.label, amount: Number(x.amount || 0), sharePct: Number(x.value || 0) })),
      budgets: (d?.budgets || []).slice(0, 6).map((b: any) => ({ category: b.category, budget: Number(b.budget || b.amount || 0), spent: Number(b.spent || 0) })),
      upcomingPayments: (d?.upcomingPayments || []).slice(0, 5).map((p: any) => ({ name: p.name, amount: Number(p.amount || 0), dueDate: p.dueDate || p.due || null })),
      recent: (d?.recentTransactions || []).slice(0, 5).map((t: any) => ({ date: t.date, type: t.type, amount: Number(t.amount || 0), category: t.category, description: t.description })),
      accounts: (d?.accounts || []).slice(0, 8).map((a: any) => ({ name: a.name, balance: Number(a.balance || 0), type: a.type })),
    };
  }

  private fingerprint(snapshot: any, currency: string) {
    return createHash('sha256').update(JSON.stringify({ v: 2, format: 'html-summary', snapshot, currency })).digest('hex');
  }

  private async generateAll(snapshot: any, opts: { locale: 'id' | 'en'; currency: string; fingerprint: string }) {
    const { locale, currency } = opts;
    const fallbackAll: any = { __meta: { source: 'fallback', model: null, configured: false } };
    for (const c of CONTEXTS) fallbackAll[c] = this.fallback(snapshot, { locale, currency, context: c });

    const apiKey = (this.config.get<string>('GROQ_API_KEY') || '').trim();
    if (!apiKey) return fallbackAll;

    const model = (this.config.get<string>('GROQ_MODEL') || 'openai/gpt-oss-20b').trim();
    const system = locale === 'id'
      ? 'Kamu konsultan keuangan pribadi. Jawab HANYA JSON valid. Gunakan Bahasa Indonesia. Ringkas, praktis, aman. Jangan minta data pribadi. Jangan sebut nama model/penyedia AI. Field summary harus berupa HTML inline sederhana (bukan markdown), boleh pakai hanya tag: <strong>, <em>, <code>, <span style="color:#059669|#dc2626|#d97706|#0f766e|#334155">, <br/>. Gunakan warna hijau untuk hal positif, merah untuk risiko/negatif, amber untuk peringatan, teal/slate untuk netral/penting. Buat 2-3 kalimat informatif dengan angka penting. Format: {"dashboard":{"summary":"<p>...</p>","insights":[{"label":"...","value":"...","tone":"good|warn|neutral"}]},"accounts":{...},"transactions":{...},"budgets":{...},"assets-liabilities":{...},"accounting":{...},"reports":{...}}. Tiap context tepat 3 insights.'
      : 'You are a personal finance consultant. Reply with ONLY valid JSON. Use English only. Concise, practical, safe. Do not ask for personal data. Do not mention model/provider names. The summary field must be simple inline HTML (not markdown), allowed tags only: <strong>, <em>, <code>, <span style="color:#059669|#dc2626|#d97706|#0f766e|#334155">, <br/>. Use green for positive, red for risk/negative, amber for warning, teal/slate for neutral/emphasis. Write 2-3 informative sentences with key numbers. Format: {"dashboard":{"summary":"<p>...</p>","insights":[{"label":"...","value":"...","tone":"good|warn|neutral"}]},"accounts":{...},"transactions":{...},"budgets":{...},"assets-liabilities":{...},"accounting":{...},"reports":{...}}. Exactly 3 insights per context.';

    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: JSON.stringify({ locale, currency, data: snapshot }) },
          ],
        }),
      });
      if (!res.ok) return { ...fallbackAll, __meta: { source: 'fallback', model, configured: true } };
      const json: any = await res.json();
      const content = json?.choices?.[0]?.message?.content;
      const parsed = typeof content === 'string' ? JSON.parse(content) : content;
      const out: any = { __meta: { source: 'groq', model, configured: true } };
      for (const c of CONTEXTS) {
        const item = parsed?.[c];
        const fb = fallbackAll[c];
        const summary = typeof item?.summary === 'string' && item.summary.trim() ? item.summary.trim() : fb.summary;
        const insights: Insight[] = Array.isArray(item?.insights) && item.insights.length
          ? item.insights.slice(0, 3).map((it: any, i: number) => ({
              label: typeof it?.label === 'string' && it.label ? it.label : (fb.insights[i]?.label ?? `Insight ${i + 1}`),
              value: typeof it?.value === 'string' && it.value ? it.value : (fb.insights[i]?.value ?? '-'),
              tone: (['good', 'warn', 'neutral'].includes(it?.tone) ? it.tone : (fb.insights[i]?.tone ?? 'neutral')) as Insight['tone'],
            }))
          : fb.insights;
        out[c] = { summary, insights };
      }
      return out;
    } catch {
      return { ...fallbackAll, __meta: { source: 'fallback', model, configured: true } };
    }
  }

  private fmt(amount: number, currency: string, locale: 'id' | 'en') {
    try { return new Intl.NumberFormat(locale === 'id' ? 'id-ID' : 'en-US', { style: 'currency', currency, maximumFractionDigits: currency === 'IDR' || currency === 'JPY' ? 0 : 2 }).format(amount); }
    catch { return `${currency} ${Math.round(amount)}`; }
  }

  private fallback(snapshot: any, opts: { locale: 'id' | 'en'; currency: string; context: string }): { summary: string; insights: Insight[] } {
    const { locale, currency, context } = opts;
    const k = snapshot.kpis;
    const top = snapshot.topExpenses[0];
    const topName = top?.label || (locale === 'id' ? 'Belum ada' : 'None');
    const topAmt = this.fmt(Number(top?.amount || 0), currency, locale);
    const net = this.fmt(Number(k.netIncome || 0), currency, locale);
    const netWorth = this.fmt(Number(k.netWorth || 0), currency, locale);
    const cash = this.fmt(Number(k.cashBank || 0), currency, locale);
    const savings = `${Number(k.savingsRate || 0)}%`;
    const over = snapshot.budgets.find((b: any) => b.budget > 0 && b.spent >= b.budget);
    const near = snapshot.budgets.find((b: any) => b.budget > 0 && (b.spent / b.budget) >= 0.8);
    const upcoming = snapshot.upcomingPayments[0];

    const pos = (v: string) => `<strong style="color:#059669">${v}</strong>`;
    const neg = (v: string) => `<strong style="color:#dc2626">${v}</strong>`;
    const warn = (v: string) => `<span style="color:#d97706">${v}</span>`;
    const hi = (v: string) => `<strong style="color:#0f766e">${v}</strong>`;
    const netVal = Number(k.netIncome || 0) >= 0 ? pos(net) : neg(net);

    const byContext: Record<string, { id: string; en: string }> = {
      dashboard: {
        id: `Arus kas kamu ${Number(k.netIncome || 0) >= 0 ? 'masih <strong style="color:#059669">positif</strong>' : '<strong style="color:#dc2626">negatif</strong>'} di ${netVal} dengan rasio tabungan ${hi(savings)}. Pengeluaran terbesar saat ini ada di ${warn(topName)} sebesar ${hi(topAmt)}.`,
        en: `Your cash flow is ${Number(k.netIncome || 0) >= 0 ? '<strong style="color:#059669">positive</strong>' : '<strong style="color:#dc2626">negative</strong>'} at ${netVal} with a savings rate of ${hi(savings)}. Your biggest spending area is ${warn(topName)} at ${hi(topAmt)}.`,
      },
      accounts: {
        id: `Saldo kas/bank kamu saat ini ${hi(cash)} dari ${hi(String(snapshot.counts.accounts))} akun. Kekayaan bersih tercatat ${netVal === neg(net) ? hi(netWorth) : hi(netWorth)}.`,
        en: `Your cash/bank balance is ${hi(cash)} across ${hi(String(snapshot.counts.accounts))} accounts. Net worth stands at ${hi(netWorth)}.`,
      },
      transactions: {
        id: `Periode ini pemasukan tercatat ${pos(this.fmt(k.totalIncome, currency, locale))} dan pengeluaran ${neg(this.fmt(k.totalExpense, currency, locale))}, sehingga neto ${netVal}.`,
        en: `This period recorded income of ${pos(this.fmt(k.totalIncome, currency, locale))} and expenses of ${neg(this.fmt(k.totalExpense, currency, locale))}, leaving a net of ${netVal}.`,
      },
      budgets: {
        id: over ? `Anggaran ${warn(over.category)} sudah <strong style="color:#dc2626">melewati batas</strong>. Prioritaskan pengendalian belanja di kategori ini.` : near ? `Anggaran ${warn(near.category)} sudah <strong style="color:#d97706">mendekati batas</strong>. Kurangi pengeluaran agar tetap aman.` : `Anggaran masih <strong style="color:#059669">terkendali</strong>. Tekanan terbesar saat ini ada di ${warn(topName)}.`,
        en: over ? `The ${warn(over.category)} budget is <strong style="color:#dc2626">over the limit</strong>. Prioritize controlling spending in this category.` : near ? `The ${warn(near.category)} budget is <strong style="color:#d97706">near the limit</strong>. Reduce spending to stay safe.` : `Budgets are <strong style="color:#059669">under control</strong>. The biggest pressure point is ${warn(topName)}.`,
      },
      'assets-liabilities': {
        id: `Total aset ${pos(this.fmt(k.totalAssets, currency, locale))} dengan liabilitas ${neg(this.fmt(k.totalLiabilities, currency, locale))}. Kekayaan bersih saat ini ${hi(netWorth)}.`,
        en: `Total assets are ${pos(this.fmt(k.totalAssets, currency, locale))} with liabilities of ${neg(this.fmt(k.totalLiabilities, currency, locale))}. Current net worth is ${hi(netWorth)}.`,
      },
      accounting: {
        id: `Ringkasan buku: neto periode ${netVal}, saldo kas ${hi(cash)}. Pastikan setiap transaksi baru tetap <strong>seimbang</strong> antara debit dan kredit.`,
        en: `Books summary: period net is ${netVal}, cash balance ${hi(cash)}. Keep every new transaction <strong>balanced</strong> between debit and credit.`,
      },
      reports: {
        id: `Laporan menunjukkan neto ${netVal} dengan rasio tabungan ${hi(savings)}. Pengeluaran terbesar: ${warn(topName)} ${hi(topAmt)}.`,
        en: `Reports show a net of ${netVal} with a savings rate of ${hi(savings)}. Top expense: ${warn(topName)} at ${hi(topAmt)}.`,
      },
    };

    const summary = (byContext[context] || byContext.dashboard)[locale];
    const insights: Insight[] = [
      { label: locale === 'id' ? 'Rasio tabungan' : 'Savings rate', value: savings, tone: Number(k.savingsRate || 0) >= 20 ? 'good' : 'warn' },
      { label: locale === 'id' ? 'Pengeluaran terbesar' : 'Top expense', value: topName, tone: top ? 'warn' : 'neutral' },
      upcoming
        ? { label: locale === 'id' ? 'Jatuh tempo terdekat' : 'Next due', value: upcoming.name, tone: 'warn' }
        : { label: locale === 'id' ? 'Kas tersedia' : 'Cash on hand', value: cash, tone: Number(k.cashBank || 0) > 0 ? 'good' : 'warn' },
    ];
    return { summary, insights };
  }
}
