import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/styles/invest/shell.css";
import "@/styles/invest/home.css";
import "@/styles/invest/activity.css";
import "@/styles/invest/product.css";
import "@/styles/invest/review.css";
import "@/styles/invest/notifications.css";
import "@/styles/invest/support.css";
import "@/styles/invest/referrals.css";
import "@/styles/invest/explore.css";
import "@/styles/invest/deposit.css";
import "@/styles/invest/wallet.css";
import "@/styles/invest/earnings.css";

export const metadata: Metadata = { title: "Investor app — reSystem Investment", description: "Connect with reID to access reSystem Investment." };

export default function InvestLayout({ children }: { children: ReactNode }) { return children; }
