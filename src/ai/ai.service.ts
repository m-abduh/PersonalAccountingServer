import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { DashboardService } from '../dashboard/dashboard.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Insight = { label: string; value: string; tone?: 'good' | 'warn' | 'neutral' };
type Result = { summary: string; insights: Insight[]; source: string; model: string | null; configured: boolean; fingerprint: string; cached: boolean };

const CONTEXTS = ['dashboard', 'accounts', 'transactions', 'budgets', 'assets-liabilities', 'accounting', 'reports'] as const;
type Ctx = typeof CONTEXTS[number];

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
    return createHash('sha256').update(JSON.stringify({ snapshot, currency })).digest('hex');
  }

  private async generateAll(snapshot: any, opts: { locale: 'id' | 'en'; currency: string; fingerprint: string }) {
    const { locale, currency } = opts;
    const fallbackAll: any = { __meta: { source: 'fallback', model: null, configured: false } };
    for (const c of CONTEXTS) fallbackAll[c] = this.fallback(snapshot, { locale, currency, context: c });

    const apiKey = (this.config.get<string>('GROQ_API_KEY') || '').trim();
    if (!apiKey) return fallbackAll;

    const model = (this.config.get<string>('GROQ_MODEL') || 'openai/gpt-oss-20b').trim();
    const system = locale === 'id'
      ? 'Kamu konsultan keuangan pribadi. Jawab HANYA JSON valid. Gunakan Bahasa Indonesia. Ringkas, praktis, aman. Jangan minta data pribadi. Format: {"dashboard":{"summary":"...","insights":[{"label":"...","value":"...","tone":"good|warn|neutral"}]},"accounts":{...},"transactions":{...},"budgets":{...},"assets-liabilities":{...},"accounting":{...},"reports":{...}}. Tiap context tepat 3 insights.'
      : 'You are a personal finance consultant. Reply with ONLY valid JSON. Use English only. Concise, practical, safe. Do not ask for personal data. Format: {"dashboard":{"summary":"...","insights":[{"label":"...","value":"...","tone":"good|warn|neutral"}]},"accounts":{...},"transactions":{...},"budgets":{...},"assets-liabilities":{...},"accounting":{...},"reports":{...}}. Exactly 3 insights per context.';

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

    const byContext: Record<string, { id: string; en: string }> = {
      dashboard: { id: `Arus kas ${k.netIncome >= 0 ? 'positif' : 'negatif'} ${net} (tabungan ${savings}). Fokus terbesar: ${topName} ${topAmt}.`, en: `Cash flow is ${k.netIncome >= 0 ? 'positive' : 'negative'} ${net} (savings ${savings}). Biggest focus: ${topName} ${topAmt}.` },
      accounts: { id: `Saldo kas/bank ${cash} di ${snapshot.counts.accounts} akun. Net worth ${netWorth}.`, en: `Cash/bank balance is ${cash} across ${snapshot.counts.accounts} accounts. Net worth ${netWorth}.` },
      transactions: { id: `Periode ini: pemasukan ${this.fmt(k.totalIncome, currency, locale)}, pengeluaran ${this.fmt(k.totalExpense, currency, locale)}, neto ${net}.`, en: `This period: income ${this.fmt(k.totalIncome, currency, locale)}, expense ${this.fmt(k.totalExpense, currency, locale)}, net ${net}.` },
      budgets: { id: over ? `Anggaran ${over.category} sudah melebihi batas.` : near ? `Anggaran ${near.category} mendekati batas.` : `Anggaran masih terkendali. Tekanan terbesar: ${topName}.`, en: over ? `${over.category} budget is over the limit.` : near ? `${near.category} budget is near the limit.` : `Budgets are under control. Biggest pressure: ${topName}.` },
      'assets-liabilities': { id: `Aset ${this.fmt(k.totalAssets, currency, locale)}, liabilitas ${this.fmt(k.totalLiabilities, currency, locale)}, net worth ${netWorth}.`, en: `Assets ${this.fmt(k.totalAssets, currency, locale)}, liabilities ${this.fmt(k.totalLiabilities, currency, locale)}, net worth ${netWorth}.` },
      accounting: { id: `Ringkasan buku: neto ${net}, kas ${cash}. Pastikan jurnal seimbang saat ada transaksi baru.`, en: `Books summary: net ${net}, cash ${cash}. Keep journals balanced when new transactions are added.` },
      reports: { id: `Laporan menunjukkan neto ${net} dengan tabungan ${savings}. Pengeluaran terbesar ${topName} ${topAmt}.`, en: `Reports show net ${net} with ${savings} savings. Top expense: ${topName} ${topAmt}.` },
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
