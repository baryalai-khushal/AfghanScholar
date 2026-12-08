"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { discoveryCopy } from "@/lib/discovery-copy";
import type { Locale } from "@/lib/i18n";

export function AnalyticsChart({ locale, data, label }: { locale: Locale; data: { label: string; count: number }[]; label: string }) {
  const c = discoveryCopy(locale);
  const number = new Intl.NumberFormat(locale);
  return <div className="catalog-chart" role="img" aria-label={label} dir="ltr">
    <ResponsiveContainer width="100%" height={232} minWidth={0} initialDimension={{ width: 340, height: 232 }}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
        <CartesianGrid vertical={false} stroke="#dbe2da" strokeDasharray="3 4" />
        <XAxis dataKey="label" axisLine={false} tickLine={false} minTickGap={20} tick={{ fontSize: 12 }} />
        <YAxis allowDecimals={false} axisLine={false} tickLine={false} width={42} tickFormatter={(value) => number.format(value)} />
        <Tooltip formatter={(value) => [number.format(Number(value)), c.count]} />
        <Bar dataKey="count" fill="#1f5748" radius={[5, 5, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  </div>;
}
