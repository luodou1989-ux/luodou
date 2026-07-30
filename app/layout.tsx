import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "财务资料填写", description: "按固定模板生成餐叙与酒水报销资料。" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="zh-CN"><body>{children}</body></html>; }
